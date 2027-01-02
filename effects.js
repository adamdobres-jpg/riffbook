// The effects on a channel of the mixer, in the order they are applied: a parametric equalizer, a compressor and a reverb.
// Worked out on the samples themselves, so that they sound the same in every browser, and a shared take is what was heard.

const semitone = n => +(n / 12).toFixed(4);
// Frequencies are kept as powers of two, in twelfths, so that the dial turns evenly from low to high.
export const hertz = pitch => 2 ** pitch;
export const LOWEST = semitone(60), HIGHEST = semitone(168);
export const BANDS = [
  { name: 'Low', type: 'low', pitch: semitone(80) }, { name: 'Low mid', type: 'peak', pitch: semitone(104) },
  { name: 'High mid', type: 'peak', pitch: semitone(136) }, { name: 'High', type: 'high', pitch: semitone(156) }];
const bands = (...gains) => BANDS.map(({ pitch }, i) => ({ pitch: gains[i]?.[1] ? semitone(gains[i][1]) : pitch, gain: gains[i]?.[0] || 0, q: gains[i]?.[2] || 1 }));
export const PRESETS = {
  eq: { Flat: { bands: bands() }, 'Clear voice': { bands: bands([-5], [-3, 99], [3.5, 142], [2]) }, Warm: { bands: bands([3], [1.5, 96], [-1.5], [-3]) },
    'Less boom': { bands: bands([-9, 85], [-3, 92]) }, Sparkle: { bands: bands([-1], [-1.5], [1.5, 146], [5]) } },
  comp: { Gentle: { threshold: -22, ratio: 2, attack: 20, release: 200, makeup: 3 }, Steady: { threshold: -28, ratio: 4, attack: 8, release: 140, makeup: 7 }, Squash: { threshold: -36, ratio: 10, attack: 2, release: 90, makeup: 13 } },
  reverb: { Room: { amount: 22, size: 25, tone: 60 }, Hall: { amount: 30, size: 70, tone: 45 }, Plate: { amount: 28, size: 50, tone: 90 }, Cathedral: { amount: 45, size: 95, tone: 35 } },
};
export const START = { eq: { on: false, ...PRESETS.eq.Flat }, comp: { on: false, ...PRESETS.comp.Gentle }, reverb: { on: false, ...PRESETS.reverb.Room } };
// Whether anything on the channel would change its sound.
export const working = fx => !!fx && !!(fx.eq?.on && fx.eq.bands.some(b => b.gain) || fx.comp?.on || fx.reverb?.on && fx.reverb.amount);

// Filter sums from Robert Bristow-Johnson's Audio EQ Cookbook.
function filter(type, { pitch, gain, q }, rate) {
  const a = 10 ** (gain / 40), w = 2 * Math.PI * Math.min(hertz(pitch), rate * 0.45) / rate, c = Math.cos(w), s = Math.sin(w);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'peak') {
    const k = s / (2 * q);
    [b0, b1, b2, a0, a1, a2] = [1 + k * a, -2 * c, 1 - k * a, 1 + k / a, -2 * c, 1 - k / a];
  } else {
    const k = s * Math.SQRT1_2 * 2 * Math.sqrt(a), t = type === 'low' ? 1 : -1;
    b0 = a * (a + 1 - t * (a - 1) * c + k); b1 = t * 2 * a * (a - 1 - t * (a + 1) * c); b2 = a * (a + 1 - t * (a - 1) * c - k);
    a0 = a + 1 + t * (a - 1) * c + k; a1 = -t * 2 * (a - 1 + t * (a + 1) * c); a2 = a + 1 + t * (a - 1) * c - k;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
export const bandFilter = (band, i, rate) => filter(band.type || BANDS[i].type, band, rate);
const filters = (eq, rate) => eq.bands.map((band, i) => band.gain && filter(band.type || BANDS[i].type, band, rate)).filter(Boolean);
// The graphic equalizer on the whole mix: one slider to an octave, or the studio's three to an octave, each just wide enough to meet the next.
// gains: in decibels, lowest first. How many there are says which it is.
export const OCTAVES = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000], FLAT = OCTAVES.map(() => 0);
export const THIRDS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
export const centers = gains => gains.length === THIRDS.length ? THIRDS : OCTAVES;
export const graphic = gains => ({ bands: centers(gains).map((f, i) => ({ type: 'peak', pitch: Math.log2(f), gain: gains[i] || 0, q: gains.length === THIRDS.length ? 4.3 : 1.4 })) });
// The same sound on the other set of sliders, or as near as it gets. Neighbors add to each other, so it is closed in on.
export function regraph(gains, count) {
  if (gains.length === count) return [...gains];
  // On the ten, each stands for the three thirds around it, so one narrow cut doesn't become a wide one.
  const to = count === THIRDS.length ? THIRDS : OCTAVES, at = all => { const r = response(graphic(all), to === THIRDS ? to : to.flatMap(f => [f * 2 ** (-1 / 3), f, f * 2 ** (1 / 3)])); return to === THIRDS ? r : to.map((_, i) => (r[3 * i] + r[3 * i + 1] + r[3 * i + 2]) / 3); };
  const want = at(gains), made = want.map(() => 0), most = v => Math.max(-12, Math.min(12, v));
  if (gains.every(g => !g)) return made;
  for (let n = 0; n < 40; n++) at(made).forEach((has, i) => { made[i] = most(made[i] + (want[i] - has) * 0.5); });
  return made.map(g => Math.round(g * 2) / 2 || 0);
}
export const GRAPHICS = { Flat: FLAT, Warm: [1, 2, 2.5, 2, 0.5, 0, -0.5, -1.5, -2, -2.5], Bright: [0, 0, -0.5, -1, -0.5, 0, 1, 2.5, 3.5, 4], 'Clear voice': [-4, -2, -1, -2, -0.5, 1, 2.5, 3, 1.5, 0.5], 'Less boom': [-3, -3.5, -4, -2.5, -0.5, 0, 0, 0, 0, 0], 'Big smile': [3, 4, 2.5, 0, -2, -2.5, -1, 1.5, 3.5, 4] };
// How much louder or quieter, in decibels, the equalizer makes each frequency.
export function response(eq, frequencies, rate = 48000) {
  const all = filters(eq, rate);
  return frequencies.map(f => {
    const w = 2 * Math.PI * f / rate, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    return all.reduce((sum, [b0, b1, b2, a1, a2]) => sum + 10 * Math.log10(((b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2) / ((1 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2)), 0);
  });
}
function equalize(x, eq, rate) {
  for (const [b0, b1, b2, a1, a2] of filters(eq, rate)) {
    let z1 = 0, z2 = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
  }
}
// Turns down what is louder than the threshold, easing in over 6 dB around it. Both sides of a stereo sound are turned down
// together, so that nothing seems to move. state.cuts, if it is there, gets how far it was turned down, in decibels, CUTS times a second. state carries it over from one piece of a sound to the next.
export const CUTS = 50;
export function compress(sides, { threshold, ratio, attack, release, makeup }, rate, state = {}) {
  const block = 16, ease = ms => 1 - Math.exp(-block / (rate * ms / 1000)), down = ease(attack), up = ease(release), lift = 10 ** (makeup / 20), knee = 6;
  let { cut = 0, last = lift } = state;
  for (let i = 0; i < sides[0].length; i += block) {
    const end = Math.min(sides[0].length, i + block);
    let top = 1e-6;
    for (const x of sides) for (let j = i; j < end; j++) top = Math.max(top, Math.abs(x[j]));
    const over = 20 * Math.log10(top) - threshold, wide = over <= -knee / 2 ? 0 : over >= knee / 2 ? over : (over + knee / 2) ** 2 / (2 * knee), want = wide * (1 - 1 / ratio);
    cut += (want - cut) * (want > cut ? down : up);
    if (state.cuts) { const at = Math.floor(i * CUTS / rate); if (cut > state.cuts[at]) state.cuts[at] = cut; }
    const next = lift * 10 ** (-cut / 20);
    for (const x of sides) for (let j = i; j < end; j++) x[j] *= last + (next - last) * (j - i + 1) / block;
    last = next;
  }
  state.cut = cut; state.last = last;
}
// Schroeder's reverb, as tuned in Jezar's Freeverb: eight echoes side by side, then four that smear them together
// without making them louder. room is where its echoes are kept, so that it can go on with the next piece of a sound.
export function roomOf(rate) {
  const line = n => ({ echo: new Float32Array(Math.round(n * rate / 44100)), at: 0, low: 0 });
  return { combs: [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(line), smears: [556, 441, 341, 225].map(line), before: 0, high: 0 };
}
export function reverberate(x, { amount, size, tone }, rate, room = roomOf(rate)) {
  const { combs, smears } = room, back = 0.68 + 0.29 * size / 100, damp = 0.75 - 0.7 * tone / 100;
  // Evened out, so that a bigger room is longer and not louder. Low rumble is kept out of it.
  const level = amount / 100 * Math.sqrt((1 - back * back) / 8) * (1 + damp), thin = Math.exp(-2 * Math.PI * 160 / rate);
  let { before, high } = room;
  // Moving the dials while it sounds eases the loudness over, so that it doesn't crackle.
  const from = room.level ?? level, rise = (level - from) / x.length;
  for (let i = 0; i < x.length; i++) {
    high = thin * (high + x[i] - before); before = x[i];
    let wet = 0;
    for (const c of combs) { const y = c.echo[c.at]; c.low = y + (c.low - y) * damp; c.echo[c.at] = high + c.low * back; if (++c.at === c.echo.length) c.at = 0; wet += y; }
    for (const s of smears) { const y = s.echo[s.at], v = s.echo[s.at] = wet + y * 0.5; if (++s.at === s.echo.length) s.at = 0; wet = y - v * 0.5; }
    x[i] += wet * (from + rise * (i + 1));
  }
  room.before = before; room.high = high; room.level = level;
}
// For a whole mix: one or two sides, as numbers up to 1, changed where they are.
export function shape(sides, rate, { eq, comp }) { for (const x of sides) equalize(x, eq, rate); if (comp) compress(sides, comp, rate); }
// How much room to note it in, for a sound of so many samples.
export const cutsFor = (samples, rate, fx) => fx.comp?.on ? new Float32Array(Math.ceil(samples.length * CUTS / rate) + 6 * CUTS) : undefined;
// samples: Int16Array. Gives back Float32Array on the same scale, which may go past it, as the fader comes after.
export function applyEffects(samples, rate, fx, cuts) {
  const ring = fx.reverb?.on ? Math.round(rate * (1 + 4 * fx.reverb.size / 100)) : 0, x = new Float32Array(samples.length + ring);
  for (let i = 0; i < samples.length; i++) x[i] = samples[i] / 32768;
  if (fx.eq?.on) equalize(x, fx.eq, rate);
  if (fx.comp?.on) compress([x], fx.comp, rate, { cuts });
  if (fx.reverb?.on) reverberate(x, fx.reverb, rate);
  for (let i = 0; i < x.length; i++) x[i] *= 32768;
  return x;
}
