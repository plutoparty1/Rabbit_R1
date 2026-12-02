// Helpers that keep the Rabbit R1 WebView alive. The creation host closes the
// page on a small set of WebView faults, so these stay free of device I/O.

const MAX_TIMER_DELAY = 2147483647;

// R1's WebView closes a few seconds after touchstart/touchmove preventDefault.
// Pointer events on that WebView are backed by the same touch stream.
export function shouldCancelInputEvent(event) {
  if (!event || event.cancelable === false) return false;
  const type = String(event.type || '');
  if (type.startsWith('touch') || type.startsWith('pointer')) return false;
  if (event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents) return false;
  return type === 'wheel' || type === 'keydown' || type === 'keyup';
}

// setTimeout stores its delay in a signed 32-bit integer. A larger Retry-After
// overflows and the callback runs immediately, so polling becomes a tight loop.
export function clampTimerDelay(ms, fallback = 10000, max = 120000) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return Math.min(max, value, MAX_TIMER_DELAY);
}

export function clampRetrySeconds(value, fallback = 30, max = 120) {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(1, parsed));
}

// Whisper plus a paused MediaRecorder is enough to get the R1 WebView killed
// while the user is only controlling playback. Desktop browsers keep the eager
// path. A Rabbit creation, or the stock Android 240px WebView, does not.
export function shouldPreloadVoiceResources({ deviceMemory, innerWidth, rabbitCreation, userAgent } = {}) {
  if (rabbitCreation === true) return false;
  const android = /Android/i.test(userAgent || '');
  const narrow = Number.isFinite(innerWidth) && innerWidth > 0 && innerWidth <= 320;
  const memory = typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) ? deviceMemory : null;
  if (android && narrow && (memory === null || memory <= 4)) return false;
  return true;
}

// Ignore a transient 0 height, and don't chase a 1px layout echo. An external
// reset (the saved height was replaced) still applies the measured height.
export function resolveViewportHeight({ hidden, innerHeight, visibleHeight, cssHeight, latched } = {}) {
  const css = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : null;
  const keep = Number.isFinite(latched) && latched > 0 ? latched : css;
  if (hidden) return keep;
  if (!Number.isFinite(innerHeight) || innerHeight <= 0 || !Number.isFinite(visibleHeight) || visibleHeight <= 0) return keep;
  const height = Math.max(1, Math.floor(Math.min(innerHeight, visibleHeight)));
  if (keep && css && Math.abs(height - keep) < 2 && Math.abs(css - keep) < 2) return keep;
  return height;
}

export const MAX_LYRIC_LINES = 400;
export const MAX_LYRIC_CHARS = 20000;

// A multi-megabyte lyric payload otherwise becomes thousands of DOM nodes.
export function boundLyricText(value) {
  if (typeof value !== 'string' || !value) return value;
  const lines = value.split(/\r?\n/);
  let text = (lines.length > MAX_LYRIC_LINES ? lines.slice(0, MAX_LYRIC_LINES) : lines).join('\n');
  if (text.length > MAX_LYRIC_CHARS) text = text.slice(0, MAX_LYRIC_CHARS);
  return text;
}

export function isBenignRejection(reason) {
  const name = reason?.name;
  return name === 'AbortError' || name === 'TimeoutError';
}
