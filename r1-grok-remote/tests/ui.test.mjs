import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GROK_MARK_PATH, SPEAKERS, SPEAKER_KEYS, resolveSpeaker, avatarSvg, grokMarkSvg } from '../dist/speakers.mjs';

const read = name => readFile(new URL('../dist/' + name, import.meta.url), 'utf8');

test('voice screen drops briefing and listing buttons', async () => {
  const html = await read('index.html');
  const css = await read('style.css');
  const app = await read('app.mjs');
  assert.match(html, /그록 호출/);
  assert.match(html, /팀장 강록이 답변 중\.\.\./);
  assert.match(app, /팀장 강록이 답변 중\.\.\./);
  assert.equal(html.includes('팀강록'), false);
  assert.equal(app.includes('팀강록'), false);
  assert.match(html, /다시 듣기/);
  assert.match(html, /정지/);
  assert.match(html, /id="replyText"/);
  assert.match(html, /id="avatar"/);
  assert.match(html, /<audio id="player"/);
  assert.equal(html.includes('브리핑'), false);
  assert.equal(html.includes('매물'), false);
  assert.equal(html.includes('data-action="briefing"'), false);
  assert.equal(html.includes('data-action="check"'), false);
  assert.match(css, /width:\s*240px/);
  assert.match(css, /height:\s*282px/);
  assert.match(css, /#replyText/);
  assert.match(css, /@keyframes pulse/);
  assert.match(css, /@keyframes bar/);
  assert.match(app, /sideClick/);
  assert.match(app, /longPressStart/);
  assert.match(app, /longPressEnd/);
  assert.match(app, /scrollUp/);
  assert.match(app, /scrollDown/);
  assert.match(app, /POLL_INTERVAL_MS = 1200/);
  assert.match(app, /\/api\/reply\?id=/);
  assert.match(app, /action: 'voice'/);
  assert.match(app, /audioBase64/);
  assert.match(app, /avatarSvg\(key\)/);
  assert.match(app, /speakerBadge/);
  assert.match(app, /speechSynthesis/);
  assert.match(app, /speakOnDevice\(text\)/);
  assert.match(app, /deviceSpeakPayload/);
  assert.match(app, /normalizeHeard\(data\.transcript\)/);
  const speakBody = app.slice(app.indexOf('async function speakReply'));
  const audioAt = speakBody.indexOf('ttsUrl(reply.id)');
  const deviceAt = speakBody.indexOf('speakOnDevice(text)');
  const synthAt = speakBody.indexOf('speakSynthesis(text, token)');
  assert.ok(audioAt > 0 && deviceAt > audioAt && synthAt > deviceAt);
  assert.match(speakBody, /result === 'blocked'/);
  assert.match(app, /currentTime = 0/);
  assert.match(app, /SILENT_WAV/);
  assert.equal(app.includes("speechSynthesis.speak === 'function' && typeof window.SpeechSynthesisUtterance"), false);
  assert.match(app, /ko-KR/);
  assert.ok(html.includes(GROK_MARK_PATH));
  assert.equal(html.split(GROK_MARK_PATH).length - 1, 2);
  assert.equal(html.includes('<ellipse'), false);
  assert.equal(html.includes('#9a2c00'), false);
  assert.match(html, /id="speakerName"/);
  assert.match(html, /id="speakerBadge"/);
  assert.match(css, /\.avatar/);
  const speakers = await read('speakers.mjs');
  assert.ok(speakers.includes(GROK_MARK_PATH));
  assert.equal(speakers.includes('<ellipse'), false);
  assert.equal(speakers.includes('팀강록'), false);
  assert.match(app, /PluginMessageHandler/);
  const speak = await read('speak.mjs');
  assert.match(speak, /wantsR1Response: true/);
  assert.match(speak, /useLLM: true/);
  assert.match(speak, /wantsJournalEntry: false/);
  assert.match(speak, /그대로 읽어/);
  assert.match(app, /unlockAudio/);
  assert.equal(app.includes("action: 'briefing'"), false);
  assert.equal(app.includes("action: 'check'"), false);
});

test('speaker names stay and every avatar is the Grok mark', () => {
  const expected = [
    ['leader', '팀장 강록', '#3ec7e8', '리더'],
    ['dev', '개발자 강록', '#3ddc97', '코드'],
    ['secretary', '비서 강록', '#7d8cff', '일정'],
    ['video', '영상전문가 강록', '#b07bff', '영상'],
    ['musician', '뮤지션 강록', '#e2b657', '음악'],
    ['jupjup', '줍줍 강록', '#d6de4a', '찾기'],
    ['shopping', '쇼핑 강록', '#ff8a3d', '쇼핑'],
    ['team', '팀장 강록', '#FE5000', '팀'],
  ];
  assert.deepEqual(SPEAKER_KEYS, expected.map(([key]) => key));
  const mark = grokMarkSvg();
  assert.match(mark, /<svg/);
  assert.match(mark, /<\/svg>/);
  assert.ok(mark.includes(GROK_MARK_PATH));
  assert.equal(mark.includes('<ellipse'), false);
  assert.equal(mark.includes('<circle'), false);
  assert.match(mark, /fill="#f5f5f6"/);
  assert.match(mark, /fill="#101012"/);
  for (const [key, name, color, badge] of expected) {
    assert.equal(SPEAKERS[key].name, name);
    assert.equal(SPEAKERS[key].color, color);
    assert.equal(SPEAKERS[key].badge, badge);
    assert.equal(resolveSpeaker(key), key);
    if (key !== 'team') {
      assert.equal(resolveSpeaker(name), key);
      assert.equal(resolveSpeaker(name.replace(/\s+/g, '')), key);
    }
    assert.equal(avatarSvg(key), mark);
  }
  assert.equal(resolveSpeaker('팀장 강록'), 'leader');
  assert.equal(resolveSpeaker('team', '개발자 강록'), 'dev');
  assert.equal(resolveSpeaker('팀강록', '뮤지션 강록'), 'musician');
  assert.equal(resolveSpeaker('오늘 영상전문가 강록입니다'), 'video');
  assert.equal(resolveSpeaker('unknown bot'), 'team');
  assert.equal(resolveSpeaker(), 'team');
  assert.equal(avatarSvg('missing'), SPEAKERS.team.svg);
});
