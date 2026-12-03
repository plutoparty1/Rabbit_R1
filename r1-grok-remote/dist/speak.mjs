// Rabbit R1 speaks through PluginMessageHandler, not the WebView speech engine.
// wantsR1Response only talks when useLLM is true, and the device reads the
// LLM reply. The instruction asks that reply to be the text itself.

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
