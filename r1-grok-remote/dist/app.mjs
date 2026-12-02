// Grok Bot remote for rabbit r1 (240x282).
// R1 WebView rules followed here:
//  - no touchstart + preventDefault (crashes the WebView after ~3s); only click/pointer/key events
//  - no AbortSignal.timeout(); manual AbortController + setTimeout
//  - window.creationStorage is injected late: retry 5 x 100ms, IndexedDB backup
const $ = id => document.getElementById(id);
const cards = [...document.querySelectorAll('.card')];
const statusEl = $('status');
const connEl = $('conn');

const ACTIONS = {
  voice: { label: '자유 음성 지시' },
  briefing: { label: '일정·메일 브리핑', text: '오늘 일정과 중요 이메일 브리핑해줘' },
  check: { label: '매물·이벤트 체크', text: '경기 광주 새 매물·경매와 오늘 참여 가능한 이벤트 체크해줘' },
};
const ORDER = ['voice', 'briefing', 'check'];
const REQUEST_TIMEOUT_MS = 15000;
const VOICE_MAX_MS = 30000;
const VOICE_FINAL_MS = 8000;

let selected = 0;
let busy = false;
let pin = '';
let statusTimer = null;

/* ---------- status bar ---------- */
function setStatus(text, state = 'idle', autoResetMs = 0) {
  clearTimeout(statusTimer);
  statusEl.textContent = text;
  statusEl.dataset.state = state;
  if (autoResetMs) statusTimer = setTimeout(() => setStatus(readyText(), 'idle'), autoResetMs);
}
let readyMessage = '휠로 선택 · 버튼으로 실행';
const readyText = () => readyMessage;

/* ---------- selection ---------- */
function render() {
  cards.forEach((card, i) => card.classList.toggle('selected', i === selected));
}
function select(i) {
  selected = Math.max(0, Math.min(ORDER.length - 1, i));
  render();
}
cards.forEach((card, i) => {
  card.addEventListener('click', () => { select(i); activate(ORDER[i]); });
});

/* ---------- storage: creationStorage.secure + IndexedDB backup ---------- */
const PIN_KEY = 'remote_pin';
const encode = value => btoa(unescape(encodeURIComponent(value)));
const decode = value => decodeURIComponent(escape(atob(value)));
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);

async function secureStore() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const secure = window.creationStorage && window.creationStorage.secure;
    if (secure) return secure;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return (window.creationStorage && window.creationStorage.secure) || null;
}

function idb(method, value) {
  return new Promise((resolve, reject) => {
    let db; let done = false;
    const finish = (error, result) => {
      if (done) return;
      done = true; clearTimeout(timer);
      if (db) db.close();
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('idb_timeout')), 2000);
    let req;
    try { req = indexedDB.open('r1_grok_remote', 1); } catch (error) { finish(error); return; }
    req.onupgradeneeded = () => req.result.createObjectStore('config');
    req.onerror = () => finish(req.error);
    req.onblocked = () => finish(new Error('idb_blocked'));
    req.onsuccess = () => {
      db = req.result;
      if (done) { db.close(); return; }
      try {
        const tx = db.transaction('config', method === 'get' ? 'readonly' : 'readwrite');
        const store = tx.objectStore('config');
        const op = method === 'put' ? store.put(value, PIN_KEY) : method === 'delete' ? store.delete(PIN_KEY) : store.get(PIN_KEY);
        tx.oncomplete = () => finish(null, op.result);
        tx.onerror = tx.onabort = () => finish(tx.error || new Error('idb_failed'));
      } catch (error) { finish(error); }
    };
  });
}

const pinStore = {
  async load() {
    try { const v = await idb('get'); if (typeof v === 'string' && v) return v; } catch { /* try secure storage */ }
    const secure = await secureStore();
    if (!secure) return '';
    try { const raw = await withTimeout(Promise.resolve(secure.getItem(PIN_KEY)), 2000); return raw ? decode(raw) : ''; } catch { return ''; }
  },
  async save(value) {
    let saved = false;
    try { await idb('put', value); saved = true; } catch { /* secure storage below */ }
    const secure = await secureStore();
    if (secure) {
      try { await withTimeout(Promise.resolve(secure.setItem(PIN_KEY, encode(value))), 2000); saved = true; } catch { /* keep IndexedDB result */ }
    }
    return saved;
  },
  async clear() {
    try { await idb('delete'); } catch { /* ignore */ }
    const secure = await secureStore();
    if (secure) { try { await withTimeout(Promise.resolve(secure.removeItem(PIN_KEY)), 2000); } catch { /* ignore */ } }
  },
};

/* ---------- network ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (pin) headers['X-Remote-Pin'] = pin;
    const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: controller.signal, cache: 'no-store' });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON response */ }
    return { httpStatus: res.status, data: data || { ok: false, error: 'bad_response' } };
  } finally {
    clearTimeout(timer);
  }
}

const ERROR_TEXT = {
  pin_required: 'PIN이 필요해요 · ⚙에서 입력',
  pin_invalid: 'PIN이 틀렸어요 · ⚙에서 다시 입력',
  webhook_not_configured: '서버에 웹훅 시크릿이 없어요 (README 참고)',
  webhook_url_missing: '서버에 웹훅 주소가 없어요',
  upstream_timeout: '그록 봇 응답 시간 초과 · 다시 시도',
  upstream_rejected: '그록 웹훅 인증 실패 · 시크릿 확인',
  upstream_unreachable: '그록 서버에 연결하지 못했어요',
  invalid_action: '알 수 없는 동작이에요',
  body_too_large: '내용이 너무 길어요',
};

async function send(action, text) {
  if (busy) return;
  busy = true;
  setStatus('전송 중…', 'sending');
  try {
    const { data } = await api('/api/trigger', { method: 'POST', body: { action, text } });
    if (data.ok) {
      setConn('ok');
      if (action === 'ping') setStatus('연결 정상 ✓ (그록 봇은 호출 안 함)', 'ok', 6000);
      else setStatus('전송 완료 ✓ 그록 봇 채팅 확인', 'ok', 8000);
    } else {
      const message = ERROR_TEXT[data.error] || `전송 실패: ${data.error || '알 수 없음'}`;
      setConn('err');
      setStatus(message, 'err', 10000);
      if (data.error === 'pin_required' || data.error === 'pin_invalid') openPin();
    }
  } catch (error) {
    setConn('err');
    setStatus(error && error.name === 'AbortError' ? '응답 시간 초과 · 네트워크 확인' : '네트워크 오류 · Wi-Fi 확인', 'err', 10000);
  } finally {
    busy = false;
  }
}

function setConn(kind) { connEl.className = `dot ${kind || ''}`; }

async function checkHealth() {
  try {
    const { data } = await api('/api/health');
    if (!data.ok) throw new Error('health');
    if (!data.webhookConfigured) { setConn('warn'); readyMessage = '서버 시크릿 미설정 (README 참고)'; setStatus(readyMessage, 'warn'); return; }
    if (data.pinRequired && !pin) { setConn('warn'); readyMessage = 'PIN 필요 · ⚙에서 입력'; setStatus(readyMessage, 'warn'); return; }
    setConn('ok');
    readyMessage = '휠로 선택 · 버튼으로 실행';
    setStatus(readyMessage, 'idle');
  } catch {
    setConn('err');
    readyMessage = '서버에 연결할 수 없어요';
    setStatus(readyMessage, 'err');
  }
}

/* ---------- modals ---------- */
const textModal = $('textModal');
const pinModal = $('pinModal');
const modalOpen = () => !textModal.hidden || !pinModal.hidden;

function openText() {
  if (modalOpen()) return;
  textModal.hidden = false;
  $('textInput').value = '';
  setTimeout(() => $('textInput').focus(), 0);
}
function closeText() {
  textModal.hidden = true;
  $('textInput').blur();
}
function openPin() {
  if (!textModal.hidden) closeText();
  pinModal.hidden = false;
  $('pinInput').value = pin;
  setTimeout(() => $('pinInput').focus(), 0);
}
function closePin() {
  pinModal.hidden = true;
  $('pinInput').blur();
}

$('textCancel').addEventListener('click', closeText);
$('textSend').addEventListener('click', () => {
  const text = $('textInput').value.trim();
  if (!text) { setStatus('내용을 입력해 주세요', 'warn', 4000); return; }
  closeText();
  send('voice', text);
});
$('gear').addEventListener('click', openPin);
$('pinCancel').addEventListener('click', closePin);
$('pinSave').addEventListener('click', async () => {
  const value = $('pinInput').value.trim();
  closePin();
  if (!value) { setStatus('PIN을 입력해 주세요', 'warn', 4000); return; }
  pin = value;
  const saved = await pinStore.save(value);
  setStatus(saved ? 'PIN 저장됨 ✓' : 'PIN을 기기에 저장하지 못했어요 (이번 실행만 사용)', saved ? 'ok' : 'warn', 5000);
  checkHealth();
});
$('pinClear').addEventListener('click', async () => {
  closePin();
  pin = '';
  await pinStore.clear();
  setStatus('PIN 삭제됨', 'idle', 4000);
  checkHealth();
});
$('ping').addEventListener('click', () => send('ping', 'ping'));

/* ---------- voice ---------- */
const hasNativeVoice = () => typeof window.CreationVoiceHandler !== 'undefined' && window.CreationVoiceHandler && typeof window.CreationVoiceHandler.postMessage === 'function';
let voiceState = 'idle'; // idle | listening | finalizing
let voiceMaxTimer = null;
let voiceFinalTimer = null;
const voiceCard = cards[0];

function resetVoice() {
  clearTimeout(voiceMaxTimer);
  clearTimeout(voiceFinalTimer);
  voiceState = 'idle';
  voiceCard.classList.remove('recording');
}

function startVoice() {
  if (busy || modalOpen() || voiceState !== 'idle') return;
  if (!hasNativeVoice()) { openText(); return; }
  voiceState = 'listening';
  voiceCard.classList.add('recording');
  setStatus('듣는 중… 버튼을 놓거나 다시 눌러 전송', 'listening');
  try { window.CreationVoiceHandler.postMessage('start'); } catch { resetVoice(); openText(); return; }
  voiceMaxTimer = setTimeout(stopVoice, VOICE_MAX_MS);
}

function stopVoice() {
  if (voiceState !== 'listening') return;
  clearTimeout(voiceMaxTimer);
  voiceState = 'finalizing';
  voiceCard.classList.remove('recording');
  setStatus('음성 인식 중…', 'sending');
  try { window.CreationVoiceHandler.postMessage('stop'); } catch { /* handled by timeout */ }
  voiceFinalTimer = setTimeout(() => {
    resetVoice();
    setStatus('음성을 받지 못했어요 · 글로 입력해 주세요', 'warn', 6000);
    openText();
  }, VOICE_FINAL_MS);
}

function onSttEnded(data) {
  if (voiceState === 'idle') return; // late result after cancel/timeout
  const transcript = String(data.transcript || '').trim();
  resetVoice();
  if (!transcript) { setStatus('인식된 말이 없어요 · 글로 입력해 주세요', 'warn', 6000); openText(); return; }
  send('voice', transcript);
}

// window.onPluginMessage is a single global slot: keep any previous handler.
const previousPluginHandler = window.onPluginMessage;
window.onPluginMessage = function (data) {
  try {
    if (data && data.type === 'sttEnded') onSttEnded(data);
  } finally {
    if (typeof previousPluginHandler === 'function') previousPluginHandler.call(window, data);
  }
};

/* ---------- actions ---------- */
function activate(action) {
  if (busy || modalOpen()) return;
  if (action === 'voice') {
    if (voiceState === 'listening') stopVoice(); else startVoice();
    return;
  }
  const def = ACTIONS[action];
  send(action, def.text);
}

/* ---------- r1 hardware events ---------- */
let longPressed = false;
let longPressReset = null;
window.addEventListener('scrollUp', () => { if (!modalOpen() && voiceState === 'idle') select(selected - 1); });
window.addEventListener('scrollDown', () => { if (!modalOpen() && voiceState === 'idle') select(selected + 1); });
window.addEventListener('sideClick', () => {
  if (longPressed || modalOpen()) return;
  if (voiceState === 'listening') { stopVoice(); return; }
  if (voiceState !== 'idle') return;
  activate(ORDER[selected]);
});
window.addEventListener('longPressStart', () => {
  clearTimeout(longPressReset);
  longPressed = true;
  select(0);
  startVoice();
});
window.addEventListener('longPressEnd', () => {
  stopVoice();
  clearTimeout(longPressReset);
  longPressReset = setTimeout(() => { longPressed = false; }, 600);
});

/* ---------- desktop preview fallbacks ---------- */
document.addEventListener('keydown', event => {
  const tag = (event.target && event.target.tagName) || '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';
  if (event.key === 'Escape') {
    if (!textModal.hidden) closeText();
    else if (!pinModal.hidden) closePin();
    else window.dispatchEvent(new Event('sideClick'));
    return;
  }
  if (typing) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      if (!textModal.hidden) $('textSend').click(); else if (!pinModal.hidden) $('pinSave').click();
    }
    return;
  }
  if (event.key === 'ArrowUp') window.dispatchEvent(new Event('scrollUp'));
  else if (event.key === 'ArrowDown') window.dispatchEvent(new Event('scrollDown'));
  else if ((event.key === 'v' || event.key === 'V') && !event.repeat) window.dispatchEvent(new Event('longPressStart'));
});
document.addEventListener('keyup', event => {
  if (event.key === 'v' || event.key === 'V') window.dispatchEvent(new Event('longPressEnd'));
});

/* ---------- boot ---------- */
render();
pinStore.load().then(value => { pin = value; }).catch(() => {}).finally(checkHealth);
