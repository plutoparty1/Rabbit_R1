import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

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
  assert.deepEqual(data, { ok: true, pinRequired: true, webhookConfigured: true });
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
    const res = await worker.fetch(post({ action: 'voice', text: '  안녕  ' }), base);
    assert.deepEqual(await res.json(), { ok: true, status: 202, action: 'voice' });
    assert.equal(seen.url, base.GROK_WEBHOOK_URL);
    assert.equal(seen.init.headers.Authorization, 'Bearer unit-test-secret');
    assert.equal(seen.init.headers['Content-Type'], 'application/json');
    const sent = JSON.parse(seen.init.body);
    assert.equal(sent.action, 'voice');
    assert.equal(sent.text, '안녕');
    assert.equal(sent.source, 'rabbit-r1');
    assert.ok(!Number.isNaN(Date.parse(sent.sentAt)));
  } finally { restore(); }
});

test('briefing/check get default text; ping never calls upstream', async () => {
  const calls = [];
  const restore = mockFetch(async (url, init) => { calls.push(JSON.parse(init.body)); return new Response('ok'); });
  try {
    await worker.fetch(post({ action: 'briefing' }), base);
    await worker.fetch(post({ action: 'check' }), base);
    const ping = await (await worker.fetch(post({ action: 'ping' }), base)).json();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].text, '오늘 일정과 중요 이메일 브리핑해줘');
    assert.equal(calls[1].text, '경기 광주 새 매물·경매와 오늘 참여 가능한 이벤트 체크해줘');
    assert.equal(ping.forwarded, false);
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
