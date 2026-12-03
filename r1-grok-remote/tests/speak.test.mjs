import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_READ_INSTRUCTION,
  DEVICE_SPEAK_LIMIT,
  REPLAY_LABEL,
  TAP_LABEL,
  deviceSpeakPayload,
  normalizeHeard,
  replyAudioPlan,
  ttsUrl,
} from '../dist/speak.mjs';

test('device speaker payload asks the r1 to read the reply verbatim', () => {
  const payload = deviceSpeakPayload('오늘 일정은 오후에 미팅이 있어요.');
  assert.equal(payload.useLLM, true);
  assert.equal(payload.wantsR1Response, true);
  assert.equal(payload.wantsJournalEntry, false);
  assert.ok(payload.message.startsWith(DEVICE_READ_INSTRUCTION + '\n'));
  assert.ok(payload.message.endsWith('오늘 일정은 오후에 미팅이 있어요.'));
  assert.equal(deviceSpeakPayload('   '), null);
  assert.equal(deviceSpeakPayload(''), null);
  const long = deviceSpeakPayload('가'.repeat(DEVICE_SPEAK_LIMIT + 40));
  assert.equal(long.message.endsWith('가'.repeat(DEVICE_SPEAK_LIMIT)), true);
  assert.equal(long.message.includes('가'.repeat(DEVICE_SPEAK_LIMIT + 1)), false);
  const dirty = deviceSpeakPayload('안녕\u0000하세요');
  assert.equal(dirty.message.endsWith('안녕하세요'), true);
});

test('reply audio prefers stored bytes, then the tts url', () => {
  assert.equal(TAP_LABEL, '탭해서 듣기');
  assert.equal(REPLAY_LABEL, '다시 듣기');
  assert.equal(ttsUrl('reply-id-01'), '/api/tts?id=reply-id-01');
  assert.deepEqual(replyAudioPlan({ id: 'reply-id-01', text: '안녕' }), { kind: 'url', url: '/api/tts?id=reply-id-01' });
  assert.deepEqual(replyAudioPlan({ id: 'reply-id-01', audioBase64: 'aGk=', audioMime: 'audio/mpeg' }), { kind: 'bytes', mime: 'audio/mpeg' });
  assert.equal(replyAudioPlan({ text: '안녕' }), null);
  assert.equal(ttsUrl('a b'), '/api/tts?id=a%20b');
});

test('wake-word mishears at the start become 강록아', () => {
  assert.equal(normalizeHeard('광모가 뭐해?'), '강록아 뭐해?');
  assert.equal(normalizeHeard('강모가'), '강록아');
  assert.equal(normalizeHeard('  강로가 오늘 일정  '), '강록아 오늘 일정');
  assert.equal(normalizeHeard('강록아 뭐해?'), '강록아 뭐해?');
  assert.equal(normalizeHeard('오늘 광모가 뭐해'), '오늘 광모가 뭐해');
  assert.equal(normalizeHeard(''), '');
});
