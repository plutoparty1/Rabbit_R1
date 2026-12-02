import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boundLyricText, clampRetrySeconds, clampTimerDelay, isBenignRejection, MAX_LYRIC_CHARS, MAX_LYRIC_LINES,
  resolveViewportHeight, shouldCancelInputEvent, shouldPreloadVoiceResources,
} from '../dist/r1-runtime.mjs';

test('touch and pointer events are never cancelled', () => {
  for (const type of ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointermove', 'pointerup']) {
    assert.equal(shouldCancelInputEvent({ type, cancelable: true }), false);
  }
  assert.equal(shouldCancelInputEvent({ type: 'wheel', cancelable: true, pointerType: 'touch' }), false);
  assert.equal(shouldCancelInputEvent({ type: 'wheel', cancelable: true, sourceCapabilities: { firesTouchEvents: true } }), false);
  assert.equal(shouldCancelInputEvent({ type: 'wheel', cancelable: false }), false);
  assert.equal(shouldCancelInputEvent({ type: 'wheel', cancelable: true }), true);
  assert.equal(shouldCancelInputEvent({ type: 'keydown', cancelable: true }), true);
  assert.equal(shouldCancelInputEvent(null), false);
});

test('timer delays cannot overflow into an immediate loop', () => {
  assert.equal(clampTimerDelay(3000), 3000);
  assert.equal(clampTimerDelay(999999999000), 120000);
  assert.equal(clampTimerDelay(Number.POSITIVE_INFINITY), 10000);
  assert.equal(clampTimerDelay(-5), 10000);
  assert.equal(clampRetrySeconds('30'), 30);
  assert.equal(clampRetrySeconds('10'), 10);
  assert.equal(clampRetrySeconds('999999999'), 120);
  assert.equal(clampRetrySeconds('Wed, 21 Oct 2015 07:28:00 GMT'), 30);
  assert.equal(clampRetrySeconds(0), 30);
  assert.equal(clampRetrySeconds('0.4'), 1);
});

test('Rabbit R1 does not preload voice while ordinary playback is running', () => {
  assert.equal(shouldPreloadVoiceResources({ rabbitCreation: true, innerWidth: 240, deviceMemory: 4 }), false);
  assert.equal(shouldPreloadVoiceResources({ rabbitCreation: true }), false);
  assert.equal(shouldPreloadVoiceResources({ userAgent: 'Mozilla/5.0 (Linux; Android 13; Rabbit R1) AppleWebKit/537.36', innerWidth: 240 }), false);
  assert.equal(shouldPreloadVoiceResources({ innerWidth: 240, deviceMemory: 8 }), true);
  assert.equal(shouldPreloadVoiceResources({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', innerWidth: 240 }), true);
  assert.equal(shouldPreloadVoiceResources({}), true);
});

test('viewport updates ignore 0 height and one pixel feedback', () => {
  assert.equal(resolveViewportHeight({ hidden: true, innerHeight: 0, visibleHeight: 0, cssHeight: 282, latched: 282 }), 282);
  assert.equal(resolveViewportHeight({ innerHeight: 0, visibleHeight: 0, cssHeight: 282, latched: 282 }), 282);
  assert.equal(resolveViewportHeight({ innerHeight: 281, visibleHeight: 281, cssHeight: 282, latched: 282 }), 282);
  assert.equal(resolveViewportHeight({ innerHeight: 282, visibleHeight: 282, cssHeight: 1, latched: 282 }), 282);
  assert.equal(resolveViewportHeight({ innerHeight: 240, visibleHeight: 240, cssHeight: 282, latched: 282 }), 240);
  assert.equal(resolveViewportHeight({ innerHeight: 282, visibleHeight: 280, cssHeight: null, latched: null }), 280);
});

test('lyric text is bounded before it becomes DOM nodes', () => {
  const lines = Array.from({ length: 1000 }, (_, index) => `line ${index}`);
  const bounded = boundLyricText(lines.join('\n'));
  assert.equal(bounded.split('\n').length, MAX_LYRIC_LINES);
  assert.equal(boundLyricText('x'.repeat(MAX_LYRIC_CHARS + 50)).length, MAX_LYRIC_CHARS);
  assert.equal(boundLyricText('짧은 가사'), '짧은 가사');
  assert.equal(boundLyricText(''), '');
});

test('abort and timeout rejections are safe for the creation host', () => {
  assert.equal(isBenignRejection(new DOMException('Cancelled', 'AbortError')), true);
  assert.equal(isBenignRejection(new DOMException('Timed out', 'TimeoutError')), true);
  assert.equal(isBenignRejection(new Error('Spotify 요청에 실패했습니다.')), false);
  assert.equal(isBenignRejection(null), false);
});
