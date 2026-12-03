// Pure session logic: no DOM, no timers, so it can be tested in node.

export const SQUARE = {
  name: 'square breath',
  phases: [
    { kind: 'in', seconds: 4 },
    { kind: 'hold', seconds: 4 },
    { kind: 'out', seconds: 4 },
    { kind: 'hold', seconds: 4 },
  ],
};

// The whole vibration language lives here (milliseconds: on, off, on...).
// A web page cannot set vibration strength, only duration, so "big" and
// "small" are long and short. In and out differ in length so that someone
// who lost track with their eyes closed can tell which one just started.
//
// Picked on the phone from four candidates ("longer"), after the first set
// (in 300, out 700, hold 110/90/110, tick 35) felt "equally too faint and
// too abrupt". Softer ramps faked with short pulses lost to plain length.
// Every phase cue must end before the next second's tick, because a new
// vibrate() call cuts off whatever is still playing: hence out is 950, not
// the 1000 it was tried at (pump() may fire a cue a few ms early).
export const VIBES = {
  in: [450],
  out: [950],
  hold: [180, 120, 180],
  tick: [70],
  end: [700, 400, 700, 400, 1200],
};

// Remaining session time as m:ss, rounded up so it reads 0:00 only at the end.
export function clock(secondsLeft) {
  const s = Math.max(0, Math.ceil(secondsLeft - 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function cycleSeconds(pattern) {
  return pattern.phases.reduce((sum, p) => sum + p.seconds, 0);
}

// A session always ends on a complete cycle, so it never stops mid-breath.
export function sessionSeconds(pattern, targetSeconds) {
  const cycle = cycleSeconds(pattern);
  return Math.max(1, Math.round(targetSeconds / cycle)) * cycle;
}

// Every vibration cue of a session, in order: a 'switch' at the start of each
// phase, a 'tick' on each further second of it, and one 'end'.
export function cues(pattern, targetSeconds) {
  const total = sessionSeconds(pattern, targetSeconds);
  const list = [];
  let t = 0;
  while (t < total) {
    for (const phase of pattern.phases) {
      list.push({ t, type: 'switch', kind: phase.kind });
      for (let s = 1; s < phase.seconds; s++) {
        list.push({ t: t + s, type: 'tick', kind: phase.kind });
      }
      t += phase.seconds;
    }
  }
  list.push({ t: total, type: 'end' });
  return list;
}

const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);

// Where the breath is at second t: which phase, how far through it, and
// `level` from 0 (lungs empty) to 1 (full), which drives animation and sound.
export function stateAt(pattern, t) {
  const cycle = cycleSeconds(pattern);
  const inCycle = ((t % cycle) + cycle) % cycle;
  let start = 0;
  let lastMove = 'out'; // a hold keeps the level its previous movement left
  for (let i = 0; i < pattern.phases.length; i++) {
    const phase = pattern.phases[i];
    if (inCycle < start + phase.seconds) {
      const progress = (inCycle - start) / phase.seconds;
      let level;
      if (phase.kind === 'in') level = ease(progress);
      else if (phase.kind === 'out') level = 1 - ease(progress);
      else level = lastMove === 'in' ? 1 : 0;
      return { phaseIndex: i, kind: phase.kind, progress, level, cycleProgress: inCycle / cycle };
    }
    if (phase.kind !== 'hold') lastMove = phase.kind;
    start += phase.seconds;
  }
  throw new Error('unreachable');
}
