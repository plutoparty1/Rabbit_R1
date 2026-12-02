// Grok Bot remote proxy for the rabbit r1 Creation.
// The browser (r1 WebView) cannot call the Grok Bot webhook directly because the
// webhook answers CORS preflights without Access-Control-Allow-Origin. This Worker
// serves the Creation and relays /api/trigger server-side, so the webhook secret
// only ever lives in Cloudflare secrets (never in the repo, QR or device).

const ACTIONS = new Set(['voice', 'briefing', 'check', 'ping']);
const DEFAULT_TEXT = {
  briefing: '오늘 일정과 중요 이메일 브리핑해줘',
  check: '경기 광주 새 매물·경매와 오늘 참여 가능한 이벤트 체크해줘',
  ping: 'ping',
};
const ALLOWED_ORIGINS = new Set(['https://plutoparty1.github.io']);
const UPSTREAM_TIMEOUT_MS = 12000;
const MAX_BODY_BYTES = 4096;
const MAX_TEXT_CHARS = 1000;

function corsHeaders(request) {
  const origin = request.headers.get('Origin');
  const headers = { Vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Remote-Pin';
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

// Constant-time-ish string comparison so the PIN check does not leak its length/prefix.
function safeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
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

async function readBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { error: 'body_too_large' };
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'invalid_json' };
    return { value };
  } catch {
    return { error: 'invalid_json' };
  }
}

async function handleTrigger(request, env) {
  if (!env.GROK_WEBHOOK_SECRET) return json(request, { ok: false, error: 'webhook_not_configured' }, 500);
  if (!env.GROK_WEBHOOK_URL) return json(request, { ok: false, error: 'webhook_url_missing' }, 500);

  const pinError = checkPin(request, env);
  if (pinError) return json(request, { ok: false, error: pinError }, 401);

  const body = await readBody(request);
  if (body.error) return json(request, { ok: false, error: body.error }, body.error === 'body_too_large' ? 413 : 400);

  const action = typeof body.value.action === 'string' ? body.value.action : '';
  if (!ACTIONS.has(action)) return json(request, { ok: false, error: 'invalid_action' }, 400);

  let text = typeof body.value.text === 'string' ? body.value.text.trim() : '';
  if (!text) text = DEFAULT_TEXT[action] || '';
  if (!text) return json(request, { ok: false, error: 'empty_text' }, 400);
  if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS);

  // ping only verifies Worker + PIN + secret configuration; it does not wake Grok Bot.
  if (action === 'ping') return json(request, { ok: true, status: 200, action, forwarded: false });

  const payload = { action, text, source: 'rabbit-r1', sentAt: new Date().toISOString() };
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
    if (upstream.ok) return json(request, { ok: true, status: upstream.status, action });
    const error = upstream.status === 401 || upstream.status === 403 ? 'upstream_rejected' : `upstream_${upstream.status}`;
    return json(request, { ok: false, error, status: upstream.status }, 502);
  } catch (error) {
    if (error && error.name === 'AbortError') return json(request, { ok: false, error: 'upstream_timeout' }, 504);
    return json(request, { ok: false, error: 'upstream_unreachable' }, 502);
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not found', { status: 404 });
    }

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) });

    if (url.pathname === '/api/health') {
      if (request.method !== 'GET') return json(request, { ok: false, error: 'method_not_allowed' }, 405);
      return json(request, {
        ok: true,
        pinRequired: Boolean(env.REMOTE_PIN),
        webhookConfigured: Boolean(env.GROK_WEBHOOK_SECRET),
      });
    }

    if (url.pathname === '/api/trigger') {
      if (request.method !== 'POST') return json(request, { ok: false, error: 'method_not_allowed' }, 405);
      return handleTrigger(request, env);
    }

    return json(request, { ok: false, error: 'not_found' }, 404);
  },
};
