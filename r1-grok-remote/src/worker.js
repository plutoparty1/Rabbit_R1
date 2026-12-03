// Two-way Grok voice proxy for the rabbit r1 Creation.
// The r1 WebView cannot call the Grok Bot webhook directly: the webhook answers
// CORS preflights without Access-Control-Allow-Origin. This Worker serves the
// Creation and relays /api/trigger server-side, so the webhook secret only lives
// in hosting secrets (never in the repo, QR or device).
//
// The bot calls back POST /api/reply. Replies live for about 10 minutes.
// ChatGPT Sites does not bind Durable Objects or KV. caches.default stays in
// the colo that wrote it, and the Map stays in its isolate, so a US callback
// can return 200 while a Korean GET still sees pending. Sites does bind R2
// (env.REPLY_BLOBS). R2 reads see a completed write immediately worldwide, so
// that bucket is the shared store on Sites. A wrangler deploy uses the REPLIES
// Durable Object when R2 is absent. Memory and the colo cache remain the
// last resort for local tests.
//
// Each forwarded /api/trigger mints a replyToken and sends it only in the
// webhook payload. The token is v1.<expiry hex>.<hmac>, HMAC-SHA256 over
// requestId + expiry using GROK_WEBHOOK_SECRET. Any isolate can check it
// without a shared map. A random token stored only in memory returned 401
// when the bot called back on another isolate, because that isolate had never
// seen the pending record. POST /api/reply still accepts the webhook secret
// or X-Webhook-Signature-256. A visible pending record must match its stored
// token; a visible ready reply means the token was already used. The token is
// never returned by GET /api/reply.
// ChatGPT Sites injects an empty env.ASSETS binding, so embedded files from
// assets.mjs are served before that binding is consulted. The logical R2
// binding name is REPLY_BLOBS (.openai/hosting.json "r2").
//
// Cloudflare Wrangler injects a real env.ASSETS binding plus wrangler.jsonc vars.
// When GROK_WEBHOOK_URL is unset, the public webhook address below is used so
// Site Settings only needs the secret.

const ACTIONS = new Set(['voice', 'briefing', 'check', 'ping']);
const DEFAULT_TEXT = {
  briefing: '오늘 일정과 중요 이메일 브리핑해줘',
  check: '경기 광주 새 매물·경매와 오늘 참여 가능한 이벤트 체크해줘',
  ping: 'ping',
};
const ALLOWED_ORIGINS = new Set(['https://plutoparty1.github.io']);
const UPSTREAM_TIMEOUT_MS = 12000;
const MAX_BODY_BYTES = 4096;
const MAX_REPLY_BYTES = 1_500_000;
const MAX_TEXT_CHARS = 1000;
const MAX_REPLY_TEXT_CHARS = 4000;
const MAX_AUDIO_CHARS = 1_000_000;
export const REPLY_TTL_MS = 10 * 60 * 1000;
const CACHE_ORIGIN = 'https://r1-grok-remote.cache';

// Same public address as wrangler.jsonc vars.GROK_WEBHOOK_URL. Not a secret.
export const DEFAULT_GROK_WEBHOOK_URL = 'https://api2.cursor.sh/automations/webhook/38167a34-0e89-5e0b-9dd7-00fffb82d3b2';
export const VERSION = '1.5.0';
export const TTS_CHUNK_CHARS = 180;
export const TTS_TEXT_MAX = 800;
export const R2_BINDING = 'REPLY_BLOBS';

function corsHeaders(request) {
  const origin = request.headers.get('Origin');
  const headers = { Vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Remote-Pin, X-Webhook-Signature-256';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// Constant-time-ish string comparison so secret checks do not leak length/prefix.
function safeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function safeEqualBytes(x, y) {
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) return false;
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function checkPin(request, env) {
  if (!env.REMOTE_PIN) return null;
  const sent = request.headers.get('X-Remote-Pin');
  if (!sent) return 'pin_required';
  return safeEqual(sent, env.REMOTE_PIN) ? null : 'pin_invalid';
}

function resolveEnv(env) {
  const source = env && typeof env === 'object' ? env : {};
  return {
    ...source,
    GROK_WEBHOOK_URL: source.GROK_WEBHOOK_URL || DEFAULT_GROK_WEBHOOK_URL,
  };
}

function serveEmbedded(request, assets) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const url = new URL(request.url);
  const asset = assets[url.pathname === '/' ? '/index.html' : url.pathname];
  if (!asset) return new Response('Not found', { status: 404 });
  const body = request.method === 'HEAD'
    ? null
    : asset.encoding === 'base64'
      ? Uint8Array.from(atob(asset.body), char => char.charCodeAt(0))
      : asset.body;
  return new Response(body, {
    headers: {
      'Content-Type': asset.type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// Embedded UI wins. ChatGPT Sites sets env.ASSETS to an empty binding that is
// truthy but cannot serve dist/. A real Wrangler binding is used only when the
// file is not in the embedded map (or when this Worker was started without one).
async function serveStatic(request, env, embeddedAssets) {
  if (embeddedAssets) {
    const embedded = serveEmbedded(request, embeddedAssets);
    if (embedded.status !== 404) return embedded;
  }
  const assets = env && env.ASSETS;
  if (assets && typeof assets.fetch === 'function') {
    try {
      return await assets.fetch(request);
    } catch {
      /* empty ChatGPT Sites binding */
    }
  }
  if (embeddedAssets) return serveEmbedded(request, embeddedAssets);
  return new Response('Not found', { status: 404 });
}

async function readRaw(request, maxBytes) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) return { error: 'body_too_large' };
  return { text };
}

function parseJsonObject(text) {
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'invalid_json' };
    return { value };
  } catch {
    return { error: 'invalid_json' };
  }
}

export function normalizeRequestId(value) {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(id) ? id : '';
}

function createRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function callbackUrlFor(request) {
  return new URL('/api/reply', request.url).toString();
}

function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : '';
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || !/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function hmacBytes(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const payload = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, payload));
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

async function verifyWebhookSignature(raw, header, secret) {
  if (!header || !globalThis.crypto?.subtle) return false;
  const token = String(header).trim().replace(/^sha256=/i, '');
  const given = hexToBytes(token);
  if (!given) return false;
  const mac = await hmacBytes(secret, raw);
  return safeEqualBytes(mac, given);
}

function replyMacMessage(requestId, expSec) {
  return `v1.${requestId}.${expSec}`;
}

export async function mintReplyToken(secret, requestId, expMs = Date.now() + REPLY_TTL_MS) {
  const expSec = Math.floor(expMs / 1000);
  const mac = bytesToHex(await hmacBytes(secret, replyMacMessage(requestId, expSec)));
  return `v1.${expSec.toString(16)}.${mac}`;
}

export async function verifyReplyToken(secret, requestId, token, now = Date.now()) {
  if (!secret || typeof token !== 'string') return false;
  const match = /^v1\.([0-9a-f]{1,16})\.([0-9a-f]{64})$/i.exec(token.trim());
  if (!match) return false;
  const expSec = Number.parseInt(match[1], 16);
  if (!Number.isFinite(expSec)) return false;
  const expMs = expSec * 1000;
  if (expMs + 15_000 <= now) return false;
  if (expMs > now + REPLY_TTL_MS + 120_000) return false;
  const expected = bytesToHex(await hmacBytes(secret, replyMacMessage(requestId, expSec)));
  return safeEqual(expected, match[2].toLowerCase());
}

function presentedTokenMatches(expected, presented) {
  if (typeof presented !== 'string' || presented.length === 0) return false;
  return safeEqual(presented, expected);
}

function cleanToken(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// Pending record on this store: only its saved token matches.
// No record (other isolate, empty colo cache): the HMAC token is enough.
// A ready reply means this id already consumed the one-time token.
async function replyTokenAuthorizes(env, raw, bearer) {
  const body = parseJsonObject(raw);
  if (body.error) return false;
  const id = normalizeRequestId(body.value.id);
  if (!id) return false;
  const bodyToken = cleanToken(body.value.replyToken);
  const headerToken = cleanToken(bearer);
  if (!bodyToken && !headerToken) return false;

  let record = null;
  try { record = await selectStore(env).get(id); } catch { record = null; }
  if (record && record.status !== 'pending') return false;

  const expected = record && record.status === 'pending' && typeof record.replyToken === 'string'
    ? record.replyToken
    : '';
  if (expected) {
    if (await storedTokenOk(env, id, expected, headerToken)) return true;
    if (await storedTokenOk(env, id, expected, bodyToken)) return true;
    return false;
  }

  if (!env.GROK_WEBHOOK_SECRET) return false;
  if (headerToken && await verifyReplyToken(env.GROK_WEBHOOK_SECRET, id, headerToken)) return true;
  if (bodyToken && await verifyReplyToken(env.GROK_WEBHOOK_SECRET, id, bodyToken)) return true;
  return false;
}

async function storedTokenOk(env, id, expected, presented) {
  if (!presentedTokenMatches(expected, presented)) return false;
  if (!env.GROK_WEBHOOK_SECRET || !/^v1\./i.test(presented)) return true;
  return verifyReplyToken(env.GROK_WEBHOOK_SECRET, id, presented);
}

async function authorizeReply(request, env, raw) {
  const bearer = bearerToken(request);
  if (env.GROK_WEBHOOK_SECRET) {
    if (bearer && safeEqual(bearer, env.GROK_WEBHOOK_SECRET)) return null;
    const signature = request.headers.get('X-Webhook-Signature-256');
    if (signature && await verifyWebhookSignature(raw, signature, env.GROK_WEBHOOK_SECRET)) return null;
  }
  if (await replyTokenAuthorizes(env, raw, bearer)) return null;
  if (!env.GROK_WEBHOOK_SECRET) return 'webhook_not_configured';
  return 'unauthorized';
}

function clipText(value, max) {
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  return text.length > max ? text.slice(0, max) : text;
}

function normalizeAudio(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') return null;
  const compact = value.replace(/\s+/g, '');
  if (!compact) return '';
  if (compact.length > MAX_AUDIO_CHARS || compact.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  return compact;
}

function normalizeMime(value, hasAudio) {
  if (!hasAudio) return '';
  if (value == null || value === '') return 'audio/mpeg';
  if (typeof value !== 'string') return null;
  const mime = value.trim().toLowerCase();
  if (!/^audio\/[a-z0-9.+-]{1,40}$/.test(mime)) return null;
  return mime;
}

function publicReply(record) {
  // Allow-list. replyToken, status, and expiresAt stay on the stored record.
  const reply = {
    id: record.id,
    speaker: record.speaker,
    speakerName: record.speakerName,
    text: record.text,
    createdAt: record.createdAt,
  };
  if (record.audioBase64) reply.audioBase64 = record.audioBase64;
  if (record.audioMime) reply.audioMime = record.audioMime;
  return reply;
}

async function defaultGetCache() {
  try {
    const cache = globalThis.caches && globalThis.caches.default;
    if (cache && typeof cache.put === 'function' && typeof cache.match === 'function') return cache;
  } catch {
    /* Node tests and hosts without the Cache API */
  }
  return null;
}

function cacheRequest(id) {
  return new Request(`${CACHE_ORIGIN}/reply/${encodeURIComponent(id)}`);
}

function normalizeStoredReply(reply, nowMs, ttlMs) {
  const pending = reply?.status === 'pending';
  const record = { ...reply, expiresAt: nowMs + ttlMs };
  if (!pending) delete record.replyToken;
  return record;
}

export function createReplyStore(options = {}) {
  const ttlMs = options.ttlMs ?? REPLY_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const getCache = options.getCache ?? defaultGetCache;
  const memory = new Map();
  let latestId = null;

  function live(record) {
    return Boolean(record && record.expiresAt > now());
  }

  function remember(record, trackLatest) {
    for (const [key, value] of memory) if (!live(value)) memory.delete(key);
    memory.set(record.id, record);
    if (trackLatest) latestId = record.id;
    while (memory.size > 50) {
      const oldest = memory.keys().next().value;
      if (oldest === record.id) break;
      memory.delete(oldest);
    }
  }

  async function forgetLatestIf(id) {
    if (latestId === id) latestId = null;
    try {
      const cache = await getCache();
      if (!cache || typeof cache.match !== 'function') return;
      const res = await cache.match(cacheRequest('latest'));
      if (!res) return;
      const current = await res.json();
      if (current && current.id === id) await cache.delete?.(cacheRequest('latest'));
    } catch {
      /* Losing the latest pointer must not drop the pending token. */
    }
  }

  async function readCache(id) {
    try {
      const cache = await getCache();
      if (!cache) return null;
      const res = await cache.match(cacheRequest(id));
      if (!res) return null;
      const record = await res.json();
      if (!record || typeof record !== 'object' || !live(record)) {
        try { await cache.delete?.(cacheRequest(id)); } catch { /* ignore */ }
        return null;
      }
      return record;
    } catch {
      return null;
    }
  }

  async function put(reply) {
    const record = normalizeStoredReply(reply, now(), ttlMs);
    const pending = record.status === 'pending';
    if (pending) await forgetLatestIf(record.id);
    remember(record, !pending);
    try {
      const cache = await getCache();
      if (cache) {
        const headers = {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${Math.max(1, Math.ceil(ttlMs / 1000))}`,
        };
        const body = JSON.stringify(record);
        await cache.put(cacheRequest(record.id), new Response(body, { headers }));
        if (!pending) await cache.put(cacheRequest('latest'), new Response(body, { headers }));
      }
    } catch {
      /* The in-memory copy still serves this isolate. */
    }
    return record;
  }

  async function get(id) {
    const cached = memory.get(id);
    // A ready reply can be served from this isolate. A pending token must be
    // re-read from cache: another isolate may already have overwritten it with
    // the reply, and this isolate's memory must not keep the token alive or
    // hide that reply from GET /api/reply.
    if (live(cached) && cached.status !== 'pending') return cached;
    if (cached && !live(cached)) memory.delete(id);
    const record = await readCache(id);
    if (record) {
      memory.set(record.id, record);
      return record;
    }
    return live(cached) ? cached : null;
  }

  async function getLatest() {
    if (latestId) {
      const record = await get(latestId);
      if (record && record.status !== 'pending') return record;
      if (!record) latestId = null;
    }
    const record = await readCache('latest');
    if (!record || record.status === 'pending') return null;
    const inMemory = memory.get(record.id);
    if (live(inMemory)) {
      if (inMemory.status === 'pending') return null;
      latestId = inMemory.id;
      return inMemory;
    }
    latestId = record.id;
    memory.set(record.id, record);
    return record;
  }

  function forgetMemory() {
    memory.clear();
    latestId = null;
  }

  return { put, get, getLatest, forgetMemory, ttlMs };
}

export const replyStore = createReplyStore();

const BUCKET_TTL_FLOOR_SEC = 60;
const durableStores = new WeakMap();

export async function handleBucketRequest(storage, request, now = () => Date.now()) {
  const url = new URL(request.url);
  const respond = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  if (url.pathname === '/put' && request.method === 'POST') {
    let record;
    try { record = await request.json(); } catch { return respond({ ok: false }, 400); }
    if (!record || typeof record.id !== 'string') return respond({ ok: false }, 400);
    const expiresAt = typeof record.expiresAt === 'number' ? record.expiresAt : now() + REPLY_TTL_MS;
    const ttlSec = Math.max(BUCKET_TTL_FLOOR_SEC, Math.ceil((expiresAt - now()) / 1000));
    await storage.put(`reply:${record.id}`, record, { expirationTtl: ttlSec });
    if (record.status === 'pending') {
      const latest = await storage.get('latest');
      if (latest === record.id) await storage.delete('latest');
    } else {
      await storage.put('latest', record.id, { expirationTtl: ttlSec });
    }
    return respond({ ok: true });
  }

  if (url.pathname === '/get' && request.method === 'GET') {
    const id = url.searchParams.get('id') || '';
    const record = await storage.get(`reply:${id}`);
    if (!record || typeof record.expiresAt !== 'number' || record.expiresAt <= now()) return respond(null);
    return respond(record);
  }

  if (url.pathname === '/latest' && request.method === 'GET') {
    const id = await storage.get('latest');
    if (typeof id !== 'string' || !id) return respond(null);
    const record = await storage.get(`reply:${id}`);
    if (!record || record.status === 'pending' || typeof record.expiresAt !== 'number' || record.expiresAt <= now()) {
      return respond(null);
    }
    return respond(record);
  }

  return respond({ ok: false }, 404);
}

export class ReplyBucket {
  constructor(state) {
    this.storage = state.storage;
  }

  fetch(request) {
    return handleBucketRequest(this.storage, request);
  }
}

export function createMemoryNamespace() {
  const map = new Map();
  const now = () => Date.now();
  const storage = {
    async get(key) {
      const row = map.get(key);
      if (!row) return undefined;
      if (row.expiresAt <= now()) {
        map.delete(key);
        return undefined;
      }
      return row.value;
    },
    async put(key, value, opts = {}) {
      const ttlSec = opts.expirationTtl ?? 600;
      map.set(key, { value, expiresAt: now() + ttlSec * 1000 });
    },
    async delete(key) { map.delete(key); },
  };
  const bucket = {
    fetch(input, init) {
      const request = input instanceof Request ? input : new Request(input, init);
      return handleBucketRequest(storage, request, now);
    },
  };
  return {
    idFromName() { return 'r1-grok-replies'; },
    get() { return bucket; },
  };
}

function hasReplyBucket(env) {
  return Boolean(env && env.REPLIES && typeof env.REPLIES.idFromName === 'function' && typeof env.REPLIES.get === 'function');
}

const r2Stores = new WeakMap();

function hasR2(env) {
  const bucket = env && env[R2_BINDING];
  return Boolean(bucket && typeof bucket.put === 'function' && typeof bucket.get === 'function');
}

export function replyStoreKind(env) {
  if (hasR2(env)) return 'r2';
  if (hasReplyBucket(env)) return 'durable';
  return 'memory';
}

export function createR2ReplyStore(bucket, options = {}) {
  const now = options.now ?? (() => Date.now());
  const ttlMs = options.ttlMs ?? REPLY_TTL_MS;
  const keyFor = id => `reply/${id}`;

  async function readRecord(id) {
    const obj = await bucket.get(keyFor(id));
    if (!obj) return null;
    const record = typeof obj.json === 'function' ? await obj.json() : JSON.parse(await obj.text());
    if (!record || typeof record.expiresAt !== 'number' || record.expiresAt <= now()) {
      try { await bucket.delete?.(keyFor(id)); } catch { /* ignore */ }
      return null;
    }
    return record;
  }

  return {
    async put(reply) {
      const record = normalizeStoredReply(reply, now(), ttlMs);
      await bucket.put(keyFor(record.id), JSON.stringify(record), {
        httpMetadata: { contentType: 'application/json; charset=utf-8' },
      });
      if (record.status === 'pending') {
        const latest = await bucket.get('reply-latest');
        if (latest && (await latest.text()).trim() === record.id) await bucket.delete?.('reply-latest');
      } else {
        await bucket.put('reply-latest', record.id, {
          httpMetadata: { contentType: 'text/plain; charset=utf-8' },
        });
      }
      return record;
    },
    get: readRecord,
    async getLatest() {
      const latest = await bucket.get('reply-latest');
      if (!latest) return null;
      const id = (await latest.text()).trim();
      if (!normalizeRequestId(id)) return null;
      const record = await readRecord(id);
      if (!record || record.status === 'pending') return null;
      return record;
    },
    forgetMemory() {},
  };
}

export function createMemoryR2Bucket() {
  const objects = new Map();
  return {
    async put(key, value) {
      objects.set(key, typeof value === 'string' ? value : String(value));
    },
    async get(key) {
      if (!objects.has(key)) return null;
      const text = objects.get(key);
      return {
        async text() { return text; },
        async json() { return JSON.parse(text); },
      };
    },
    async delete(key) { objects.delete(key); },
  };
}

export function createDurableReplyStore(namespace) {
  let stub;
  const bucket = () => {
    if (!stub) stub = namespace.get(namespace.idFromName('r1-grok-replies'));
    return stub;
  };
  async function read(path) {
    const res = await bucket().fetch(`https://reply-bucket.internal${path}`);
    if (!res.ok) return null;
    return res.json();
  }
  return {
    async put(reply) {
      const record = normalizeStoredReply(reply, Date.now(), REPLY_TTL_MS);
      const res = await bucket().fetch('https://reply-bucket.internal/put', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      if (!res.ok) throw new Error('reply_bucket_put_failed');
      return record;
    },
    async get(id) {
      const record = await read(`/get?id=${encodeURIComponent(id)}`);
      return record || null;
    },
    async getLatest() {
      const record = await read('/latest');
      return record || null;
    },
    forgetMemory() {},
  };
}

function selectStore(env) {
  if (env && env.REPLY_STORE && typeof env.REPLY_STORE.put === 'function' && typeof env.REPLY_STORE.get === 'function') {
    return env.REPLY_STORE;
  }
  if (hasR2(env)) {
    let store = r2Stores.get(env[R2_BINDING]);
    if (!store) {
      store = createR2ReplyStore(env[R2_BINDING]);
      r2Stores.set(env[R2_BINDING], store);
    }
    return store;
  }
  if (hasReplyBucket(env)) {
    let store = durableStores.get(env.REPLIES);
    if (!store) {
      store = createDurableReplyStore(env.REPLIES);
      durableStores.set(env.REPLIES, store);
    }
    return store;
  }
  return replyStore;
}

async function putReply(env, reply) {
  const store = selectStore(env);
  try {
    return await store.put(reply);
  } catch {
    if (store !== replyStore) return replyStore.put(reply);
    throw new Error('reply_store_failed');
  }
}

async function readReply(env, id, latest) {
  const store = selectStore(env);
  const pull = target => (id ? target.get(id) : latest ? target.getLatest() : null);
  let record = null;
  try {
    record = await pull(store);
  } catch {
    record = null;
  }
  if (store !== replyStore && (!record || record.status === 'pending')) {
    const local = await pull(replyStore);
    if (local && local.status !== 'pending') record = local;
  }
  return record;
}

async function handleTrigger(request, env) {
  if (!env.GROK_WEBHOOK_SECRET) return json(request, { ok: false, error: 'webhook_not_configured' }, 500);
  if (!env.GROK_WEBHOOK_URL) return json(request, { ok: false, error: 'webhook_url_missing' }, 500);

  const pinError = checkPin(request, env);
  if (pinError) return json(request, { ok: false, error: pinError }, 401);

  const raw = await readRaw(request, MAX_BODY_BYTES);
  if (raw.error) return json(request, { ok: false, error: raw.error }, raw.error === 'body_too_large' ? 413 : 400);
  const body = parseJsonObject(raw.text);
  if (body.error) return json(request, { ok: false, error: body.error }, 400);

  const action = typeof body.value.action === 'string' ? body.value.action : '';
  if (!ACTIONS.has(action)) return json(request, { ok: false, error: 'invalid_action' }, 400);

  let text = typeof body.value.text === 'string' ? body.value.text.trim() : '';
  if (!text) text = DEFAULT_TEXT[action] || '';
  if (!text) return json(request, { ok: false, error: 'empty_text' }, 400);
  if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS);

  // ping only verifies Worker + PIN + secret configuration; it does not wake Grok Bot.
  if (action === 'ping') return json(request, { ok: true, status: 200, action, forwarded: false });

  const requestId = normalizeRequestId(body.value.requestId) || createRequestId();
  const replyToken = await mintReplyToken(env.GROK_WEBHOOK_SECRET, requestId, Date.now() + REPLY_TTL_MS);
  const sentAt = new Date().toISOString();
  // Store before the webhook call so a fast callback on this same store still
  // matches the saved token. A different isolate can verify the HMAC alone.
  await putReply(env, {
    id: requestId,
    status: 'pending',
    replyToken,
    createdAt: sentAt,
  });
  const payload = {
    action,
    text,
    source: 'rabbit-r1',
    sentAt,
    requestId,
    callbackUrl: callbackUrlFor(request),
    replyToken,
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(env.GROK_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GROK_WEBHOOK_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    try { await upstream.arrayBuffer(); } catch { /* the body is not needed */ }
    // replyToken stays in the webhook payload and the pending record only.
    if (upstream.ok) return json(request, { ok: true, status: upstream.status, action, requestId });
    const error = upstream.status === 401 || upstream.status === 403 ? 'upstream_rejected' : `upstream_${upstream.status}`;
    return json(request, { ok: false, error, status: upstream.status }, 502);
  } catch (error) {
    if (error && error.name === 'AbortError') return json(request, { ok: false, error: 'upstream_timeout' }, 504);
    return json(request, { ok: false, error: 'upstream_unreachable' }, 502);
  } finally {
    clearTimeout(timer);
  }
}

const TTS_SOURCES = [
  text => `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=ko&q=${encodeURIComponent(text)}`,
  text => `https://translate.google.com/translate_tts?ie=UTF-8&tl=ko&client=tw-ob&q=${encodeURIComponent(text)}`,
];

export function splitTtsText(text, limit = TTS_CHUNK_CHARS) {
  const clean = String(text || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    if (clean.length - start <= limit) {
      chunks.push(clean.slice(start));
      break;
    }
    const window = clean.slice(start, start + limit);
    let cut = -1;
    for (const mark of ['\n', '。', '.', '!', '?', '…', ' ']) {
      const at = window.lastIndexOf(mark);
      if (at > limit * 0.4) cut = Math.max(cut, at + 1);
    }
    if (cut < 1) cut = limit;
    const piece = clean.slice(start, start + cut).trim();
    if (piece) chunks.push(piece);
    start += cut;
    while (clean[start] === ' ') start += 1;
  }
  return chunks;
}

function bytesFromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function isMpeg(bytes, contentType) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2) return false;
  if (contentType && /audio\/(?:mpeg|mp3)/i.test(contentType)) return true;
  return bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0;
}

function ttsFail(code) {
  return Object.assign(new Error(code), { code });
}

async function fetchTtsChunk(text, fetchImpl) {
  let last = ttsFail('tts_failed');
  for (const source of TTS_SOURCES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetchImpl(source(text), {
        headers: {
          Accept: 'audio/mpeg',
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        last = ttsFail('tts_failed');
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!isMpeg(bytes, res.headers.get('content-type'))) {
        last = ttsFail('tts_failed');
        continue;
      }
      return bytes;
    } catch (error) {
      if (error && error.name === 'AbortError') throw ttsFail('tts_timeout');
      last = ttsFail('tts_failed');
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}

export async function synthesizeKoreanMpeg(text, fetchImpl = globalThis.fetch) {
  const parts = splitTtsText(text).map(part => part.slice(0, TTS_CHUNK_CHARS)).filter(Boolean);
  if (!parts.length) throw ttsFail('empty_text');
  const pieces = [];
  for (const part of parts) pieces.push(await fetchTtsChunk(part, fetchImpl));
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}

function audioResponse(request, bytes, type) {
  return new Response(bytes, {
    status: 200,
    headers: {
      ...corsHeaders(request),
      'Content-Type': type || 'audio/mpeg',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function handleTts(request, env) {
  const pinError = checkPin(request, env);
  if (pinError) return json(request, { ok: false, error: pinError }, 401);
  const url = new URL(request.url);
  const id = normalizeRequestId(url.searchParams.get('id') || '');
  const queryText = url.searchParams.get('text');
  try {
    if (id) {
      const record = await readReply(env, id, false);
      if (!record || record.status === 'pending') return json(request, { ok: false, error: 'not_ready' }, 404);
      if (record.audioBase64) {
        try {
          const bytes = bytesFromBase64(record.audioBase64);
          if (bytes.length) return audioResponse(request, bytes, record.audioMime || 'audio/mpeg');
        } catch { /* synthesize the text instead */ }
      }
      const text = String(record.text || '').trim().slice(0, TTS_TEXT_MAX);
      if (!text) return json(request, { ok: false, error: 'empty_text' }, 400);
      const bytes = await synthesizeKoreanMpeg(text);
      return audioResponse(request, bytes, 'audio/mpeg');
    }
    if (typeof queryText === 'string' && queryText.trim()) {
      const text = queryText.trim();
      if (text.length > TTS_TEXT_MAX) return json(request, { ok: false, error: 'text_too_long' }, 400);
      const bytes = await synthesizeKoreanMpeg(text);
      return audioResponse(request, bytes, 'audio/mpeg');
    }
  } catch (error) {
    const code = error && error.code === 'tts_timeout' ? 'tts_timeout' : 'tts_failed';
    return json(request, { ok: false, error: code }, code === 'tts_timeout' ? 504 : 502);
  }
  return json(request, { ok: false, error: 'missing_text' }, 400);
}

async function handleReplyPost(request, env) {
  const raw = await readRaw(request, MAX_REPLY_BYTES);
  if (raw.error) return json(request, { ok: false, error: raw.error }, 413);
  const authError = await authorizeReply(request, env, raw.text);
  if (authError) return json(request, { ok: false, error: authError }, authError === 'webhook_not_configured' ? 500 : 401);

  const body = parseJsonObject(raw.text);
  if (body.error) return json(request, { ok: false, error: body.error }, 400);

  const id = normalizeRequestId(body.value.id);
  if (!id) return json(request, { ok: false, error: 'invalid_id' }, 400);

  const audioBase64 = normalizeAudio(body.value.audioBase64);
  if (audioBase64 == null) return json(request, { ok: false, error: 'invalid_audio' }, 400);
  const audioMime = normalizeMime(body.value.audioMime, Boolean(audioBase64));
  if (audioMime == null) return json(request, { ok: false, error: 'invalid_audio' }, 400);

  if (typeof body.value.text !== 'string') return json(request, { ok: false, error: 'invalid_text' }, 400);
  const text = clipText(body.value.text, MAX_REPLY_TEXT_CHARS);
  if (!text && !audioBase64) return json(request, { ok: false, error: 'empty_text' }, 400);

  const speaker = clipText(typeof body.value.speaker === 'string' ? body.value.speaker : '', 40) || 'team';
  let speakerName = clipText(typeof body.value.speakerName === 'string' ? body.value.speakerName : '', 40);
  if (!speakerName) speakerName = speaker === 'team' ? '팀장 강록' : speaker;

  const reply = {
    id,
    speaker,
    speakerName,
    text,
    createdAt: new Date().toISOString(),
  };
  if (audioBase64) reply.audioBase64 = audioBase64;
  if (audioMime) reply.audioMime = audioMime;
  await putReply(env, reply);
  return json(request, { ok: true, id });
}

async function handleReplyGet(request, env) {
  const pinError = checkPin(request, env);
  if (pinError) return json(request, { ok: false, error: pinError }, 401);
  const url = new URL(request.url);
  const latest = url.searchParams.get('latest') === '1';
  const id = normalizeRequestId(url.searchParams.get('id') || '');
  if (!latest && !id) return json(request, { ok: false, error: 'missing_id' }, 400);
  const record = await readReply(env, id, latest);
  if (!record || record.status === 'pending') return json(request, { ok: true, status: 'pending' });
  return json(request, { ok: true, status: 'ready', reply: publicReply(record) });
}

export function createFetch(embeddedAssets = null) {
  return async function fetch(request, env, ctx) {
    void ctx;
    env = resolveEnv(env);
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) return serveStatic(request, env, embeddedAssets);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) });

    if (url.pathname === '/api/health') {
      if (request.method !== 'GET') return json(request, { ok: false, error: 'method_not_allowed' }, 405);
      return json(request, {
        ok: true,
        webhookConfigured: Boolean(env.GROK_WEBHOOK_SECRET),
        pinRequired: Boolean(env.REMOTE_PIN),
        version: VERSION,
        replyStore: replyStoreKind(env),
      });
    }

    if (url.pathname === '/api/trigger') {
      if (request.method !== 'POST') return json(request, { ok: false, error: 'method_not_allowed' }, 405);
      return handleTrigger(request, env);
    }

    if (url.pathname === '/api/reply') {
      if (request.method === 'POST') return handleReplyPost(request, env);
      if (request.method === 'GET') return handleReplyGet(request, env);
      return json(request, { ok: false, error: 'method_not_allowed' }, 405);
    }

    if (url.pathname === '/api/tts') {
      if (request.method !== 'GET') return json(request, { ok: false, error: 'method_not_allowed' }, 405);
      return handleTts(request, env);
    }

    return json(request, { ok: false, error: 'not_found' }, 404);
  };
}

export default {
  fetch: createFetch(null),
};
