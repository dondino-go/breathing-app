import test from 'node:test';
import assert from 'node:assert/strict';
import { SQUARE, cycleSeconds, sessionSeconds, cues, stateAt } from './breath.js';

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
