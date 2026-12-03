import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import worker, {
  DEFAULT_GROK_WEBHOOK_URL,
  REPLY_TTL_MS,
  VERSION,
  ReplyBucket,
  createFetch,
  createMemoryNamespace,
  createMemoryR2Bucket,
  createReplyStore,
  TTS_CHUNK_CHARS,
  TTS_TEXT_MAX,
  mintReplyToken,
  replyStore,
  splitTtsText,
  synthesizeKoreanMpeg,
  verifyReplyToken,
} from '../src/worker.js';

const REPLY_TOKEN_RE = /^v1\.[0-9a-f]{1,16}\.[0-9a-f]{64}$/;

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL('..', import.meta.url));

const URL_ = 'https://example.test/api/trigger';
const base = { GROK_WEBHOOK_URL: 'https://hook.test/x', GROK_WEBHOOK_SECRET: 'unit-test-secret' };
const post = (body, headers = {}) => new Request(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

function mockFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => { globalThis.fetch = original; };
}

test('health reports config without leaking secrets', async () => {
  const res = await worker.fetch(new Request('https://example.test/api/health'), { ...base, REMOTE_PIN: '1234' });
  const data = await res.json();
  assert.deepEqual(data, { ok: true, webhookConfigured: true, pinRequired: true, version: VERSION, replyStore: 'memory' });
  assert.equal(JSON.stringify(data).includes('unit-test-secret'), false);
});

test('trigger fails clearly when secret is missing', async () => {
  const res = await worker.fetch(post({ action: 'briefing' }), { GROK_WEBHOOK_URL: base.GROK_WEBHOOK_URL });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'webhook_not_configured');
});

test('PIN is enforced only when configured', async () => {
  const env = { ...base, REMOTE_PIN: '1234' };
  assert.equal((await worker.fetch(post({ action: 'ping' }), env)).status, 401);
  assert.equal((await worker.fetch(post({ action: 'ping' }, { 'X-Remote-Pin': 'nope' }), env)).status, 401);
  assert.equal((await worker.fetch(post({ action: 'ping' }, { 'X-Remote-Pin': '1234' }), env)).status, 200);
  assert.equal((await worker.fetch(post({ action: 'ping' }), base)).status, 200);
});

test('forwards payload with bearer secret and returns clean JSON', async () => {
  let seen;
  const restore = mockFetch(async (url, init) => { seen = { url, init }; return new Response('{}', { status: 202 }); });
  try {
    const res = await worker.fetch(post({ action: 'voice', text: '  안녕  ', requestId: 'voice-req-01' }), base);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, 202);
    assert.equal(body.action, 'voice');
    assert.equal(body.requestId, 'voice-req-01');
    assert.equal(seen.url, base.GROK_WEBHOOK_URL);
    assert.equal(seen.init.headers.Authorization, 'Bearer unit-test-secret');
    assert.equal(seen.init.headers['Content-Type'], 'application/json');
    const sent = JSON.parse(seen.init.body);
    assert.equal(sent.action, 'voice');
    assert.equal(sent.text, '안녕');
    assert.equal(sent.source, 'rabbit-r1');
    assert.equal(sent.requestId, 'voice-req-01');
    assert.equal(sent.callbackUrl, 'https://example.test/api/reply');
    assert.ok(!Number.isNaN(Date.parse(sent.sentAt)));
  } finally { restore(); }
});

test('briefing/check get default text; ping never calls upstream', async () => {
  const calls = [];
  const restore = mockFetch(async (url, init) => { calls.push(JSON.parse(init.body)); return new Response('ok'); });
  try {
    await worker.fetch(post({ action: 'briefing' }), base);
    await worker.fetch(new Request('https://r1.example/api/trigger', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check' }) }), base);
    const ping = await (await worker.fetch(post({ action: 'ping' }), base)).json();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].text, '오늘 일정과 중요 이메일 브리핑해줘');
    assert.equal(calls[0].callbackUrl, 'https://example.test/api/reply');
    assert.match(calls[0].requestId, /^[A-Za-z0-9_-]{8,80}$/);
    assert.equal(calls[1].text, '경기 광주 새 매물·경매와 오늘 참여 가능한 이벤트 체크해줘');
    assert.equal(calls[1].callbackUrl, 'https://r1.example/api/reply');
    assert.equal(ping.forwarded, false);
    assert.equal(ping.requestId, undefined);
    assert.equal(ping.replyToken, undefined);
  } finally { restore(); }
});

test('upstream auth failure never leaks the secret', async () => {
  const restore = mockFetch(async () => new Response('{"message":"Invalid API key"}', { status: 401 }));
  try {
    const res = await worker.fetch(post({ action: 'check' }), base);
    const text = await res.text();
    assert.equal(res.status, 502);
    assert.ok(text.includes('upstream_rejected'));
    assert.ok(!text.includes('unit-test-secret'));
  } finally { restore(); }
});

test('rejects bad action, bad JSON, wrong method', async () => {
  assert.equal((await worker.fetch(post({ action: 'rm -rf' }), base)).status, 400);
  const bad = new Request(URL_, { method: 'POST', body: '{nope' });
  assert.equal((await worker.fetch(bad, base)).status, 400);
  assert.equal((await worker.fetch(new Request(URL_), base)).status, 405);
});

test('CORS: only the GitHub Pages origin is allowed', async () => {
  const ok = await worker.fetch(new Request(URL_, { method: 'OPTIONS', headers: { Origin: 'https://plutoparty1.github.io' } }), base);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://plutoparty1.github.io');
  assert.match(ok.headers.get('Access-Control-Allow-Headers'), /X-Remote-Pin/);
  const other = await worker.fetch(new Request(URL_, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), base);
  assert.equal(other.headers.get('Access-Control-Allow-Origin'), null);
});

test('upstream timeout aborts with 504', async () => {
  const restore = mockFetch((url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => realSetTimeout(fn, ms === 12000 ? 20 : ms, ...rest);
  try {
    const res = await worker.fetch(post({ action: 'check' }), base);
    assert.equal(res.status, 504);
    assert.equal((await res.json()).error, 'upstream_timeout');
  } finally { globalThis.setTimeout = realSetTimeout; restore(); }
});

test('non-API paths fall through to static assets', async () => {
  const res = await worker.fetch(new Request('https://example.test/'), { ASSETS: { fetch: async () => new Response('asset') } });
  assert.equal(await res.text(), 'asset');
});

test('defaults GROK_WEBHOOK_URL when env omits it', async () => {
  let seenUrl;
  let seenAuth;
  const restore = mockFetch(async (url, init) => {
    seenUrl = String(url);
    seenAuth = init.headers.Authorization;
    return new Response('{}', { status: 200 });
  });
  try {
    const res = await worker.fetch(post({ action: 'voice', text: '안녕' }), { GROK_WEBHOOK_SECRET: 'unit-test-secret' });
    assert.equal((await res.json()).ok, true);
    assert.equal(seenUrl, DEFAULT_GROK_WEBHOOK_URL);
    assert.equal(seenAuth, 'Bearer unit-test-secret');
    const empty = await worker.fetch(post({ action: 'briefing' }), { GROK_WEBHOOK_URL: '', GROK_WEBHOOK_SECRET: 'unit-test-secret' });
    assert.equal(empty.status, 200);
    assert.equal(seenUrl, DEFAULT_GROK_WEBHOOK_URL);
  } finally { restore(); }
});

test('build.mjs serves embedded UI without env.ASSETS and keeps the webhook default', async () => {
  await execFileAsync(process.execPath, ['scripts/build.mjs'], { cwd: projectRoot });
  const built = await import(`../dist/server/index.js?t=${Date.now()}`);
  assert.equal(typeof built.default.fetch, 'function');
  assert.equal(built.default.fetch.length, 3);

  const index = await built.default.fetch(new Request('https://example.test/?v=test'));
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(index.headers.get('cache-control'), 'no-cache');
  assert.equal(await index.text(), await readFile(new URL('../dist/index.html', import.meta.url), 'utf8'));

  const head = await built.default.fetch(new Request('https://example.test/app.mjs', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal(head.headers.get('cache-control'), 'no-cache');

  for (const name of ['app.mjs', 'speakers.mjs', 'speak.mjs', 'style.css', 'index.html']) {
    const res = await built.default.fetch(new Request('https://example.test/' + name));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    assert.equal(await res.text(), await readFile(new URL('../dist/' + name, import.meta.url), 'utf8'));
  }
  assert.equal((await built.default.fetch(new Request('https://example.test/style.css'))).headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal((await built.default.fetch(new Request('https://example.test/missing'))).status, 404);

  const indexHtml = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const viaBinding = await built.default.fetch(new Request('https://example.test/'), {
    ASSETS: { fetch: async () => new Response('binding') },
  });
  assert.equal(await viaBinding.text(), indexHtml);

  const emptyBinding = await built.default.fetch(new Request('https://example.test/style.css'), { ASSETS: {} });
  assert.equal(emptyBinding.status, 200);
  assert.equal(emptyBinding.headers.get('content-type'), 'text/css; charset=utf-8');

  const throwingBinding = await built.default.fetch(new Request('https://example.test/app.mjs'), {
    ASSETS: { fetch() { throw new Error('empty assets binding'); } },
  });
  assert.equal(throwingBinding.status, 200);
  assert.match(await throwingBinding.text(), /그록 호출|sendVoice|팀강록/);

  const fallback = await built.default.fetch(new Request('https://example.test/only-on-binding.txt'), {
    ASSETS: { fetch: async () => new Response('from-binding') },
  });
  assert.equal(await fallback.text(), 'from-binding');

  let seen;
  const restore = mockFetch(async (url, init) => { seen = { url: String(url), init }; return new Response('{}', { status: 202 }); });
  try {
    const res = await built.default.fetch(post({ action: 'briefing' }), { GROK_WEBHOOK_SECRET: 'unit-test-secret' });
    const triggered = await res.json();
    const builtPayload = JSON.parse(seen.init.body);
    assert.equal(triggered.ok, true);
    assert.equal(triggered.status, 202);
    assert.equal(triggered.action, 'briefing');
    assert.equal(builtPayload.requestId, triggered.requestId);
    assert.equal(builtPayload.callbackUrl, 'https://example.test/api/reply');
    assert.match(builtPayload.replyToken, REPLY_TOKEN_RE);
    assert.equal('replyToken' in triggered, false);
    assert.equal(JSON.stringify(triggered).includes(builtPayload.replyToken), false);
    assert.equal(seen.url, DEFAULT_GROK_WEBHOOK_URL);
    assert.equal(seen.init.headers.Authorization, 'Bearer unit-test-secret');
    const health = await (await built.default.fetch(
      new Request('https://example.test/api/health'),
      { GROK_WEBHOOK_SECRET: 'unit-test-secret', REMOTE_PIN: '1234' },
    )).json();
    assert.deepEqual(health, { ok: true, webhookConfigured: true, pinRequired: true, version: VERSION, replyStore: 'memory' });
    const hosting = JSON.parse(await readFile(new URL('../dist/.openai/hosting.json', import.meta.url), 'utf8'));
    assert.equal(hosting.r2, 'REPLY_BLOBS');
    assert.equal(hosting.d1, null);
  } finally { restore(); }
});

test('embedded assets are served before an empty ASSETS binding', async () => {
  const fetch = createFetch({
    '/index.html': { type: 'text/html; charset=utf-8', body: '<p>embedded voice</p>' },
  });
  const empty = await fetch(new Request('https://example.test/'), { ASSETS: {} });
  assert.equal(await empty.text(), '<p>embedded voice</p>');
  const throwing = await fetch(new Request('https://example.test/'), {
    ASSETS: { fetch() { throw new Error('empty binding'); } },
  });
  assert.equal(await throwing.text(), '<p>embedded voice</p>');
  const fallback = await fetch(new Request('https://example.test/extra.txt'), {
    ASSETS: { fetch: async () => new Response('from-binding') },
  });
  assert.equal(await fallback.text(), 'from-binding');
  const plain = await worker.fetch(new Request('https://example.test/'), {
    ASSETS: { fetch: async () => new Response('wrangler') },
  });
  assert.equal(await plain.text(), 'wrangler');
});

test('reply store expires and survives a memory drop through the cache', async () => {
  let clock = 1_700_000_000_000;
  const saved = new Map();
  const store = createReplyStore({
    ttlMs: 1000,
    now: () => clock,
    getCache: async () => ({
      async put(request, response) { saved.set(request.url, await response.text()); },
      async match(request) {
        const body = saved.get(request.url);
        return body === undefined ? undefined : new Response(body);
      },
      async delete(request) { saved.delete(request.url); },
    }),
  });
  await store.put({ id: 'cache-id-01', speaker: 'team', speakerName: '팀강록', text: '안녕', createdAt: '2026-12-02T00:00:00.000Z' });
  store.forgetMemory();
  assert.equal((await store.get('cache-id-01')).text, '안녕');
  assert.equal((await store.getLatest()).id, 'cache-id-01');
  clock += 1001;
  assert.equal(await store.get('cache-id-01'), null);
  assert.equal(await store.getLatest(), null);
});

async function signBody(body, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  return [...mac].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

test('reply API authenticates, stores and returns pending then ready', async () => {
  replyStore.forgetMemory();
  const pending = await worker.fetch(new Request('https://example.test/api/reply?id=missing-id'), base);
  assert.deepEqual(await pending.json(), { ok: true, status: 'pending' });
  const missing = await worker.fetch(new Request('https://example.test/api/reply'), base);
  assert.equal(missing.status, 400);

  const denied = await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-secret' },
    body: JSON.stringify({ id: 'reply-denied-1', speaker: 'dev', text: '비밀' }),
  }), base);
  const deniedBody = await denied.text();
  assert.equal(denied.status, 401);
  assert.ok(deniedBody.includes('unauthorized'));
  assert.ok(!deniedBody.includes('unit-test-secret'));
  assert.equal((await (await worker.fetch(new Request('https://example.test/api/reply?id=reply-denied-1'), base)).json()).status, 'pending');

  const unconfigured = await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { Authorization: 'Bearer unit-test-secret', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'reply-no-secret', text: '안녕' }),
  }), { GROK_WEBHOOK_URL: base.GROK_WEBHOOK_URL });
  assert.equal(unconfigured.status, 500);

  const payload = { id: 'reply-ready-01', speaker: 'dev', speakerName: '개발자 강록', text: '코드 봤어요' };
  const posted = await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer unit-test-secret' },
    body: JSON.stringify(payload),
  }), { ...base, REMOTE_PIN: '1234' });
  assert.deepEqual(await posted.json(), { ok: true, id: 'reply-ready-01' });

  const locked = await worker.fetch(new Request('https://example.test/api/reply?id=reply-ready-01'), { ...base, REMOTE_PIN: '1234' });
  assert.equal(locked.status, 401);
  const ready = await worker.fetch(new Request('https://example.test/api/reply?id=reply-ready-01', {
    headers: { 'X-Remote-Pin': '1234' },
  }), { ...base, REMOTE_PIN: '1234' });
  const readyBody = await ready.json();
  assert.equal(readyBody.ok, true);
  assert.equal(readyBody.status, 'ready');
  assert.equal(readyBody.reply.id, 'reply-ready-01');
  assert.equal(readyBody.reply.speaker, 'dev');
  assert.equal(readyBody.reply.speakerName, '개발자 강록');
  assert.equal(readyBody.reply.text, '코드 봤어요');
  assert.ok(!Number.isNaN(Date.parse(readyBody.reply.createdAt)));
  assert.equal(readyBody.reply.audioBase64, undefined);
  assert.equal(readyBody.reply.expiresAt, undefined);

  const latest = await (await worker.fetch(new Request('https://example.test/api/reply?latest=1'), base)).json();
  assert.equal(latest.status, 'ready');
  assert.equal(latest.reply.id, 'reply-ready-01');

  const audio = 'aGk=';
  const raw = JSON.stringify({
    id: 'reply-audio-01',
    speaker: 'musician',
    speakerName: '뮤지션 강록',
    text: '들려줄게요',
    audioBase64: audio,
    audioMime: 'audio/mpeg',
  });
  const signature = await signBody(raw, base.GROK_WEBHOOK_SECRET);
  const signed = await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature-256': `sha256=${signature}` },
    body: raw,
  }), base);
  assert.equal(signed.status, 200);
  const heard = await (await worker.fetch(new Request('https://example.test/api/reply?id=reply-audio-01'), base)).json();
  assert.equal(heard.reply.audioBase64, audio);
  assert.equal(heard.reply.audioMime, 'audio/mpeg');
  assert.equal(heard.reply.speaker, 'musician');

  const badSig = await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature-256': 'aa' },
    body: raw,
  }), base);
  assert.equal(badSig.status, 401);

  const spaced = raw.replace('들려줄게요', '들려 줄게요');
  const stale = await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature-256': signature },
    body: spaced,
  }), base);
  assert.equal(stale.status, 401);

  assert.equal((await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { Authorization: 'Bearer unit-test-secret', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'nope', text: '짧음' }),
  }), base)).status, 400);
  assert.equal((await worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { Authorization: 'Bearer unit-test-secret', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'reply-empty-01', text: '   ' }),
  }), base)).status, 400);
  assert.equal((await worker.fetch(new Request('https://example.test/api/reply', { method: 'PUT' }), base)).status, 405);

  const cache = new Map();
  const previousCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      async put(request, response) { cache.set(request.url, await response.text()); },
      async match(request) {
        const body = cache.get(request.url);
        return body === undefined ? undefined : new Response(body);
      },
      async delete(request) { cache.delete(request.url); },
    },
  };
  try {
    const again = await worker.fetch(new Request('https://example.test/api/reply', {
      method: 'POST',
      headers: { Authorization: `bearer ${base.GROK_WEBHOOK_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'reply-cache-01', text: '캐시', speaker: 'secretary', speakerName: '비서 강록' }),
    }), base);
    assert.equal(again.status, 200);
    assert.ok(cache.size >= 2);
    replyStore.forgetMemory();
    const revived = await (await worker.fetch(new Request('https://example.test/api/reply?id=reply-cache-01'), base)).json();
    assert.equal(revived.status, 'ready');
    assert.equal(revived.reply.text, '캐시');
    assert.equal(revived.reply.speakerName, '비서 강록');
    const revivedLatest = await (await worker.fetch(new Request('https://example.test/api/reply?latest=1'), base)).json();
    assert.equal(revivedLatest.reply.id, 'reply-cache-01');
  } finally {
    if (previousCaches === undefined) delete globalThis.caches;
    else globalThis.caches = previousCaches;
    replyStore.forgetMemory();
  }
});

test('pending tokens stay out of latest and expire with the reply store', async () => {
  let clock = 1_700_000_000_000;
  const saved = new Map();
  const store = createReplyStore({
    ttlMs: 1000,
    now: () => clock,
    getCache: async () => ({
      async put(request, response) { saved.set(request.url, await response.text()); },
      async match(request) {
        const body = saved.get(request.url);
        return body === undefined ? undefined : new Response(body);
      },
      async delete(request) { saved.delete(request.url); },
    }),
  });
  await store.put({ id: 'same-id-0001', speaker: 'team', speakerName: '팀강록', text: '이전', createdAt: '2026-12-02T00:00:00.000Z' });
  assert.equal((await store.getLatest()).text, '이전');
  await store.put({ id: 'same-id-0001', status: 'pending', replyToken: 'ab'.repeat(32), createdAt: '2026-12-02T00:00:01.000Z' });
  assert.equal(await store.getLatest(), null);
  store.forgetMemory();
  assert.equal(await store.getLatest(), null);
  const revived = await store.get('same-id-0001');
  assert.equal(revived.status, 'pending');
  assert.equal(revived.replyToken, 'ab'.repeat(32));
  assert.equal(revived.text, undefined);
  clock += 1001;
  assert.equal(await store.get('same-id-0001'), null);
});

test('pending memory does not hide a reply another isolate stored in cache', async () => {
  const saved = new Map();
  const store = createReplyStore({
    getCache: async () => ({
      async put(request, response) { saved.set(request.url, await response.text()); },
      async match(request) {
        const body = saved.get(request.url);
        return body === undefined ? undefined : new Response(body);
      },
      async delete(request) { saved.delete(request.url); },
    }),
  });
  const token = 'ab'.repeat(32);
  await store.put({
    id: 'cross-isolate-01',
    status: 'pending',
    replyToken: token,
    createdAt: '2026-12-02T00:00:00.000Z',
  });
  const url = [...saved.keys()].find(key => key.endsWith('/cross-isolate-01'));
  saved.set(url, JSON.stringify({
    id: 'cross-isolate-01',
    speaker: 'team',
    speakerName: '팀강록',
    text: '다른 이소레이트',
    createdAt: '2026-12-02T00:00:02.000Z',
    expiresAt: Date.now() + 60_000,
  }));
  const seen = await store.get('cross-isolate-01');
  assert.equal(seen.text, '다른 이소레이트');
  assert.equal(seen.replyToken, undefined);
  assert.notEqual(seen.status, 'pending');
  assert.equal((await store.get('cross-isolate-01')).text, '다른 이소레이트');
});

function flipToken(token) {
  return token.slice(0, -1) + (token.endsWith('0') ? '1' : '0');
}

test('one-time replyToken is forwarded, accepted once, and never returned', async () => {
  replyStore.forgetMemory();
  const seen = [];
  const restore = mockFetch(async (url, init) => {
    seen.push(JSON.parse(init.body));
    return new Response('{}', { status: 202 });
  });
  const replyUrl = id => `https://example.test/api/reply${id ? `?id=${id}` : ''}`;
  const postReply = (body, headers = {}) => worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }), base);
  try {
    const triggered = await worker.fetch(post({ action: 'voice', text: '토큰', requestId: 'reply-token-01' }), base);
    const client = await triggered.json();
    assert.equal(client.ok, true);
    assert.equal(client.requestId, 'reply-token-01');
    assert.equal('replyToken' in client, false);
    const token = seen[0].replyToken;
    assert.match(token, REPLY_TOKEN_RE);
    assert.equal(seen[0].requestId, 'reply-token-01');
    assert.equal(seen[0].callbackUrl, 'https://example.test/api/reply');
    assert.equal(JSON.stringify(client).includes(token), false);

    const stored = await replyStore.get('reply-token-01');
    assert.equal(stored.status, 'pending');
    assert.equal(stored.replyToken, token);
    assert.ok(!Number.isNaN(Date.parse(stored.createdAt)));

    const pendingText = await (await worker.fetch(new Request(replyUrl('reply-token-01')), base)).text();
    assert.deepEqual(JSON.parse(pendingText), { ok: true, status: 'pending' });
    assert.equal(pendingText.includes(token), false);
    assert.equal(pendingText.includes('replyToken'), false);
    const latestPending = await (await worker.fetch(new Request('https://example.test/api/reply?latest=1'), base)).text();
    assert.equal(JSON.parse(latestPending).status, 'pending');
    assert.equal(latestPending.includes(token), false);
    assert.equal(latestPending.includes('replyToken'), false);

    const second = await (await worker.fetch(post({ action: 'voice', text: '다른', requestId: 'reply-token-02' }), base)).json();
    assert.equal('replyToken' in second, false);
    const token2 = seen[1].replyToken;
    assert.match(token2, REPLY_TOKEN_RE);
    assert.notEqual(token2, token);
    assert.equal(JSON.stringify(second).includes(token2), false);

    const wrongToken = flipToken(token);
    const wrong = await postReply(
      { id: 'reply-token-01', text: '틀림', replyToken: wrongToken },
      { Authorization: `Bearer ${flipToken(token2)}` },
    );
    const wrongText = await wrong.text();
    assert.equal(wrong.status, 401);
    assert.ok(wrongText.includes('unauthorized'));
    assert.equal(wrongText.includes(token), false);
    assert.equal((await replyStore.get('reply-token-01')).replyToken, token);
    assert.equal(JSON.parse(await (await worker.fetch(new Request(replyUrl('reply-token-01')), base)).text()).status, 'pending');

    const mismatched = await postReply({ id: 'reply-token-02', text: '다른 아이디', replyToken: token });
    assert.equal(mismatched.status, 401);
    assert.equal((await replyStore.get('reply-token-02')).replyToken, token2);

    const posted = await postReply({
      id: 'reply-token-01',
      speaker: 'dev',
      speakerName: '개발자 강록',
      text: '토큰으로 도착',
      replyToken: token,
    });
    assert.deepEqual(await posted.json(), { ok: true, id: 'reply-token-01' });
    const after = await replyStore.get('reply-token-01');
    assert.equal(after.replyToken, undefined);
    assert.notEqual(after.status, 'pending');

    const readyText = await (await worker.fetch(new Request(replyUrl('reply-token-01')), base)).text();
    const ready = JSON.parse(readyText);
    assert.equal(ready.status, 'ready');
    assert.equal(ready.reply.text, '토큰으로 도착');
    assert.equal(ready.reply.replyToken, undefined);
    assert.equal(readyText.includes(token), false);
    assert.equal(readyText.includes('replyToken'), false);

    const reused = await postReply(
      { id: 'reply-token-01', text: '재사용', replyToken: token },
      { Authorization: `Bearer ${token}` },
    );
    assert.equal(reused.status, 401);
    const stillText = await (await worker.fetch(new Request(replyUrl('reply-token-01')), base)).text();
    assert.equal(JSON.parse(stillText).reply.text, '토큰으로 도착');
    assert.equal(stillText.includes(token), false);
    assert.equal(stillText.includes('replyToken'), false);

    const empty = await postReply({ id: 'reply-token-02', text: '   ', replyToken: token2 });
    assert.equal(empty.status, 400);
    assert.equal((await replyStore.get('reply-token-02')).status, 'pending');

    const bearerPosted = await postReply(
      { id: 'reply-token-02', text: '베어러로 도착' },
      { Authorization: `Bearer ${token2}` },
    );
    assert.equal(bearerPosted.status, 200);
    const bearerReady = await (await worker.fetch(new Request(replyUrl('reply-token-02')), base)).text();
    assert.equal(JSON.parse(bearerReady).reply.text, '베어러로 도착');
    assert.equal(bearerReady.includes(token2), false);
    assert.equal(bearerReady.includes('replyToken'), false);
    const bearerReuse = await postReply(
      { id: 'reply-token-02', text: '다시' },
      { Authorization: `Bearer ${token2}` },
    );
    assert.equal(bearerReuse.status, 401);

    const third = await (await worker.fetch(post({ action: 'check', requestId: 'reply-token-03' }), base)).json();
    assert.equal(third.requestId, 'reply-token-03');
    assert.equal('replyToken' in third, false);
    const token3 = seen[2].replyToken;
    assert.equal(JSON.stringify(third).includes(token3), false);
    const secretPosted = await postReply(
      { id: 'reply-token-03', text: '시크릿으로 도착' },
      { Authorization: `Bearer ${base.GROK_WEBHOOK_SECRET}` },
    );
    assert.equal(secretPosted.status, 200);
    const secretReuse = await postReply({ id: 'reply-token-03', text: '토큰은 끝', replyToken: token3 });
    assert.equal(secretReuse.status, 401);
    const secretReady = await (await worker.fetch(new Request(replyUrl('reply-token-03')), base)).text();
    assert.equal(JSON.parse(secretReady).reply.text, '시크릿으로 도착');
    assert.equal(secretReady.includes(token3), false);
    assert.equal(secretReady.includes('replyToken'), false);

    const latest = await (await worker.fetch(new Request('https://example.test/api/reply?latest=1'), base)).text();
    assert.equal(JSON.parse(latest).reply.id, 'reply-token-03');
    assert.equal(latest.includes(token), false);
    assert.equal(latest.includes(token2), false);
    assert.equal(latest.includes(token3), false);
    assert.equal(latest.includes('replyToken'), false);
  } finally {
    restore();
    replyStore.forgetMemory();
  }
});

test('signed replyToken survives a cold isolate that never saw the pending record', async () => {
  const device = createReplyStore({ getCache: async () => null });
  const callback = createReplyStore({ getCache: async () => null });
  const seen = [];
  const restore = mockFetch(async (url, init) => {
    seen.push(JSON.parse(init.body));
    return new Response('{}', { status: 202 });
  });
  const postReply = (env, body, headers = {}) => worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }), env);
  try {
    const triggered = await worker.fetch(
      post({ action: 'voice', text: '콜드', requestId: 'cold-reply-01' }),
      { ...base, REPLY_STORE: device },
    );
    const client = await triggered.json();
    const token = seen[0].replyToken;
    assert.match(token, REPLY_TOKEN_RE);
    assert.equal(JSON.stringify(client).includes(token), false);
    assert.equal(await verifyReplyToken(base.GROK_WEBHOOK_SECRET, 'cold-reply-01', token), true);
    assert.equal((await device.get('cold-reply-01')).replyToken, token);
    assert.equal(await callback.get('cold-reply-01'), null);

    const wrong = await postReply(
      { ...base, REPLY_STORE: callback },
      { id: 'cold-reply-01', text: '위조', replyToken: flipToken(token) },
    );
    assert.equal(wrong.status, 401);
    assert.equal(await callback.get('cold-reply-01'), null);

    const otherId = await postReply(
      { ...base, REPLY_STORE: callback },
      { id: 'cold-reply-02', text: '다른 요청', replyToken: token },
    );
    assert.equal(otherId.status, 401);

    const posted = await postReply(
      { ...base, REPLY_STORE: callback },
      { id: 'cold-reply-01', speaker: 'team', speakerName: '팀강록', text: '다른 이소레이트', replyToken: token },
    );
    assert.deepEqual(await posted.json(), { ok: true, id: 'cold-reply-01' });
    assert.equal((await callback.get('cold-reply-01')).text, '다른 이소레이트');
    assert.equal((await callback.get('cold-reply-01')).replyToken, undefined);
    assert.equal((await device.get('cold-reply-01')).status, 'pending');

    const bearer = await mintReplyToken(base.GROK_WEBHOOK_SECRET, 'cold-bearer-01', Date.now() + 60_000);
    const byHeader = await postReply(
      { ...base, REPLY_STORE: callback },
      { id: 'cold-bearer-01', text: '헤더 토큰' },
      { Authorization: `Bearer ${bearer}` },
    );
    assert.equal(byHeader.status, 200);
    const heard = await (await worker.fetch(
      new Request('https://example.test/api/reply?id=cold-bearer-01'),
      { ...base, REPLY_STORE: callback },
    )).text();
    assert.equal(JSON.parse(heard).reply.text, '헤더 토큰');
    assert.equal(heard.includes(bearer), false);

    const again = await postReply(
      { ...base, REPLY_STORE: callback },
      { id: 'cold-reply-01', text: '재사용', replyToken: token },
      { Authorization: `Bearer ${token}` },
    );
    assert.equal(again.status, 401);
    assert.equal((await callback.get('cold-reply-01')).text, '다른 이소레이트');
  } finally {
    restore();
    replyStore.forgetMemory();
  }
});

test('a different signed token cannot replace the pending token on that store', async () => {
  replyStore.forgetMemory();
  const seen = [];
  const restore = mockFetch(async (url, init) => {
    seen.push(JSON.parse(init.body));
    return new Response('{}', { status: 202 });
  });
  try {
    await worker.fetch(post({ action: 'voice', text: '보관', requestId: 'held-token-01' }), base);
    const issued = seen[0].replyToken;
    const extra = await mintReplyToken(base.GROK_WEBHOOK_SECRET, 'held-token-01', Date.now() + 60_000);
    assert.notEqual(extra, issued);
    assert.equal(await verifyReplyToken(base.GROK_WEBHOOK_SECRET, 'held-token-01', extra), true);
    const rejected = await worker.fetch(new Request('https://example.test/api/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'held-token-01', text: '다른 서명', replyToken: extra }),
    }), base);
    assert.equal(rejected.status, 401);
    assert.equal((await replyStore.get('held-token-01')).replyToken, issued);

    replyStore.forgetMemory();
    const accepted = await worker.fetch(new Request('https://example.test/api/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'held-token-01', text: '메모리 없음', replyToken: issued }),
    }), base);
    assert.equal(accepted.status, 200);
    assert.equal((await replyStore.get('held-token-01')).text, '메모리 없음');
  } finally {
    restore();
    replyStore.forgetMemory();
  }
});

test('expired, overlong, and tampered reply tokens are rejected with no stored reply', async () => {
  replyStore.forgetMemory();
  const id = 'reply-expiry-01';
  const expired = await mintReplyToken(base.GROK_WEBHOOK_SECRET, id, Date.now() - 60_000);
  const tooFar = await mintReplyToken(base.GROK_WEBHOOK_SECRET, id, Date.now() + REPLY_TTL_MS + 10 * 60_000);
  const fresh = await mintReplyToken(base.GROK_WEBHOOK_SECRET, id, Date.now() + 60_000);
  assert.equal(await verifyReplyToken(base.GROK_WEBHOOK_SECRET, id, expired), false);
  assert.equal(await verifyReplyToken(base.GROK_WEBHOOK_SECRET, id, tooFar), false);
  assert.equal(await verifyReplyToken(base.GROK_WEBHOOK_SECRET, id, fresh), true);
  assert.equal(await verifyReplyToken(base.GROK_WEBHOOK_SECRET, 'reply-expiry-02', fresh), false);
  assert.equal(await verifyReplyToken('', id, fresh), false);

  const postToken = token => worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, text: '만료', replyToken: token }),
  }), base);
  assert.equal((await postToken(expired)).status, 401);
  assert.equal((await postToken(tooFar)).status, 401);
  assert.equal((await postToken(flipToken(fresh))).status, 401);
  assert.equal(await replyStore.get(id), null);
  assert.equal((await postToken(fresh)).status, 200);
  assert.equal((await replyStore.get(id)).text, '만료');
  replyStore.forgetMemory();
});

test('durable reply bucket shares a callback with the device isolate', async () => {
  replyStore.forgetMemory();
  const ns = createMemoryNamespace();
  const env = { ...base, REPLIES: ns };
  const seen = [];
  const restore = mockFetch(async (url, init) => {
    seen.push(JSON.parse(init.body));
    return new Response('{}', { status: 202 });
  });
  const replyUrl = id => `https://example.test/api/reply?id=${id}`;
  const postReply = (body, headers = {}) => worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }), env);
  try {
    const triggered = await worker.fetch(post({ action: 'voice', text: '공유', requestId: 'shared-reply-01' }), env);
    const client = await triggered.json();
    const token = seen[0].replyToken;
    assert.match(token, REPLY_TOKEN_RE);
    assert.equal(JSON.stringify(client).includes(token), false);
    assert.equal(await replyStore.get('shared-reply-01'), null);

    replyStore.forgetMemory();
    const posted = await postReply({
      id: 'shared-reply-01',
      speaker: 'dev',
      speakerName: '개발자 강록',
      text: '글로벌 저장',
      replyToken: token,
    });
    assert.equal(posted.status, 200);
    replyStore.forgetMemory();

    const readyText = await (await worker.fetch(new Request(replyUrl('shared-reply-01')), env)).text();
    const ready = JSON.parse(readyText);
    assert.equal(ready.status, 'ready');
    assert.equal(ready.reply.text, '글로벌 저장');
    assert.equal(ready.reply.speakerName, '개발자 강록');
    assert.equal(readyText.includes(token), false);
    assert.equal(readyText.includes('replyToken'), false);
    const latest = await (await worker.fetch(new Request('https://example.test/api/reply?latest=1'), env)).json();
    assert.equal(latest.reply.id, 'shared-reply-01');

    const reused = await postReply(
      { id: 'shared-reply-01', text: '다시', replyToken: token },
      { Authorization: `Bearer ${token}` },
    );
    assert.equal(reused.status, 401);
    const still = await (await worker.fetch(new Request(replyUrl('shared-reply-01')), env)).json();
    assert.equal(still.reply.text, '글로벌 저장');

    const lone = await mintReplyToken(base.GROK_WEBHOOK_SECRET, 'shared-cold-01', Date.now() + 90_000);
    const cold = await postReply({ id: 'shared-cold-01', text: '대기 기록 없이', replyToken: lone });
    assert.equal(cold.status, 200);
    replyStore.forgetMemory();
    const coldReady = await (await worker.fetch(new Request(replyUrl('shared-cold-01')), env)).json();
    assert.equal(coldReady.reply.text, '대기 기록 없이');
    assert.equal(await replyStore.get('shared-cold-01'), null);
  } finally {
    restore();
    replyStore.forgetMemory();
  }
});

test('ReplyBucket class stores a reply through its storage binding', async () => {
  const map = new Map();
  const storage = {
    async get(key) { return map.get(key); },
    async put(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
  };
  const bucket = new ReplyBucket({ storage });
  const expiresAt = Date.now() + 60_000;
  const put = await bucket.fetch(new Request('https://reply-bucket.internal/put', {
    method: 'POST',
    body: JSON.stringify({
      id: 'bucket-class-01',
      status: 'pending',
      replyToken: 'v1.aa.bb',
      expiresAt,
    }),
  }));
  assert.equal(put.status, 200);
  const pending = await (await bucket.fetch(new Request('https://reply-bucket.internal/get?id=bucket-class-01'))).json();
  assert.equal(pending.replyToken, 'v1.aa.bb');
  assert.equal(await (await bucket.fetch(new Request('https://reply-bucket.internal/latest'))).json(), null);

  const ready = await bucket.fetch(new Request('https://reply-bucket.internal/put', {
    method: 'POST',
    body: JSON.stringify({ id: 'bucket-class-01', text: '클래스', expiresAt }),
  }));
  assert.equal(ready.status, 200);
  const got = await (await bucket.fetch(new Request('https://reply-bucket.internal/get?id=bucket-class-01'))).json();
  assert.equal(got.text, '클래스');
  assert.equal(got.replyToken, undefined);
  const latest = await (await bucket.fetch(new Request('https://reply-bucket.internal/latest'))).json();
  assert.equal(latest.text, '클래스');
});

test('R2 shows a reply written in one region to a wiped device isolate', async () => {
  replyStore.forgetMemory();
  const env = { ...base, REPLY_BLOBS: createMemoryR2Bucket() };
  const seen = [];
  const restore = mockFetch(async (url, init) => {
    seen.push(JSON.parse(init.body));
    return new Response('{}', { status: 202 });
  });
  const replyTo = (body, headers = {}) => worker.fetch(new Request('https://example.test/api/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }), env);
  try {
    const health = await (await worker.fetch(new Request('https://example.test/api/health'), env)).json();
    assert.equal(health.replyStore, 'r2');
    assert.equal(health.version, VERSION);

    const triggered = await worker.fetch(post({ action: 'voice', text: '지역', requestId: 'region-reply-01' }), env);
    const client = await triggered.json();
    const token = seen[0].replyToken;
    assert.match(token, REPLY_TOKEN_RE);
    assert.equal(JSON.stringify(client).includes(token), false);
    assert.equal(await replyStore.get('region-reply-01'), null);

    replyStore.forgetMemory();
    const pendingText = await (await worker.fetch(new Request('https://example.test/api/reply?id=region-reply-01'), env)).text();
    assert.deepEqual(JSON.parse(pendingText), { ok: true, status: 'pending' });
    assert.equal(pendingText.includes(token), false);

    const posted = await replyTo({ id: 'region-reply-01', text: '한국에서도 보여', replyToken: token });
    assert.deepEqual(await posted.json(), { ok: true, id: 'region-reply-01' });
    replyStore.forgetMemory();

    const readyText = await (await worker.fetch(new Request('https://example.test/api/reply?id=region-reply-01'), env)).text();
    const ready = JSON.parse(readyText);
    assert.equal(ready.status, 'ready');
    assert.equal(ready.reply.text, '한국에서도 보여');
    assert.equal(ready.reply.speaker, 'team');
    assert.equal(ready.reply.speakerName, '팀장 강록');
    assert.equal(readyText.includes(token), false);
    assert.equal(readyText.includes('replyToken'), false);
    const latest = await (await worker.fetch(new Request('https://example.test/api/reply?latest=1'), env)).json();
    assert.equal(latest.reply.id, 'region-reply-01');

    const reused = await replyTo(
      { id: 'region-reply-01', text: '다시', replyToken: token },
      { Authorization: `Bearer ${token}` },
    );
    assert.equal(reused.status, 401);
    const still = await (await worker.fetch(new Request('https://example.test/api/reply?id=region-reply-01'), env)).json();
    assert.equal(still.reply.text, '한국에서도 보여');
  } finally {
    restore();
    replyStore.forgetMemory();
  }
});

test('splitTtsText keeps Korean chunks inside the upstream limit', () => {
  assert.deepEqual(splitTtsText('  안녕  '), ['안녕']);
  assert.deepEqual(splitTtsText(''), []);
  const solid = '가'.repeat(TTS_CHUNK_CHARS + 5);
  const parts = splitTtsText(solid);
  assert.deepEqual(parts, ['가'.repeat(TTS_CHUNK_CHARS), '가가가가가']);
  assert.ok(parts.every(part => part.length <= TTS_CHUNK_CHARS));
  const spaced = `${'가'.repeat(100)} ${'나'.repeat(100)}`;
  const broken = splitTtsText(spaced);
  assert.deepEqual(broken, ['가'.repeat(100), '나'.repeat(100)]);
});

test('tts serves stored audio and proxies Korean mpeg without a new key', async () => {
  replyStore.forgetMemory();
  const mpeg = (bytes, type = 'audio/mpeg') => new Response(bytes, { status: 200, headers: { 'content-type': type } });
  const calls = [];
  const restore = mockFetch(async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes('translate.googleapis.com')) return new Response('no', { status: 503 });
    if (target.includes('translate.google.com/translate_tts')) {
      const q = new URL(target).searchParams.get('q');
      if (q === '실패') return new Response('no', { status: 500 });
      return mpeg(Uint8Array.from([0xFF, 0xF3, ...new TextEncoder().encode(q)]));
    }
    return new Response('unexpected', { status: 500 });
  });
  const tts = (path, headers) => worker.fetch(new Request('https://example.test' + path, { headers }), base);
  try {
    assert.equal((await worker.fetch(new Request('https://example.test/api/tts', { method: 'POST' }), base)).status, 405);
    assert.equal((await tts('/api/tts')).status, 400);
    assert.equal((await tts('/api/tts?text=' + '가'.repeat(TTS_TEXT_MAX + 1))).status, 400);

    const direct = await synthesizeKoreanMpeg('안녕하세요', async (url) => {
      assert.equal(String(url).includes('tl=ko'), true);
      return mpeg(Uint8Array.from([9, 9]));
    });
    assert.deepEqual([...direct], [9, 9]);
    const longText = '가'.repeat(TTS_CHUNK_CHARS + 3);
    const joined = await synthesizeKoreanMpeg(longText, async (url) => {
      const q = new URL(String(url)).searchParams.get('q');
      return mpeg(new TextEncoder().encode(q));
    });
    assert.equal(joined.length, new TextEncoder().encode(longText).length);

    const spoken = await tts('/api/tts?text=' + encodeURIComponent('첫 문장. 둘째 문장'));
    assert.equal(spoken.status, 200);
    assert.equal(spoken.headers.get('content-type'), 'audio/mpeg');
    assert.equal(spoken.headers.get('cache-control'), 'no-store');
    const body = new Uint8Array(await spoken.arrayBuffer());
    assert.equal(body[0], 0xFF);
    assert.equal(body[1], 0xF3);
    assert.ok(calls.some(url => url.includes('translate.googleapis.com')));
    assert.ok(calls.some(url => url.includes('client=tw-ob')));

    const failed = await tts('/api/tts?text=실패');
    assert.equal(failed.status, 502);
    assert.equal((await failed.json()).error, 'tts_failed');

    const audio = 'aGk=';
    const posted = await worker.fetch(new Request('https://example.test/api/reply', {
      method: 'POST',
      headers: { Authorization: `Bearer ${base.GROK_WEBHOOK_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'tts-audio-0001', text: '저장음성', audioBase64: audio, audioMime: 'audio/mpeg' }),
    }), base);
    assert.equal(posted.status, 200);
    const before = calls.length;
    const stored = await tts('/api/tts?id=tts-audio-0001');
    assert.equal(stored.headers.get('content-type'), 'audio/mpeg');
    assert.equal(new TextDecoder().decode(await stored.arrayBuffer()), 'hi');
    assert.equal(calls.length, before);

    const textReply = await worker.fetch(new Request('https://example.test/api/reply', {
      method: 'POST',
      headers: { Authorization: `Bearer ${base.GROK_WEBHOOK_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'tts-text-00001', text: '본문만' }),
    }), base);
    assert.equal(textReply.status, 200);
    calls.length = 0;
    const synthesized = await tts('/api/tts?id=tts-text-00001');
    assert.equal(synthesized.status, 200);
    assert.ok(calls.some(url => url.includes('q=' + encodeURIComponent('본문만'))));

    const locked = await worker.fetch(new Request('https://example.test/api/tts?text=잠김'), { ...base, REMOTE_PIN: '1234' });
    assert.equal(locked.status, 401);
    assert.equal((await worker.fetch(new Request('https://example.test/api/tts?id=missing-id'), base)).status, 404);
  } finally {
    restore();
    replyStore.forgetMemory();
  }
});
