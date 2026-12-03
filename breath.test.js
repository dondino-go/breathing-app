import test from 'node:test';
import assert from 'node:assert/strict';
import { SQUARE, cycleSeconds, sessionSeconds, cues, stateAt, swell, join, VIBE_SETS, DEFAULT_VIBES, clock } from './breath.js';

const cycle = cycleSeconds(SQUARE);

test('a session is a whole number of cycles, nearest the target', () => {
  const total = sessionSeconds(SQUARE, 300);
  assert.equal(total % cycle, 0);
  assert.ok(Math.abs(total - 300) <= cycle / 2);
  assert.equal(sessionSeconds(SQUARE, 1), cycle); // never zero
});

test('one cue per second, a switch at each phase start, then one end', () => {
  const total = sessionSeconds(SQUARE, 60);
  const list = cues(SQUARE, 60);
  assert.equal(list.length, total + 1);
  list.slice(0, -1).forEach((cue, i) => assert.equal(cue.t, i));
  assert.deepEqual(list.at(-1), { t: total, type: 'end' });

  const firstCycle = list.slice(0, cycle);
  const switches = firstCycle.filter((c) => c.type === 'switch');
  assert.deepEqual(switches.map((c) => c.kind), SQUARE.phases.map((p) => p.kind));
  let start = 0;
  SQUARE.phases.forEach((phase, i) => {
    assert.equal(switches[i].t, start);
    start += phase.seconds;
  });
});

test('level fills on the in-breath, stays through the hold, empties, stays', () => {
  const [inP, hold1, outP] = SQUARE.phases;
  assert.equal(stateAt(SQUARE, 0).level, 0);
  assert.ok(stateAt(SQUARE, inP.seconds / 2).level > 0.4);
  const holdMid = inP.seconds + hold1.seconds / 2;
  assert.equal(stateAt(SQUARE, holdMid).level, 1);
  assert.equal(stateAt(SQUARE, holdMid).kind, 'hold');
  const outEnd = inP.seconds + hold1.seconds + outP.seconds;
  assert.equal(stateAt(SQUARE, outEnd + 1).level, 0);
  // wraps into the next cycle
  assert.equal(stateAt(SQUARE, cycle + 0.001).kind, 'in');
});

// Chrome's limits on navigator.vibrate(): it silently truncates a pattern
// longer than this many entries, and clamps each entry to 10 s. These are the
// browser's numbers, not the app's, so they live here.
const CHROME_MAX_ENTRIES = 99;
const CHROME_MAX_MS = 10000;
const sum = (p) => p.reduce((a, b) => a + b, 0);
const ons = (p) => p.filter((_, i) => i % 2 === 0);

test('swell ramps the on-time and lasts as long as asked', () => {
  const up = swell(500, 0.25, 1);
  assert.equal(up.length % 2, 1, 'ends on a pulse, not a silence');
  assert.ok(up.every((ms) => Number.isInteger(ms) && ms > 0));
  const on = ons(up);
  for (let i = 1; i < on.length; i++) assert.ok(on[i] >= on[i - 1], 'never weakens on the way up');
  // Within one window of the asked length (the trailing silence is dropped).
  assert.ok(Math.abs(sum(up) - 500) <= 40, `lasts ${sum(up)} ms`);
  const down = swell(900, 1, 0.2);
  // The fade-out is the case that would end on a silence (the ramp-up ends
  // fully on, so checking only `up` above would pass with the bug back).
  assert.equal(down.length % 2, 1, 'fade-out ends on a pulse, not a silence');
  const offs = down.filter((_, i) => i % 2 === 1);
  for (let i = 1; i < offs.length; i++) assert.ok(offs[i] >= offs[i - 1], 'gaps widen on the way down');
});

test('join keeps on/off alternating, merging where two ons meet', () => {
  assert.deepEqual(join([100], [200]), [300]);
  assert.deepEqual(join([100, 50], [200]), [100, 50, 200]);
  assert.deepEqual(join([100], [0, 50], [200]), [100, 50, 200]);
});

test('every vibration set is a pattern Chrome will play in full', () => {
  assert.ok(VIBE_SETS[DEFAULT_VIBES]);
  for (const [name, set] of Object.entries(VIBE_SETS)) {
    for (const cue of ['in', 'out', 'hold', 'tick', 'end']) {
      const p = set[cue];
      assert.ok(Array.isArray(p), `${name}.${cue}`);
      assert.ok(p.length <= CHROME_MAX_ENTRIES, `${name}.${cue} has ${p.length} entries`);
      assert.ok(p.every((ms) => Number.isInteger(ms) && ms > 0 && ms <= CHROME_MAX_MS), `${name}.${cue}`);
      // Only the tick may be absent; every phase change must be felt.
      if (cue !== 'tick') assert.ok(p.length > 0, `${name}.${cue} is empty`);
      // A trailing silence is never felt; one here means a pattern builder
      // (swell, join) has gone wrong.
      if (p.length) assert.equal(p.length % 2, 1, `${name}.${cue} ends on a silence`);
    }
    // Eyes closed, in and out must be told apart by length.
    assert.notEqual(sum(set.in), sum(set.out), `${name}: in and out feel the same length`);
  }
});

test('clock counts down in m:ss and reads 0:00 only at the end', () => {
  assert.equal(clock(304), '5:04');
  assert.equal(clock(59.2), '1:00');
  assert.equal(clock(0.01), '0:01');
  assert.equal(clock(0), '0:00');
  assert.equal(clock(-3), '0:00');
});
