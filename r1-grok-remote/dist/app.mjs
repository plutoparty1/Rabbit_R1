// Team Kangrok voice call for rabbit r1 (240×282).
// R1 WebView rules followed here:
//  - no touchstart + preventDefault (crashes the WebView after ~3s); only click/pointer/key events
//  - no AbortSignal.timeout(); manual AbortController + setTimeout
//  - window.creationStorage is injected late: retry 5 x 100ms, IndexedDB backup
//
// Speaking: play a real MP3 in the one <audio> element. Unlock that element
// during the call tap, then point it at audioBase64 or /api/tts when the
// reply arrives. If autoplay blocks play(), the replay button becomes
// "탭해서 듣기". Device speech and speechSynthesis run only when the file
// itself cannot be decoded.
import { SPEAKERS, resolveSpeaker, avatarSvg } from './speakers.mjs';
import { SILENT_WAV, TAP_LABEL, deviceSpeakPayload, normalizeHeard, ttsUrl } from './speak.mjs';

const $ = id => document.getElementById(id);
const statusEl = $('status');
const connEl = $('conn');
const player = $('player');

const REQUEST_TIMEOUT_MS = 15000;
const VOICE_MAX_MS = 30000;
const VOICE_FINAL_MS = 8000;
const POLL_INTERVAL_MS = 1200;
const POLL_TIMEOUT_MS = 90000;

let busy = false;
let pin = '';
let statusTimer = null;
let lastText = '';
let currentReply = null;
let pollGen = 0;
let speakGen = 0;
let audioCtx = null;
let audioNode = null;
let audioUrl = '';
let playSettle = null;

/* ---------- status bar ---------- */
function setStatus(text, state = 'idle', autoResetMs = 0) {
  clearTimeout(statusTimer);
  statusEl.textContent = text;
  statusEl.dataset.state = state;
  if (autoResetMs) statusTimer = setTimeout(() => setStatus(readyText(), 'idle'), autoResetMs);
}
let readyMessage = '길게 눌러 팀장 강록 호출';
const readyText = () => readyMessage;
function setConn(kind) { connEl.className = `dot ${kind || ''}`; }

function showView(name) {
  $('idleView').hidden = name !== 'idle';
  $('waitView').hidden = name !== 'wait';
  $('replyView').hidden = name !== 'reply';
}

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
  webhook_not_configured: '서버에 웹훅 시크릿이 없어요',
  webhook_url_missing: '서버에 웹훅 주소가 없어요',
  upstream_timeout: '그록 봇 응답 시간 초과 · 다시 시도',
  upstream_rejected: '그록 웹훅 인증 실패 · 시크릿 확인',
  upstream_unreachable: '그록 서버에 연결하지 못했어요',
  invalid_action: '알 수 없는 동작이에요',
  body_too_large: '내용이 너무 길어요',
  empty_text: '말할 내용이 없어요',
};

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/* ---------- audio unlock + playback ---------- */
function setReplayLabel(text) {
  const button = $('replay');
  if (button) button.textContent = text;
}

function unlockAudio() {
  // Called synchronously from the call tap / PTT gesture. play() has to start
  // on this same <audio> before the reply poll later calls play() again.
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      if (!audioCtx) audioCtx = new Ctx();
      const resume = audioCtx.resume?.();
      if (resume && typeof resume.catch === 'function') resume.catch(() => {});
      const buffer = audioCtx.createBuffer(1, 1, 22050);
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(audioCtx.destination);
      src.start(0);
    }
  } catch { /* WebAudio is optional */ }
  try {
    player.playsInline = true;
    player.setAttribute('playsinline', '');
    if (!player.dataset.unlocked) {
      player.muted = true;
      player.src = SILENT_WAV;
      const played = player.play();
      const finish = () => {
        try { player.pause(); } catch { /* ignore */ }
        player.muted = false;
        player.volume = 1;
        player.dataset.unlocked = '1';
      };
      if (played && typeof played.then === 'function') played.then(finish, finish);
      else finish();
    }
  } catch { /* the replay tap is the gesture fallback */ }
  try {
    const synth = window.speechSynthesis;
    if (synth && typeof window.SpeechSynthesisUtterance === 'function' && !player.dataset.speechUnlocked) {
      const primer = new SpeechSynthesisUtterance(' ');
      primer.lang = 'ko-KR';
      primer.volume = 0;
      synth.speak(primer);
      player.dataset.speechUnlocked = '1';
    }
  } catch { /* synthesis may be missing on device */ }
}

function setSpeaking(on) {
  $('avatar').classList.toggle('is-speaking', on);
  $('replyView').classList.toggle('reply-speaking', on);
  $('replyView').style.setProperty('--speak', $('avatar').style.getPropertyValue('--speak') || '#FE5000');
}

function stopAudioGraph() {
  const finish = playSettle;
  playSettle = null;
  try {
    player.onended = null;
    player.onerror = null;
    player.pause();
    player.currentTime = 0;
  } catch { /* ignore */ }
  if (finish) finish('cancelled');
  try { if (audioNode) { audioNode.onended = null; audioNode.stop(); } } catch { /* already stopped */ }
  audioNode = null;
  if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ''; }
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
}

function stopSpeaking() {
  speakGen += 1;
  stopAudioGraph();
  setSpeaking(false);
  setReplayLabel('다시 듣기');
}

function bytesFromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function beginPlayback(token) {
  return new Promise(resolve => {
    playSettle = result => {
      playSettle = null;
      player.onended = null;
      player.onerror = null;
      resolve(token !== speakGen ? 'cancelled' : result);
    };
    player.onended = () => { if (playSettle) playSettle('ended'); };
    player.onerror = () => { if (playSettle) playSettle('decode'); };
    let played;
    try { played = player.play(); }
    catch (error) {
      if (playSettle) playSettle(error && error.name === 'NotAllowedError' ? 'blocked' : 'decode');
      return;
    }
    if (played && typeof played.catch === 'function') {
      played.catch(error => {
        if (playSettle) playSettle(error && error.name === 'NotAllowedError' ? 'blocked' : 'decode');
      });
    }
  });
}

function playElement(bytes, mime, token) {
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(new Blob([bytes], { type: mime || 'audio/mpeg' }));
  player.muted = false;
  player.volume = 1;
  player.src = audioUrl;
  return beginPlayback(token);
}

function playRemote(url, token) {
  if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ''; }
  player.muted = false;
  player.volume = 1;
  player.src = url;
  return beginPlayback(token);
}

async function playWebAudio(bytes, token) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended' && audioCtx.resume) await audioCtx.resume();
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const buffer = await audioCtx.decodeAudioData(copy);
  if (token !== speakGen) return false;
  const src = audioCtx.createBufferSource();
  audioNode = src;
  src.buffer = buffer;
  src.connect(audioCtx.destination);
  await new Promise(resolve => {
    src.onended = resolve;
    src.start(0);
  });
  return token === speakGen;
}

function speakOnDevice(text) {
  const handler = window.PluginMessageHandler;
  const payload = deviceSpeakPayload(text);
  if (!handler || !payload) return false;
  try {
    if (typeof handler.speak === 'function') {
      handler.speak(String(text || '').trim());
      return true;
    }
  } catch { /* the documented envelope below still reaches the speaker */ }
  if (typeof handler.postMessage !== 'function') return false;
  try {
    handler.postMessage(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function koreanVoice(synth) {
  let voices = [];
  try { voices = synth.getVoices?.() || []; } catch { voices = []; }
  return voices.find(voice => /^ko([-_]|$)/i.test(voice.lang || '')) || null;
}

function speakSynthesis(text, token) {
  return new Promise(resolve => {
    const synth = window.speechSynthesis;
    if (!synth || typeof synth.speak !== 'function' || typeof window.SpeechSynthesisUtterance !== 'function') {
      resolve(false);
      return;
    }
    let settled = false;
    let started = false;
    let cap = 0;
    let startWatch = 0;
    const done = ok => {
      if (settled) return;
      settled = true;
      clearTimeout(cap);
      clearTimeout(startWatch);
      resolve(Boolean(ok) && token === speakGen);
    };
    try {
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ko-KR';
      const voice = koreanVoice(synth);
      if (voice) utter.voice = voice;
      utter.onstart = () => { started = true; clearTimeout(startWatch); };
      utter.onend = () => done(true);
      utter.onerror = () => done(false);
      synth.speak(utter);
      if (typeof synth.resume === 'function') synth.resume();
      // The WebView exposes speechSynthesis even when it never starts audio.
      startWatch = setTimeout(() => { if (!started) done(false); }, 900);
      cap = setTimeout(() => done(false), estimateSpeechMs(text) + 1500);
    } catch {
      done(false);
    }
  });
}

function estimateSpeechMs(text) {
  return Math.min(20000, Math.max(1200, String(text || '').length * 90));
}

async function speakReply(reply) {
  const token = ++speakGen;
  stopAudioGraph();
  speakGen = token;
  setSpeaking(true);
  setReplayLabel('다시 듣기');
  const text = String(reply?.text || '').trim();
  try {
    let result = 'decode';
    if (reply?.audioBase64) {
      let bytes = null;
      try { bytes = bytesFromBase64(reply.audioBase64); } catch { bytes = null; }
      if (bytes) result = await playElement(bytes, reply.audioMime, token);
    } else if (reply?.id) {
      result = await playRemote(ttsUrl(reply.id), token);
    }
    if (token !== speakGen || result === 'cancelled') return;
    if (result === 'ended') return;
    if (result === 'blocked') {
      setReplayLabel(TAP_LABEL);
      setStatus('탭해서 듣기', 'warn', 8000);
      return;
    }
    if (reply?.audioBase64) {
      try {
        const bytes = bytesFromBase64(reply.audioBase64);
        const played = await playWebAudio(bytes, token);
        if (token !== speakGen) return;
        if (played) return;
      } catch { /* device voice below */ }
    }
    if (!text || token !== speakGen) return;
    let onDevice = false;
    try { onDevice = speakOnDevice(text); } catch { onDevice = false; }
    if (onDevice) {
      await sleep(estimateSpeechMs(text));
      return;
    }
    const spoken = await speakSynthesis(text, token);
    if (token !== speakGen) return;
    if (spoken) return;
    setStatus('소리로 재생하지 못했어요 · 다시 듣기', 'warn', 8000);
  } finally {
    if (token === speakGen) setSpeaking(false);
  }
}

/* ---------- reply screen ---------- */
function showReply(reply) {
  currentReply = reply;
  const key = resolveSpeaker(reply.speaker, reply.speakerName);
  const spec = SPEAKERS[key];
  const avatar = $('avatar');
  avatar.dataset.speaker = key;
  avatar.style.setProperty('--speak', spec.color);
  avatar.innerHTML = avatarSvg(key);
  $('speakerName').textContent = spec.name;
  const badge = $('speakerBadge');
  badge.textContent = spec.badge;
  badge.style.background = spec.color;
  $('replyView').style.setProperty('--speak', spec.color);
  $('replyText').textContent = reply.text || '';
  $('replyText').scrollTop = 0;
  showView('reply');
  setStatus('휠로 본문 이동 · 길게 눌러 다시 말하기', 'ok');
}

function showWait(message, timedOut = false) {
  showView('wait');
  $('waitText').textContent = message;
  $('waitRetry').hidden = !timedOut;
  $('waitCancel').textContent = timedOut ? '닫기' : '취소';
}

function stopPoll() { pollGen += 1; }

async function pollReply(requestId) {
  const gen = ++pollGen;
  const started = Date.now();
  let failures = 0;
  showWait('팀장 강록이 답변 중...');
  setStatus('팀장 강록이 답변 중...', 'sending');
  while (gen === pollGen) {
    if (Date.now() - started > POLL_TIMEOUT_MS) {
      if (gen !== pollGen) return;
      showWait('답변 대기 시간이 지났어요', true);
      setStatus('답변이 늦어져요 · 다시 요청하거나 닫으세요', 'warn');
      return;
    }
    try {
      const { data } = await api('/api/reply?id=' + encodeURIComponent(requestId));
      if (gen !== pollGen) return;
      failures = 0;
      if (data && data.ok && data.status === 'ready' && data.reply) {
        showReply(data.reply);
        void speakReply(data.reply);
        return;
      }
    } catch {
      if (gen !== pollGen) return;
      failures += 1;
      if (failures >= 3) setStatus('연결이 불안정해요 · 다시 확인 중', 'warn');
    }
    await sleep(POLL_INTERVAL_MS);
    if (gen !== pollGen) return;
  }
}

async function sendVoice(text) {
  const spoken = String(text || '').trim();
  if (!spoken || busy) return;
  lastText = spoken;
  busy = true;
  stopPoll();
  stopSpeaking();
  showWait('팀장 강록이 답변 중...');
  setStatus('전송 중…', 'sending');
  try {
    const requestId = (globalThis.crypto && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : '';
    const { data } = await api('/api/trigger', { method: 'POST', body: { action: 'voice', text: spoken, requestId } });
    if (!data.ok) {
      const message = ERROR_TEXT[data.error] || `전송 실패: ${data.error || '알 수 없음'}`;
      setConn('err');
      showView('idle');
      setStatus(message, 'err', 10000);
      if (data.error === 'pin_required' || data.error === 'pin_invalid') openPin();
      return;
    }
    setConn('ok');
    const id = data.requestId || requestId;
    if (!id) {
      showView('idle');
      setStatus('요청 번호를 받지 못했어요', 'err', 8000);
      return;
    }
    pollReply(id);
  } catch (error) {
    setConn('err');
    showView('idle');
    setStatus(error && error.name === 'AbortError' ? '응답 시간 초과 · 네트워크 확인' : '네트워크 오류 · Wi-Fi 확인', 'err', 10000);
  } finally {
    busy = false;
  }
}

async function sendPing() {
  if (busy) return;
  busy = true;
  setStatus('전송 중…', 'sending');
  try {
    const { data } = await api('/api/trigger', { method: 'POST', body: { action: 'ping', text: 'ping' } });
    if (data.ok) { setConn('ok'); setStatus('연결 정상 ✓ (그록 봇은 호출 안 함)', 'ok', 6000); }
    else {
      setConn('err');
      setStatus(ERROR_TEXT[data.error] || `전송 실패: ${data.error || '알 수 없음'}`, 'err', 10000);
      if (data.error === 'pin_required' || data.error === 'pin_invalid') openPin();
    }
  } catch (error) {
    setConn('err');
    setStatus(error && error.name === 'AbortError' ? '응답 시간 초과 · 네트워크 확인' : '네트워크 오류 · Wi-Fi 확인', 'err', 10000);
  } finally {
    busy = false;
  }
}

async function checkHealth() {
  try {
    const { data } = await api('/api/health');
    if (!data.ok) throw new Error('health');
    if (!data.webhookConfigured) { setConn('warn'); readyMessage = '서버 시크릿 미설정'; setStatus(readyMessage, 'warn'); return; }
    if (data.pinRequired && !pin) { setConn('warn'); readyMessage = 'PIN 필요 · ⚙에서 입력'; setStatus(readyMessage, 'warn'); return; }
    setConn('ok');
    readyMessage = '길게 눌러 팀장 강록 호출';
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
  unlockAudio();
  const text = $('textInput').value.trim();
  if (!text) { setStatus('내용을 입력해 주세요', 'warn', 4000); return; }
  closeText();
  sendVoice(text);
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
$('ping').addEventListener('click', () => sendPing());

$('waitCancel').addEventListener('click', () => {
  stopPoll();
  stopSpeaking();
  showView('idle');
  setStatus(readyText(), 'idle');
});
$('waitRetry').addEventListener('click', () => {
  unlockAudio();
  if (lastText) sendVoice(lastText);
});
$('replay').addEventListener('click', () => {
  unlockAudio();
  if (currentReply) void speakReply(currentReply);
});
$('stopSpeak').addEventListener('click', () => {
  stopSpeaking();
  setStatus('재생을 멈췄어요', 'idle', 4000);
});

/* ---------- voice ---------- */
const hasNativeVoice = () => typeof window.CreationVoiceHandler !== 'undefined' && window.CreationVoiceHandler && typeof window.CreationVoiceHandler.postMessage === 'function';
let voiceState = 'idle'; // idle | listening | finalizing
let voiceMaxTimer = null;
let voiceFinalTimer = null;
const callButton = $('call');

function resetVoice() {
  clearTimeout(voiceMaxTimer);
  clearTimeout(voiceFinalTimer);
  voiceState = 'idle';
  callButton.classList.remove('recording');
  callButton.querySelector('b').textContent = '그록 호출';
}

function startVoice() {
  if (busy || modalOpen() || voiceState !== 'idle') return;
  if (!hasNativeVoice()) { showView('idle'); openText(); return; }
  voiceState = 'listening';
  callButton.classList.add('recording');
  callButton.querySelector('b').textContent = '듣는 중';
  showView('idle');
  setStatus('듣는 중… 버튼을 놓으면 전송', 'listening');
  try { window.CreationVoiceHandler.postMessage('start'); } catch { resetVoice(); openText(); return; }
  voiceMaxTimer = setTimeout(stopVoice, VOICE_MAX_MS);
}

function stopVoice() {
  if (voiceState !== 'listening') return;
  clearTimeout(voiceMaxTimer);
  voiceState = 'finalizing';
  callButton.classList.remove('recording');
  setStatus('음성 인식 중…', 'sending');
  try { window.CreationVoiceHandler.postMessage('stop'); } catch { /* handled by timeout */ }
  voiceFinalTimer = setTimeout(() => {
    resetVoice();
    setStatus('음성을 받지 못했어요 · 글로 입력해 주세요', 'warn', 6000);
    openText();
  }, VOICE_FINAL_MS);
}

function onSttEnded(data) {
  if (voiceState === 'idle') return;
  const transcript = normalizeHeard(data.transcript);
  resetVoice();
  if (!transcript) { setStatus('인식된 말이 없어요 · 글로 입력해 주세요', 'warn', 6000); openText(); return; }
  sendVoice(transcript);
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

function pressTalk() {
  unlockAudio();
  if (modalOpen() || busy) return;
  if (voiceState === 'listening') stopVoice();
  else if (voiceState === 'idle') {
    stopPoll();
    stopSpeaking();
    startVoice();
  }
}

callButton.addEventListener('click', pressTalk);

/* ---------- r1 hardware events ---------- */
let longPressed = false;
let longPressReset = null;
function scrollReply(direction) {
  const el = $('replyText');
  if (!el || $('replyView').hidden || modalOpen()) return;
  el.scrollTop += direction * 36;
}
window.addEventListener('scrollUp', () => scrollReply(-1));
window.addEventListener('scrollDown', () => scrollReply(1));
window.addEventListener('sideClick', () => {
  if (longPressed) return;
  pressTalk();
});
window.addEventListener('longPressStart', () => {
  clearTimeout(longPressReset);
  longPressed = true;
  unlockAudio();
  if (modalOpen()) return;
  if (voiceState === 'listening') return;
  stopPoll();
  stopSpeaking();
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
showView('idle');
pinStore.load().then(value => { pin = value; }).catch(() => {}).finally(checkHealth);
