import test from 'node:test';
import assert from 'node:assert/strict';
import { SQUARE, cycleSeconds, sessionSeconds, cues, stateAt, VIBES, clock } from './breath.js';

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

test('every vibration cue is a pattern Chrome will play in full', () => {
  for (const cue of ['in', 'out', 'hold', 'tick', 'end']) {
    const p = VIBES[cue];
    assert.ok(p.length > 0 && p.length <= CHROME_MAX_ENTRIES, cue);
    assert.ok(p.every((ms) => Number.isInteger(ms) && ms > 0 && ms <= CHROME_MAX_MS), cue);
    assert.equal(p.length % 2, 1, `${cue} ends on a silence, which is never felt`);
  }
  // Eyes closed, in and out must be told apart by length.
  assert.notEqual(sum(VIBES.in), sum(VIBES.out));
});

test('each cue finishes before the next one would cut it off', () => {
  // A new vibrate() call replaces whatever is still playing, so a cue longer
  // than the gap to the next cue loses its tail. The gaps come from the real
  // timeline, not a restated "1 second".
  // Weak at the margin: pump() in app.js fires cues up to 8 ms early, which
  // this does not know about, so a cue within 8 ms of the gap passes here and
  // still gets clipped on the phone.
  const list = cues(SQUARE, cycleSeconds(SQUARE) * 2);
  for (let i = 0; i < list.length - 1; i++) {
    const c = list[i];
    const pattern = c.type === 'switch' ? VIBES[c.kind] : VIBES.tick;
    const gapMs = (list[i + 1].t - c.t) * 1000;
    assert.ok(sum(pattern) < gapMs, `${c.type} ${c.kind ?? ''} at ${c.t}s lasts ${sum(pattern)} ms, next cue in ${gapMs}`);
  }
});

test('clock counts down in m:ss and reads 0:00 only at the end', () => {
  assert.equal(clock(304), '5:04');
  assert.equal(clock(59.2), '1:00');
  assert.equal(clock(0.01), '0:01');
  assert.equal(clock(0), '0:00');
  assert.equal(clock(-3), '0:00');
});
