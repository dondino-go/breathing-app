import { SQUARE, VIBE_SETS, DEFAULT_VIBES, cycleSeconds, sessionSeconds, cues, stateAt, clock } from './breath.js';

// Shown on the idle screen so a tester can say which version they have.
// Bump by hand until there is a git hook to write it.
const BUILD = '2026-12-03 · 2 (preview)';

const params = new URLSearchParams(location.search);
const look = ['a', 'b', 'c'].includes(params.get('look')) ? params.get('look') : 'a';
// ?demo runs the animation on a loop with no input, for the side-by-side page.
const demo = params.has('demo');
// Candidates still being chosen between; see vibes.html and squish.html.
const VIBES = VIBE_SETS[params.get('vibes')] ?? VIBE_SETS[DEFAULT_VIBES];
const SQUISHES = ['none', 'spring', 'jelly', 'blob'];
const squish = SQUISHES.includes(params.get('squish')) ? params.get('squish') : 'none';
document.body.classList.add('look-' + look);
if (demo) document.body.classList.add('demo');

const pattern = SQUARE;
const TARGET_SECONDS = 300;
const total = sessionSeconds(pattern, TARGET_SECONDS);
const timeline = cues(pattern, TARGET_SECONDS);
const cycle = cycleSeconds(pattern);

// Sensor thresholds. All guesses until tried on a real chest: tune here.
const FLAT_DEG = 45;    // flatter than this counts as lying down (pillows tilt a chest)
const LIFT_DEG = 65;    // steeper than this counts as picked up...
const LIFT_MS = 600;    // ...once it has lasted this long
const JOLT = 1.5;       // m/s² change between samples that counts as being moved
const STILL_MS = 3000;  // flat and unjolted this long: begin
const NO_SENSOR_MS = 1200;      // no motion data by now: fall back to a countdown
const COUNTDOWN_S = 5;
const HOLD_TO_STOP_MS = 1500;

const LABELS = { in: 'breathe in', out: 'breathe out', hold: 'hold' };

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const labelEl = $('label');
const hintEl = $('hint');
const timerEl = $('timer');
const soundBtn = $('sound');
$('build').textContent = 'build ' + BUILD;

let mode = 'idle'; // idle → arming → running → done → idle
let t0 = 0;
let cueIdx = 0;
let cueTimer = null;
let armTimer = null;
let armAt = 0;
let startedBySensor = false;
let holdTimer = null;

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function setMode(next) {
  mode = next;
  document.body.classList.toggle('idle', mode === 'idle');
}

// ── Vibration ────────────────────────────────────────────────────────────
function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

// An empty pattern means "no cue here" (the tickless set). It must not reach
// vibrate(): vibrate([]) cancels whatever is still buzzing.
function cueVibrate(pattern) {
  if (pattern.length) vibrate(pattern);
}

function fire(cue) {
  if (cue.type === 'switch') cueVibrate(VIBES[cue.kind]);
  else if (cue.type === 'tick') cueVibrate(VIBES.tick);
  else finish();
}

// Each cue is scheduled against the session start, not the previous cue, so
// timer lateness never accumulates over five minutes.
function pump() {
  const elapsed = performance.now() - t0;
  while (cueIdx < timeline.length && timeline[cueIdx].t * 1000 <= elapsed + 8) {
    const cue = timeline[cueIdx++];
    fire(cue);
    if (mode !== 'running') return;
  }
  if (cueIdx < timeline.length) {
    cueTimer = setTimeout(pump, timeline[cueIdx].t * 1000 - (performance.now() - t0));
  }
}

// ── Motion: place to start, lift to stop ─────────────────────────────────
const motion = { seen: false, flat: false, lastJoltAt: 0, tiltedSince: null, prev: null };

window.addEventListener('devicemotion', (e) => {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null) return;
  const now = performance.now();
  motion.seen = true;
  const mag = Math.hypot(g.x, g.y, g.z) || 1;
  // 0° = lying flat, face up or face down; 90° = upright.
  const tilt = (Math.acos(Math.min(1, Math.abs(g.z) / mag)) * 180) / Math.PI;
  if (motion.prev) {
    const d = Math.hypot(g.x - motion.prev.x, g.y - motion.prev.y, g.z - motion.prev.z);
    if (d > JOLT) motion.lastJoltAt = now;
  }
  motion.prev = { x: g.x, y: g.y, z: g.z };
  motion.flat = tilt < FLAT_DEG;
  if (tilt > LIFT_DEG) motion.tiltedSince ??= now;
  else motion.tiltedSince = null;
});

// ── Screen stays on: the page stops vibrating once the screen sleeps ─────
let wakeLock = null;
async function holdScreen() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not fatal */ }
}
function releaseScreen() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

// ── Fullscreen: no browser bars over a phone lying on a chest ────────────
// Only allowed from inside a tap, so it happens on the tap that begins.
function goFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* refused: carry on */ });
}

// ── Sound: a soft chord that swells with the breath ──────────────────────
let soundOn = localStorage.getItem('sound') === 'on';
let audio = null;
let lastAudioAt = 0;

function showSound() {
  soundBtn.textContent = 'sound · ' + (soundOn ? 'on' : 'off');
}

function startAudio() {
  if (!soundOn || audio) return;
  const ctx = new AudioContext();
  const out = ctx.createGain();
  out.gain.value = 0;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 400;
  // A3, E4, A4. Nothing lower: a phone speaker cannot reproduce bass, so a
  // deep drone would come out as silence or rattle.
  [[220, 0.5], [330, 0.3], [440.8, 0.2]].forEach(([freq, gain]) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g).connect(lowpass);
    osc.start();
  });
  lowpass.connect(out).connect(ctx.destination);
  audio = { ctx, out, lowpass };
}

function setAudio(level, now) {
  if (!audio || now - lastAudioAt < 100) return;
  lastAudioAt = now;
  const t = audio.ctx.currentTime;
  audio.out.gain.setTargetAtTime(0.015 + 0.12 * level, t, 0.25);
  audio.lowpass.frequency.setTargetAtTime(400 + 900 * level, t, 0.25);
}

function stopAudio() {
  if (!audio) return;
  const { ctx, out } = audio;
  audio = null;
  out.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
  setTimeout(() => ctx.close(), 3000);
}

// ── Session flow ─────────────────────────────────────────────────────────
function arm() {
  goFullscreen();
  setMode('arming');
  armAt = performance.now();
  motion.lastJoltAt = armAt;
  holdScreen();
  startAudio(); // must be created inside the tap; it stays silent until the session runs
  vibrate([35]); // "heard the tap"; not VIBES.tick, which may be empty
  armTimer = setInterval(() => {
    const now = performance.now();
    if (!motion.seen) {
      // No motion sensor (a laptop, or a browser that withholds it).
      if (now - armAt < NO_SENSOR_MS) return;
      const left = Math.ceil(COUNTDOWN_S - (now - armAt - NO_SENSOR_MS) / 1000);
      if (left <= 0) begin(false);
      else setText(hintEl, 'starting in ' + left);
      return;
    }
    setText(hintEl, 'it starts once you are still');
    if (motion.flat && now - motion.lastJoltAt > STILL_MS) begin(true);
  }, 100);
}

function begin(bySensor) {
  clearInterval(armTimer);
  startedBySensor = bySensor;
  motion.tiltedSince = null;
  setMode('running');
  t0 = performance.now();
  cueIdx = 0;
  pump();
}

function finish() {
  clearTimeout(cueTimer);
  vibrate(VIBES.end);
  stopAudio();
  setMode('done');
  setTimeout(() => { if (mode === 'done') reset(); }, 6000);
}

function reset() {
  clearInterval(armTimer);
  clearTimeout(cueTimer);
  clearTimeout(holdTimer);
  stopAudio();
  releaseScreen();
  setMode('idle');
}

function stopEarly() {
  vibrate(0);
  vibrate(VIBES.hold); // a short "heard you", not the full ending
  reset();
}

// ── Input ────────────────────────────────────────────────────────────────
// While a session runs a tap does nothing, because a chest, a duvet or a chin
// will touch the screen. Stopping takes a deliberate press and hold, or
// simply picking the phone up.
$('stage').addEventListener('pointerdown', () => {
  if (demo) return;
  if (mode === 'idle') arm();
  else if (mode === 'arming' || mode === 'done') reset();
  else if (mode === 'running') holdTimer = setTimeout(stopEarly, HOLD_TO_STOP_MS);
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  $('stage').addEventListener(type, () => clearTimeout(holdTimer));
}

soundBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
soundBtn.addEventListener('click', () => {
  soundOn = !soundOn;
  localStorage.setItem('sound', soundOn ? 'on' : 'off');
  showSound();
});
showSound();

// A hidden page cannot vibrate, so a session cannot survive it.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode !== 'idle') reset();
});

// ── Drawing ──────────────────────────────────────────────────────────────
// Look B: a rounded square whose path starts in the middle of the bottom-left
// corner, so each quarter of its length is exactly one side, one phase.
const track = document.querySelector('.track');
const trail = document.querySelector('.trail');
const dot = document.querySelector('.dot');
function squarePath(a, b, r) {
  const k = r * (1 - Math.SQRT1_2);
  const arc = `A ${r} ${r} 0 0 1`;
  return [
    `M ${a + k} ${b - k}`,
    `${arc} ${a} ${b - r} L ${a} ${a + r} ${arc} ${a + k} ${a + k}`,
    `${arc} ${a + r} ${a} L ${b - r} ${a} ${arc} ${b - k} ${a + k}`,
    `${arc} ${b} ${a + r} L ${b} ${b - r} ${arc} ${b - k} ${b - k}`,
    `${arc} ${b - r} ${b} L ${a + r} ${b} ${arc} ${a + k} ${b - k}`,
  ].join(' ');
}
const d = squarePath(14, 186, 26);
track.setAttribute('d', d);
trail.setAttribute('d', d);
const pathLength = track.getTotalLength();

// ── Squish candidates (look A and C) ─────────────────────────────────────
// Feedback: "the animation should be more squishy". Each candidate adds to
// the plain eased size; none changes when a phase starts or ends.
const WOBBLE_HZ = 1.6;   // how fast the jelly shakes after a stop
const WOBBLE_DECAY = 0.7; // seconds for the shake to die to a third
function wobble(seconds) {
  return Math.exp(-seconds / WOBBLE_DECAY) * Math.sin(2 * Math.PI * WOBBLE_HZ * seconds);
}

// Returns { size, sx, sy, radius } on top of the level: size is added to the
// scale, sx/sy multiply it, radius is a border-radius string or ''.
// s is the breath state, or null at rest (no wobble, no movement).
function squishAt(s, t) {
  const { w, speed } = s ? motionOf(s) : { w: 0, speed: 0 };
  if (squish === 'spring') return { size: 0.09 * w, sx: 1, sy: 1, radius: '' };
  if (squish === 'jelly') {
    // Squash and stretch: inflating bulges sideways, deflating goes tall,
    // and a stop leaves it wobbling between the two.
    const j = 0.07 * speed + 0.16 * w;
    return { size: 0.04 * w, sx: 1 + j, sy: 1 - j, radius: '' };
  }
  if (squish === 'blob') {
    // A soft, uneven outline that churns more while the breath moves.
    const amp = 4 + 9 * Math.abs(speed) + 12 * Math.abs(w);
    const r = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
      (50 + amp * Math.sin(t * (0.9 + 0.23 * i) + i * 1.7)).toFixed(1) + '%');
    return { size: 0.06 * w, sx: 1, sy: 1, radius: `${r.slice(0, 4).join(' ')} / ${r.slice(4).join(' ')}` };
  }
  return { size: 0, sx: 1, sy: 1, radius: '' };
}

function motionOf(s) {
  const phase = pattern.phases[s.phaseIndex];
  const since = s.progress * phase.seconds;
  const prev = pattern.phases[(s.phaseIndex + pattern.phases.length - 1) % pattern.phases.length];
  // After a movement stops (a hold), overshoot in the direction it was going.
  // As a movement starts, a small kick the other way, like a jelly settling.
  let w;
  if (phase.kind === 'hold') w = (prev.kind === 'in' ? 1 : -1) * wobble(since);
  else w = (phase.kind === 'in' ? -0.4 : 0.4) * wobble(since);
  // How fast the breath is moving right now, -1..1.
  const speed = phase.kind === 'hold' ? 0 : (phase.kind === 'in' ? 1 : -1) * Math.sin(Math.PI * s.progress);
  return { w, speed };
}

function draw(level, cycleProgress, sq = null) {
  root.style.setProperty('--level', level.toFixed(4));
  if (sq) {
    root.style.setProperty('--squish-size', sq.size.toFixed(4));
    root.style.setProperty('--sx', sq.sx.toFixed(4));
    root.style.setProperty('--sy', sq.sy.toFixed(4));
    root.style.setProperty('--blob', sq.radius || '50%');
  }
  if (look === 'b') {
    const along = cycleProgress * pathLength;
    const p = track.getPointAtLength(along);
    dot.setAttribute('cx', p.x);
    dot.setAttribute('cy', p.y);
    trail.setAttribute('stroke-dasharray', `${along} ${pathLength}`);
  }
}

function frame(now) {
  if (demo || mode === 'running') {
    const t = demo ? now / 1000 : (now - t0) / 1000;
    const s = stateAt(pattern, t);
    draw(s.level, s.cycleProgress, squishAt(s, t));
    setText(labelEl, LABELS[s.kind]);
    // The demo loops forever, so its clock loops through one session.
    setText(timerEl, clock(total - (demo ? t % total : t)));
    if (!demo) {
      setAudio(s.level, now);
      setText(hintEl, t < 8 ? 'lift the phone, or press and hold, to stop' : '');
      if (startedBySensor && motion.tiltedSince && now - motion.tiltedSince > LIFT_MS) stopEarly();
    }
  } else {
    // At rest the shape idles on a slow, shallow breath of its own.
    draw(0.2 + 0.08 * Math.sin(now / 1500), 0, squishAt(null, now / 1000));
    setText(timerEl, '');
    if (mode === 'idle') {
      setText(labelEl, `${pattern.name} · ${Math.round(total / 60)} min`);
      setText(hintEl, 'tap to begin');
    } else if (mode === 'arming') {
      setText(labelEl, 'rest the phone on your chest');
    } else {
      setText(labelEl, 'done');
      setText(hintEl, '');
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
