// The breath's sounds: what plays and how it follows the breath.
//
// The first chord was silent on the Pixel: its loudest note was 220 Hz at
// under 7% of full scale, and a phone speaker barely makes anything below
// ~400 Hz. From seven candidates tried on the phone, two were kept, both
// "really liked", and the sound button steps through them (in this order).
//
// level 0..1 (lungs empty..full) moves the volume between gain[0] and
// gain[1] and the filter between filter.from and filter.to.
export const SOUNDS = {
  // Filtered noise, like soft air. Air as first tried was liked but wanted
  // "a bit more low-key and lower"; this is it at about 40% of the loudness,
  // a little lower. It can't go much lower on a phone: under ~400 Hz the
  // speaker makes almost nothing, so darker air mostly just gets quieter.
  hush: {
    noise: 1,
    filter: { type: 'bandpass', from: 350, to: 1000, q: 0.7 },
    gain: [0.02, 0.22],
  },
  // Bright, like a singing bowl. Two slightly detuned pairs beat slowly,
  // which reads as shimmer.
  bowl: {
    partials: [[523.3, 0.35], [525.1, 0.25], [1308, 0.15], [1311.5, 0.1], [784, 0.15]],
    filter: { type: 'lowpass', from: 1500, to: 5000 },
    gain: [0.05, 0.3],
  },
};

// Roughly the loudest the recipe gets at full breath. Rough because filtered
// sound can overshoot its input's peak; kept well under 1 so nothing clips.
export function peak(recipe) {
  const sum = (recipe.partials ?? []).reduce((a, [, g]) => a + g, 0) + (recipe.noise ?? 0);
  return sum * recipe.gain[1];
}

const RAMP_S = 0.25; // how quickly the sound follows the breath

// Builds the recipe's audio graph on ctx, silent until set() is called.
export function startSound(ctx, recipe) {
  const out = ctx.createGain();
  out.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = recipe.filter.type;
  filter.frequency.value = recipe.filter.from;
  if (recipe.filter.q) filter.Q.value = recipe.filter.q;
  const sources = [];
  for (const [freq, gain] of recipe.partials ?? []) {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g).connect(filter);
    sources.push(osc);
  }
  if (recipe.noise) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = recipe.noise;
    src.connect(g).connect(filter);
    sources.push(src);
  }
  filter.connect(out).connect(ctx.destination);
  sources.forEach((s) => s.start());
  const [g0, g1] = recipe.gain;
  const { from, to } = recipe.filter;
  return {
    set(level) {
      const t = ctx.currentTime;
      out.gain.setTargetAtTime(g0 + (g1 - g0) * level, t, RAMP_S);
      filter.frequency.setTargetAtTime(from + (to - from) * level, t, RAMP_S);
    },
    fadeOut() {
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
    },
  };
}
