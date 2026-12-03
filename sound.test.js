import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUNDS, DEFAULT_SOUND, peak } from './sound.js';

test('every sound recipe stays below clipping, and quietens with the breath', () => {
  assert.ok(SOUNDS[DEFAULT_SOUND]);
  for (const [name, r] of Object.entries(SOUNDS)) {
    assert.ok(peak(r) > 0 && peak(r) < 1, `${name} peaks at ${peak(r)}`);
    assert.ok(r.gain[0] < r.gain[1], `${name} should be louder with full lungs`);
    assert.ok(r.partials?.length || r.noise, `${name} has nothing to play`);
  }
});
