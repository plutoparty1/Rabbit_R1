import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SPEAKERS, SPEAKER_KEYS, resolveSpeaker, avatarSvg } from '../dist/speakers.mjs';

const read = name => readFile(new URL('../dist/' + name, import.meta.url), 'utf8');

test('voice screen drops briefing and listing buttons', async () => {
  const html = await read('index.html');
  const css = await read('style.css');
  const app = await read('app.mjs');
  assert.match(html, /그록 호출/);
  assert.match(html, /팀강록이 답변 중\.\.\./);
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
  assert.match(app, /speechSynthesis/);
  assert.match(app, /ko-KR/);
  assert.match(app, /PluginMessageHandler/);
  assert.match(app, /wantsR1Response: true/);
  assert.match(app, /unlockAudio/);
  assert.equal(app.includes("action: 'briefing'"), false);
  assert.equal(app.includes("action: 'check'"), false);
});

test('speaker avatars match keys and Korean names', () => {
  const expected = [
    ['leader', '팀장 강록', '#3ec7e8'],
    ['dev', '개발자 강록', '#3ddc97'],
    ['secretary', '비서 강록', '#7d8cff'],
    ['video', '영상전문가 강록', '#b07bff'],
    ['musician', '뮤지션 강록', '#e2b657'],
    ['jupjup', '줍줍 강록', '#d6de4a'],
    ['shopping', '쇼핑 강록', '#ff8a3d'],
    ['team', '팀강록', '#FE5000'],
  ];
  assert.deepEqual(SPEAKER_KEYS, expected.map(([key]) => key));
  const svgs = new Set();
  for (const [key, name, color] of expected) {
    assert.equal(SPEAKERS[key].name, name);
    assert.equal(SPEAKERS[key].color, color);
    assert.equal(resolveSpeaker(key), key);
    assert.equal(resolveSpeaker(name), key);
    assert.equal(resolveSpeaker(name.replace(/\s+/g, '')), key);
    const svg = avatarSvg(key);
    assert.match(svg, /<svg/);
    assert.match(svg, /<\/svg>/);
    svgs.add(svg);
  }
  assert.equal(svgs.size, expected.length);
  assert.equal(resolveSpeaker('team', '개발자 강록'), 'dev');
  assert.equal(resolveSpeaker('팀강록', '뮤지션 강록'), 'musician');
  assert.equal(resolveSpeaker('오늘 영상전문가 강록입니다'), 'video');
  assert.equal(resolveSpeaker('unknown bot'), 'team');
  assert.equal(resolveSpeaker(), 'team');
  assert.equal(avatarSvg('missing'), SPEAKERS.team.svg);
});
