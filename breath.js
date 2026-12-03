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
// First feedback from the phone: "equally too faint and too abrupt". The
// candidate sets below are there to be felt side by side (vibes.html) and
// one picked; the losers then get deleted.

// Fake a strength ramp the only way a page can: chop the buzz into short
// windows and vary how much of each window is on. Very short pulses barely
// move the motor, so a low duty reads as soft and a full one as strong.
const WINDOW_MS = 40;
const MIN_PULSE_MS = 8; // shorter on or off than this and the motor can't follow
export function swell(ms, from, to) {
  const n = Math.max(1, Math.round(ms / WINDOW_MS));
  const parts = [];
  for (let i = 0; i < n; i++) {
    const duty = from + (to - from) * (n === 1 ? 1 : i / (n - 1));
    const on = Math.max(MIN_PULSE_MS, Math.round(WINDOW_MS * duty));
    const off = WINDOW_MS - on;
    parts.push(off < MIN_PULSE_MS ? [WINDOW_MS] : [on, off]);
  }
  const p = join(...parts);
  if (p.length % 2 === 0) p.pop(); // no trailing silence
  return p;
}

// Join patterns end to end. Even indexes are "on"; two ons (or two offs)
// meeting at a seam merge into one.
export function join(...parts) {
  const out = [];
  for (const p of parts) {
    p.forEach((ms, i) => {
      if (i % 2 === out.length % 2) out.push(ms);
      else out[out.length - 1] += ms;
    });
  }
  return out;
}
const gap = (ms) => [0, ms];

export const VIBE_SETS = {
  // What the first prototype shipped with.
  now: {
    note: 'as before',
    in: [300], out: [700], hold: [110, 90, 110], tick: [35],
    end: [500, 400, 500, 400, 900],
  },
  // Just longer: answers "faint", not "abrupt".
  longer: {
    note: 'same shape, longer',
    in: [450], out: [1000], hold: [180, 120, 180], tick: [70],
    end: [700, 400, 700, 400, 1200],
  },
  // Soft edges: the in-breath fades up, the out-breath fades away.
  swell: {
    note: 'fades in and out',
    in: join(swell(500, 0.25, 1), [250]),
    out: join([250], swell(900, 1, 0.2)),
    hold: join(swell(200, 0.3, 1), gap(160), swell(200, 0.3, 1)),
    tick: [60],
    end: join(swell(600, 0.25, 1), [300], swell(900, 1, 0.2)),
  },
  // Swell, without the per-second ticks: fewer, kinder cues.
  calm: {
    note: 'fades, no ticks',
    in: join(swell(500, 0.25, 1), [250]),
    out: join([250], swell(900, 1, 0.2)),
    hold: join(swell(200, 0.3, 1), gap(160), swell(200, 0.3, 1)),
    tick: [],
    end: join(swell(600, 0.25, 1), [300], swell(900, 1, 0.2)),
  },
};

export const DEFAULT_VIBES = 'now';
export const VIBES = VIBE_SETS[DEFAULT_VIBES];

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
