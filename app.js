import { BUILD } from './build.js';
import { onTap, quiet, isQuiet } from './taps.js';
import { SOUNDS, startSound } from './sound.js';
import { SQUARE, VIBES, cycleSeconds, sessionSeconds, cues, stateAt, clock } from './breath.js';


const params = new URLSearchParams(location.search);
const look = ['a', 'b', 'c'].includes(params.get('look')) ? params.get('look') : 'a';
// ?demo runs the animation on a loop with no input, for the side-by-side page.
const demo = params.has('demo');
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

// Fresh files on every load (see sw.js). Not awaited: nothing waits on it.
// Even reading navigator.serviceWorker can throw (sandboxed frames, blocked
// storage), and a throw here would stop the rest of the app from running.
try {
  navigator.serviceWorker?.register('sw.js').catch(() => {});
} catch { /* no worker: files may be up to 10 minutes stale */ }

let mode = 'idle'; // idle → arming → running → done → idle
let t0 = 0;
let cueIdx = 0;
let cueTimer = null;
let armTimer = null;
let armAt = 0;
let startedBySensor = false;
let holdTimer = null;

// Storage can be blocked (#14): reading it then throws, which stopped the
// whole app loading. Without it, settings and choices just aren't kept.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* not kept */ } },
};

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


function fire(cue) {
  if (cue.type === 'switch') vibrate(VIBES[cue.kind]);
  else if (cue.type === 'tick') vibrate(VIBES.tick);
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
  // Older browsers return nothing rather than a promise; never let this stop a start.
  try {
    Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' })).catch(() => {});
  } catch { /* refused: carry on */ }
}

// ── Sound: swells with the breath (the recipe is in sound.js) ──────────────────
// The button steps off → each sound in SOUNDS → off. Stored by name; 'on'
// is what the single-sound version stored, and meant hush.
const SOUND_STEPS = ['off', ...Object.keys(SOUNDS)];
let sound = (() => {
  const saved = store.get('sound');
  if (saved === 'on') return 'hush';
  return SOUND_STEPS.includes(saved) ? saved : 'off';
})();
let audio = null;
let lastAudioAt = 0;

function showSound() {
  soundBtn.textContent = 'sound · ' + sound;
}

function startAudio() {
  if (sound === 'off' || audio) return;
  const ctx = new AudioContext();
  audio = { ctx, sound: startSound(ctx, SOUNDS[sound]) };
}

function setAudio(level, now) {
  if (!audio || now - lastAudioAt < 100) return;
  lastAudioAt = now;
  audio.sound.set(level);
}

function stopAudio() {
  if (!audio) return;
  const { ctx, sound } = audio;
  audio = null;
  sound.fadeOut();
  setTimeout(() => ctx.close(), 3000);
}

// ── Session flow ─────────────────────────────────────────────────────────
function arm() {
  appUsed = true;
  goFullscreen();
  setMode('arming');
  armAt = performance.now();
  motion.lastJoltAt = armAt;
  holdScreen();
  startAudio(); // must be created inside the tap; it stays silent until the session runs
  vibrate(VIBES.tick); // "heard the tap"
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
//
// Starting (and cancelling) happens when the finger lifts, not when it
// lands: on a touch screen the browser counts only the lift as a user
// gesture, and without one it refuses fullscreen, keeps the AudioContext
// suspended and blocks vibrate(). On pointerdown all three failed silently on
// the phone. Not `click` either: Android sends no click after a long press or
// a finger that slid, and a drowsy tap is often both. A mouse is the other
// way round (only the press counts), so it still acts on pointerdown.
// The press-and-hold to stop is timed from the touch.
let press = null; // { mode, done }: the latest press, and the mode it began in

function act(p) {
  if (p.done) return;
  p.done = true;
  // A press that changed the mode (a hold that stopped a session, or a
  // session that began under the finger) must not also start or cancel one.
  if (p.mode !== mode) return;
  if (mode === 'idle') arm();
  else if (mode === 'arming' || mode === 'done') reset();
}

$('stage').addEventListener('pointerdown', (e) => {
  if (demo) return;
  press = { mode, done: false };
  if (mode === 'running') holdTimer = setTimeout(stopEarly, HOLD_TO_STOP_MS);
  if (e.pointerType === 'mouse') act(press);
});
$('stage').addEventListener('pointerup', (e) => {
  if (!demo && press && e.pointerType !== 'mouse') act(press);
});
// A click with no press before it (a screen reader's double-tap) acts too;
// the click that follows an ordinary press is ignored, the press already acted.
$('stage').addEventListener('click', () => {
  if (demo) return;
  if (press) { press = null; return; }
  if (isQuiet()) return; // a tap on a button that closed over the stage (taps.js)
  act({ mode, done: false });
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  $('stage').addEventListener(type, () => clearTimeout(holdTimer));
}

soundBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
soundBtn.addEventListener('click', () => {
  if (isQuiet()) return; // the install button beside it just vanished (taps.js)
  sound = SOUND_STEPS[(SOUND_STEPS.indexOf(sound) + 1) % SOUND_STEPS.length];
  store.set('sound', sound);
  showSound();
});
showSound();

// ── Installing (#19) ─────────────────────────────────────────────────────
// Android Chrome offers installing through beforeinstallprompt, and its
// prompt() needs a user gesture, so its buttons use onTap (taps.js).
// An iPhone has no prompt at all, so there the button explains the Share menu.
//
// Installing is offered twice: once on a welcome screen ("install app" or
// "open in browser", picked from mock-ups), then by a small button by the
// sound button. The welcome only shows where installing can work, and
// "open in browser" is remembered so it never asks again. It can't be the
// only way in: installing failed from the Pixel's work profile, Firefox can't
// install, and the browser is where previews and tests run.
const installBtn = $('install');
const installHelp = $('install-help');
const welcome = $('welcome');
const welcomeNote = $('welcome-note');
const footer = document.querySelector('footer');
// Not display-mode: fullscreen: a session makes the browser page fullscreen
// (and it stays so after), which read as "installed". The manifest asks for
// standalone, so that is what the installed app reports. (No test catches
// that mistake today: after a session appUsed hides the welcome anyway.)
const installed = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPad as "Mac"
// Every iPhone browser can add to the home screen from its Share menu
// (Safari, and Chrome and Firefox since iOS 16.4); an app's own built-in
// browser can't, hence the second half.
const IPHONE_HELP = 'Tap Share, then "Add to Home Screen". Inside another app? Open this in Safari first.';
let installEvent = null;
let helpTimer = null;
let welcomeOffered = false; // at most once per visit
let appUsed = false;        // a session was started this visit

function hideHelp() {
  clearTimeout(helpTimer);
  footer.classList.remove('helping');
  installHelp.hidden = true;
}

// Only as the page opens: Chrome can offer installing again later (after a
// declined dialog, or late after load), and the welcome must not then take
// over a screen someone is about to tap.
function showWelcome() {
  if (welcomeOffered || appUsed) return;
  if (demo || installed() || mode !== 'idle' || store.get('opened-in') === 'browser') return;
  if (!installEvent && !iPhone) return; // nothing to install with
  welcomeOffered = true;
  welcome.hidden = false;
  document.body.classList.add('welcoming');
}

function closeWelcome() {
  if (welcome.hidden) return;
  welcome.hidden = true;
  document.body.classList.remove('welcoming');
  // The rest of this tap lands on the stage now under the finger: without
  // the pause it started a session.
  quiet();
}

// Returns false when there is nothing to install with (no prompt, not an iPhone).
// onDeclined runs if Chrome's dialog is cancelled.
function install(showIphoneHelp, onDeclined = () => {}) {
  if (installEvent) {
    const e = installEvent;
    installEvent = null; // a prompt can only be shown once
    // Declined: Chrome sends beforeinstallprompt again later, which brings the button back.
    installBtn.hidden = true;
    quiet(); // the sound button slides under the finger (taps.js)
    // Chrome can refuse (no gesture, or a dialog already open): then nothing
    // was shown, so put the button back rather than lose installing.
    let shown;
    try { shown = Promise.resolve(e.prompt()); } catch (err) { shown = Promise.reject(err); }
    shown.then(
      () => e.userChoice?.then((c) => { if (c.outcome !== 'accepted') onDeclined(); }, () => {}),
      () => { installEvent = e; installBtn.hidden = false; },
    );
    return true;
  }
  if (iPhone) { showIphoneHelp(); return true; }
  return false;
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // our buttons instead of Chrome's mini-bar
  installEvent = e;
  installBtn.hidden = false;
  showWelcome();
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  installBtn.hidden = true;
  hideHelp();
  closeWelcome();
});
if (iPhone && !installed()) installBtn.hidden = false;
showWelcome();

onTap(installBtn, () => install(() => {
  installHelp.textContent = IPHONE_HELP;
  installHelp.hidden = false;
  quiet(); // the help appears under the finger (taps.js)
  footer.classList.add('helping');
  helpTimer = setTimeout(hideHelp, 10000);
}));
onTap(installHelp, hideHelp);

// On an iPhone the welcome stays up and its note becomes the instructions;
// on Android Chrome's own dialog takes over, and the app is behind it.
// A cancelled dialog counts as "open in browser", or the welcome would ask
// again on every visit.
onTap($('welcome-install'), () => {
  const declined = () => store.set('opened-in', 'browser');
  if (!install(() => { welcomeNote.textContent = IPHONE_HELP; }, declined)) closeWelcome();
  else if (!iPhone) closeWelcome();
});
onTap($('welcome-browser'), () => {
  store.set('opened-in', 'browser');
  closeWelcome();
});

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

// ── Blob (look A and C) ──────────────────────────────────────────────────
// Feedback: "the animation should be more squishy"; picked from spring,
// jelly and blob. A soft, uneven outline that churns more while the breath
// moves, and wobbles in size when a movement stops. None of it changes when
// a phase starts or ends: that stays with the plain eased level.
const WOBBLE_HZ = 1.6;    // how fast it shakes after a stop
const WOBBLE_DECAY = 0.7; // seconds for the shake to die to a third
function wobble(seconds) {
  return Math.exp(-seconds / WOBBLE_DECAY) * Math.sin(2 * Math.PI * WOBBLE_HZ * seconds);
}

// s is the breath state, or null at rest (no wobble, no movement).
// amp is how far the outline strays from round, in % of the radius.
function blobAt(s) {
  const { w, speed } = s ? motionOf(s) : { w: 0, speed: 0 };
  return { size: 0.06 * w, amp: 4 + 9 * Math.abs(speed) + 12 * Math.abs(w) };
}

// The outline churns on the wall clock, not session time: session time
// restarts at 0 on begin, which made the blob jump shape in one frame.
function blobRadius(amp, seconds) {
  const r = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    (50 + amp * Math.sin(seconds * (0.9 + 0.23 * i) + i * 1.7)).toFixed(1) + '%');
  return `${r.slice(0, 4).join(' ')} / ${r.slice(4).join(' ')}`;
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

// Starting or stopping a session swaps what drives the shape (the breath or
// the resting idle), and the two rarely agree in that frame: stopped mid-breath
// the blob would snap from big and churning to small and round. So for a
// moment after each swap, blend from where the shape was to the new driver.
const SETTLE_MS = 500;
let shown = { level: 0.2, size: 0, amp: 4 };
let settleFrom = null;
let settleAt = 0;
let wasLive = null;

function settle(live, target, now) {
  if (wasLive !== null && live !== wasLive) {
    settleFrom = shown;
    settleAt = now;
  }
  wasLive = live;
  const k = settleFrom ? Math.min(1, (now - settleAt) / SETTLE_MS) : 1;
  if (k >= 1) settleFrom = null;
  const e = 0.5 - 0.5 * Math.cos(Math.PI * k);
  const mix = (key) => settleFrom ? settleFrom[key] + (target[key] - settleFrom[key]) * e : target[key];
  shown = { level: mix('level'), size: mix('size'), amp: mix('amp') };
  return shown;
}

function draw(cycleProgress, { level, size, amp }, now) {
  root.style.setProperty('--level', level.toFixed(4));
  root.style.setProperty('--wobble', size.toFixed(4));
  root.style.setProperty('--blob', blobRadius(amp, now / 1000));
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
    draw(s.cycleProgress, settle(true, { level: s.level, ...blobAt(s) }, now), now);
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
    draw(0, settle(false, { level: 0.2 + 0.08 * Math.sin(now / 1500), ...blobAt(null) }, now), now);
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
