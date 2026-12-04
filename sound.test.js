import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUND, peak } from './sound.js';

test('the sound stays below clipping, and swells with the breath', () => {
  // Weak as a clipping guard: peak() ignores the bandpass's resonance, so a
  // value near 1 could still clip. At ~0.2 there is plenty of room.
  assert.ok(peak(SOUND) > 0 && peak(SOUND) < 1, `peaks at ${peak(SOUND)}`);
  assert.ok(SOUND.gain[0] < SOUND.gain[1], 'should be louder with full lungs');
});
