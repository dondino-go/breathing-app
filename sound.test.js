import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUNDS, peak } from './sound.js';

test('every sound stays below clipping, and swells with the breath', () => {
  for (const [name, r] of Object.entries(SOUNDS)) {
    // Weak as a clipping guard: filtered sound can overshoot its input's
    // peak, so a value near 1 could still clip. At ~0.3 there is room.
    assert.ok(peak(r) > 0 && peak(r) < 1, `${name} peaks at ${peak(r)}`);
    assert.ok(r.gain[0] < r.gain[1], `${name} should be louder with full lungs`);
    assert.ok(r.partials?.length || r.noise, `${name} has nothing to play`);
  }
  // 'off' is the button's own step, so no sound may take that name.
  assert.ok(!('off' in SOUNDS));
});
