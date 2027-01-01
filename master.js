// The last step for a whole song: the character of an old machine, then mastering. No guessing and no AI: the
// loudness is measured the way broadcasters do it (ITU-R BS.1770, in LUFS) and brought to the level asked for.
import { applyEffects } from './effects.js';

// Where the finished song is going, and how loud songs are played there.
export const TARGETS = { streaming: ['Streaming', -14], apple: ['Apple Music', -16], us: ['TV, US', -24], europe: ['TV, Europe', -23] };
// What each style adds to the balance, in decibels: lows, low mids, high mids, highs.
export const STYLES = { balanced: ['Balanced', [0, 0, 0, 0]], warm: ['Warm', [1.5, 0.7, -1, -1.8]], bright: ['Bright', [-1, 0, 1, 2.5]] };
// bottom and top: the range it lets through, in Hz. drive: how hard the tape is hit. wow and flutter: how unsteady it runs, in percent.
export const TAPES = {
  cassette: { label: 'Cassette', bottom: 45, top: 9500, bump: 2.5, drive: 2, wow: 0.16, flutter: 0.07, hiss: -56 },
  reel: { label: 'Worn reel', bottom: 30, top: 13000, bump: 3, drive: 3.2, wow: 0.07, flutter: 0.03, hiss: -66 },
  record: { label: 'Old record', bottom: 60, top: 8000, bump: 1, drive: 1.5, wow: 0.22, flutter: 0, hiss: -62, crackle: 1 },
  radio: { label: 'Old radio', bottom: 330, top: 3300, bump: 0, drive: 4.5, wow: 0, flutter: 0, hiss: -54 },
};
export const START_FINISH = { tape: { on: false, kind: 'cassette', amount: 60 }, master: { on: false, target: 'streaming', style: 'balanced' } };
export const finishing = f => !!(f && (f.master?.on || f.tape?.on && f.tape.amount));
const CEILING = -1, db = v => 20 * Math.log10(Math.max(1e-9, v)), times = d => 10 ** (d / 20);

function run(x, [b0, b1, b2, a1, a2], out = x) {
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; out[i] = y; }
  return out;
}
function pass(type, f, rate, q = Math.SQRT1_2) {
  const w = 2 * Math.PI * Math.min(f, rate * 0.47) / rate, c = Math.cos(w), k = Math.sin(w) / (2 * q), a = 1 + k, b = type === 'low' ? (1 - c) / 2 : (1 + c) / 2;
  return [b / a, (type === 'low' ? 2 * b : -2 * b) / a, b / a, -2 * c / a, (1 - k) / a];
}
// The two filters that stand for the ear in BS.1770.
function ear(rate) {
  let k = Math.tan(Math.PI * 1681.974450955533 / rate), q = 0.7071752369554196, a = 1 + k / q + k * k;
  const high = 10 ** (3.999843853973347 / 20), mid = high ** 0.4996667741545416;
  const shelf = [(high + mid * k / q + k * k) / a, 2 * (k * k - high) / a, (high - mid * k / q + k * k) / a, 2 * (k * k - 1) / a, (1 - k / q + k * k) / a];
  k = Math.tan(Math.PI * 38.13547087602444 / rate); q = 0.5003270373238773; a = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, 2 * (k * k - 1) / a, (1 - k / q + k * k) / a]];
}
// Integrated loudness in LUFS: blocks of 0.4 s, leaving out the silent and much quieter ones.
export function loudnessOf(x, rate) {
  const [shelf, cut] = ear(rate), y = run(run(x, shelf, new Float32Array(x.length)), cut), step = Math.round(rate / 10), sums = [];
  for (let at = 0; at + step <= y.length; at += step) { let sum = 0; for (let i = at; i < at + step; i++) sum += y[i] * y[i]; sums.push(sum / step); }
  let blocks = [];
  for (let i = 0; i + 4 <= sums.length; i++) blocks.push((sums[i] + sums[i + 1] + sums[i + 2] + sums[i + 3]) / 4);
  const level = list => -0.691 + 10 * Math.log10(list.reduce((a, b) => a + b, 0) / list.length), above = gate => blocks = blocks.filter(b => b > 10 ** ((gate + 0.691) / 10));
  if (!above(-70).length) return -Infinity;
  above(level(blocks) - 10);
  return level(blocks);
}
// Between the samples the wave can go higher than any of them, so it is filled in at four times the rate.
const TAPS = 16, PHASES = [0.25, 0.5, 0.75].map(at => { const taps = Array.from({ length: TAPS }, (_, i) => { const t = i - TAPS / 2 + 1 - at; return Math.sin(Math.PI * t) / (Math.PI * t) * (0.5 + 0.5 * Math.cos(Math.PI * t / (TAPS / 2))); }), sum = taps.reduce((a, b) => a + b); return Float64Array.from(taps, t => t / sum); });
function peakAt(x, i, care) {
  const here = Math.abs(x[i]), next = Math.abs(x[i + 1] || 0);
  let top = here;
  if (here < care && next < care) return top;
  for (const taps of PHASES) { let sum = 0; for (let t = 0, j = i - TAPS / 2 + 1; t < TAPS; t++, j++) if (j >= 0 && j < x.length) sum += x[j] * taps[t]; top = Math.max(top, Math.abs(sum)); }
  return top;
}
const highest = x => { let top = 0; for (let i = 0; i < x.length; i++) { const v = x[i] < 0 ? -x[i] : x[i]; if (v > top) top = v; } return top; };
export function truePeak(x) {
  const plain = highest(x);
  let top = 0;
  for (let i = 0; i < x.length; i++) top = Math.max(top, peakAt(x, i, plain * 0.6));
  return db(top);
}
// Holds every peak under the ceiling. It looks ahead, so that it is already turned down when the peak arrives.
function limit(x, gain, ceiling, rate) {
  const n = x.length, ahead = Math.max(8, Math.round(rate * 0.004)), y = new Float32Array(n), need = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) y[i] = x[i] * gain;
  for (let i = 0; i < n; i++) { const p = peakAt(y, i, ceiling * 0.55); if (p > ceiling) { const g = ceiling / p; need[i] = Math.min(need[i], g); if (i + 1 < n) need[i + 1] = Math.min(need[i + 1], g); } }
  // The least of what is needed over the time ahead, easing back up, and then smoothed over that same time.
  const queue = new Int32Array(n), held = new Float32Array(n), rise = 1 - Math.exp(-1 / (rate * 0.09));
  let head = 0, tail = 0, next = 0, last = 1, deepest = 1;
  for (let i = 0; i < n; i++) {
    while (next < Math.min(n, i + ahead)) { while (tail > head && need[queue[tail - 1]] >= need[next]) tail--; queue[tail++] = next++; }
    while (queue[head] < i) head++;
    last = held[i] = Math.min(need[queue[head]], last + (1 - last) * rise);
    if (last < deepest) deepest = last;
  }
  let sum = ahead * held[0];
  for (let i = 0; i < n; i++) { sum += held[i] - (i >= ahead ? held[i - ahead] : held[0]); y[i] *= Math.min(1, sum / ahead); }
  return { y, turned: -db(deepest) };
}
// How much is in each part of the range, next to the middle, in decibels.
const PARTS = [[40, 120], [120, 400], [2000, 6000], [6000, 14000]], USUAL = [0, 3, -6, -12], MOST = [1.5, 1.5, 3, 3], LEAST = [-5, -4, -3, -3];
function balanceOf(x, rate) {
  const energy = ([from, to]) => { const y = run(x, pass('high', from, rate), new Float32Array(x.length)); run(y, pass('low', to, rate)); let sum = 1e-12; for (let i = 0; i < y.length; i++) sum += y[i] * y[i]; return 10 * Math.log10(sum); };
  const middle = energy([400, 2000]);
  return PARTS.map(p => energy(p) - middle);
}
function masterIt(x, rate, { target, style }) {
  const aim = TARGETS[target][1], before = loudnessOf(x, rate);
  if (!Number.isFinite(before)) return { x, report: null };
  run(x, pass('high', 30, rate));
  // Halfway towards the balance of most finished records, and never far. Where there is next to nothing, nothing is added.
  const tone = balanceOf(x, rate).map((has, i) => { const off = USUAL[i] - has; return Math.round(10 * (Math.max(LEAST[i], Math.min(off > 25 ? 0 : MOST[i], off / 2)) + STYLES[style][1][i])) / 10; });
  const spread = db(highest(x)) - before, ratio = spread > 15 ? 2.5 : spread > 11 ? 1.8 : 1.3, level = times(-20 - before) * 32768;
  for (let i = 0; i < x.length; i++) x[i] *= level;
  const shape = [110, 250, 3200, 8000].map((f, i) => ({ pitch: Math.log2(f), gain: tone[i], q: 0.8 }));
  x = applyEffects(x, rate, { eq: { on: true, bands: shape }, comp: { on: true, threshold: -14, ratio, attack: 25, release: 220, makeup: 0 } });
  for (let i = 0; i < x.length; i++) x[i] /= 32768;
  // Turning down peaks by much more than this is heard as squashing, so it stops there even if that leaves it quieter.
  const most = CEILING - db(highest(x)) + 9, ceiling = times(CEILING - 0.1);
  let gain = Math.min(most, aim - loudnessOf(x, rate)), made, after;
  for (let n = 0; n < 5; n++) {
    made = limit(x, times(gain), ceiling, rate);
    after = loudnessOf(made.y, rate);
    const next = Math.min(most, gain + aim - after);
    if (Math.abs(next - gain) < 0.05) break;
    gain = next;
  }
  return { x: made.y, report: { before, after, aim, peak: truePeak(made.y), tone, evened: ratio > 1.5, turned: made.turned } };
}
// An old machine. amount, from 0 to 100, is how far gone it is.
function play(x, rate, { kind, amount }) {
  const t = TAPES[kind], a = amount / 100, n = x.length, between = (clean, worn) => clean * (worn / clean) ** Math.min(1, a * 1.25);
  let power = 0;
  for (let i = 0; i < n; i++) power += x[i] * x[i];
  if (!power) return x;
  // Uneven speed: each moment is read a little early or late.
  let y = x;
  if (t.wow || t.flutter) {
    const sway = (percent, f) => percent / 100 * a * 1.6 * rate / (2 * Math.PI * f), slow = sway(t.wow, 0.55), drift = sway(t.wow * 0.5, 0.23), fast = sway(t.flutter, 7.3), turn = 2 * Math.PI / rate;
    y = new Float32Array(n);
    const off = i => slow * Math.sin(i * turn * 0.55) + drift * Math.sin(i * turn * 0.23) + fast * Math.sin(i * turn * 7.3);
    for (let i = 0, here = 0, next = 0; i < n; i++) {
      if (i % 64 === 0) { here = next; next = off(i + 64); }
      const at = Math.min(n - 1.001, Math.max(0, i + here + (next - here) * (i % 64) / 64)), j = Math.floor(at), f = at - j, p = x[j - 1] || 0, q = x[j], r = x[j + 1] || 0, s = x[j + 2] || 0;
      y[i] = q + 0.5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p)));
    }
  }
  // Hit at the same strength however loud the mix is, then brought back to the loudness it had.
  const drive = (1 + (t.drive - 1) * a) * 0.22 / Math.sqrt(power / n), lean = 0.12 * a, rest = Math.tanh(lean);
  for (let i = 0; i < n; i++) y[i] = Math.tanh(y[i] * drive + lean) - rest;
  for (const q of [0.54, 1.31]) { run(y, pass('high', between(18, t.bottom), rate, q)); run(y, pass('low', between(19000, t.top), rate, q)); }
  if (t.bump) y = applyEffects(y.map(v => v * 32768), rate, { eq: { on: true, bands: [{ pitch: Math.log2(80), gain: 0, q: 1 }, { pitch: Math.log2(95), gain: t.bump * a, q: 1 }, { pitch: 11, gain: 0, q: 1 }, { pitch: 13, gain: 0, q: 1 }] } }).map(v => v / 32768);
  let now = 0;
  for (let i = 0; i < n; i++) now += y[i] * y[i];
  const back = Math.sqrt(power / (now || 1)), hiss = times(t.hiss) * a * 2;
  let seed = 20071, low = 0, click = 0, sign = 1;
  const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const white = chance() * 2 - 1;
    low += (white - low) * 0.35;
    if (t.crackle) { if (chance() < 9 * a / rate) { click = 0.02 + chance() ** 4 * 0.11; sign = -1; } click *= 0.9; sign = -sign; }
    y[i] = y[i] * back + low * hiss + click * a * (white * 0.6 + 0.4);
  }
  return y;
}
// samples: Int16Array, the mix. Gives back the finished Int16Array, just as long, and what the mastering found and did.
export function finish(samples, rate, f) {
  let x = new Float32Array(samples.length), report = null;
  for (let i = 0; i < x.length; i++) x[i] = samples[i] / 32768;
  if (f.tape?.on && f.tape.amount) x = play(x, rate, f.tape);
  if (f.master?.on) ({ x, report } = masterIt(x, rate, f.master));
  else if (truePeak(x) > -0.1) x = limit(x, 1, times(-0.2), rate).y;
  const sound = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) sound[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  return { sound, report };
}
