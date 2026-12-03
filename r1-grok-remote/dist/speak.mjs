// The r1 WebView plays real MP3 through one <audio> element. The device
// speaker bridge and speechSynthesis are only used when that file fails to load.
// wantsR1Response still needs useLLM, and the instruction asks for a verbatim read.

export const REPLAY_LABEL = '다시 듣기';
export const TAP_LABEL = '탭해서 듣기';
export const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

export function ttsUrl(id) {
  return '/api/tts?id=' + encodeURIComponent(id);
}

export function replyAudioPlan(reply) {
  if (reply && typeof reply.audioBase64 === 'string' && reply.audioBase64) {
    return { kind: 'bytes', mime: reply.audioMime || 'audio/mpeg' };
  }
  if (reply && typeof reply.id === 'string' && reply.id) return { kind: 'url', url: ttsUrl(reply.id) };
  return null;
}

export const DEVICE_READ_INSTRUCTION = '다음 문장을 다른 말 없이 한국어로 그대로 읽어 주세요.';
export const DEVICE_SPEAK_LIMIT = 800;

// The device speech recognizer often hears the wake word "강록아" as these.
const WAKE_MISHEAR = /^(?:광모가|강모가|강로가|강로카|강록가|강녹아)/;

export function normalizeHeard(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  return raw.replace(WAKE_MISHEAR, '강록아');
}

export function deviceSpeakPayload(text) {
  const spoken = String(text ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, DEVICE_SPEAK_LIMIT);
  if (!spoken) return null;
  return {
    message: `${DEVICE_READ_INSTRUCTION}\n${spoken}`,
    useLLM: true,
    wantsR1Response: true,
    wantsJournalEntry: false,
  };
}
