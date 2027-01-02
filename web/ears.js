// Gets a recording ready for the trained chord recognizer, and turns what it says into chords. No browser APIs, so Node can test it.
// The recognizer (ChordMini) reads how loud each quarter tone is, eleven times a second, worked out exactly as it was when it was taught.
// How to do that comes with it, as a plan: the weights that gather frequencies into quarter tones, one octave at a time.
export const RATE = 22050, WINDOW = 108, GROUP = 16;
const HOP = 2048, TONES = 144, SIZE = 512, OCTAVES = 6, FRAME = HOP / RATE;

export function readPlan(bytes) {
  const at = (Kind, from, count) => new Kind(bytes.slice(from, from + count * 4)), head = at(Uint32Array, 0, 16);
  if (head[0] !== 0x5451434d || head[1] !== 1 || head[13] !== 255) throw new Error('Not a plan this can read');
  const half = at(Float32Array, 23384, 128), long = at(Float32Array, 22808, TONES);
  // Halving the rate takes a filter, and each halving is made up for in loudness.
  return { rows: at(Uint32Array, 412, TONES + 1), columns: at(Uint32Array, 992, head[14]), weights: at(Float32Array, 8264, head[14] * 2), long, filter: half.map(v => v * Math.SQRT2) };
}
function halve(samples, filter) {
  const out = new Float32Array(Math.ceil(samples.length / 2));
  for (let i = 0; i < out.length; i++) {
    let sum = samples[2 * i] * filter[0];
    for (let k = 1; k < 128; k++) sum += ((samples[2 * i - k] || 0) + (samples[2 * i + k] || 0)) * filter[k];
    out[i] = sum;
  }
  return out;
}
const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos(2 * Math.PI * i / SIZE)), sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin(2 * Math.PI * i / SIZE));
const swapped = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 1, v = i; b < SIZE; b <<= 1, v >>= 1) r = r << 1 | v & 1; return r; });
function transform(re, im) {
  for (let half = 1; half < SIZE; half <<= 1) for (let s = 0; s < SIZE; s += half * 2) for (let k = 0, step = SIZE / 2 / half; k < half; k++) {
    const a = s + k, b = a + half, c = cos[k * step], d = sin[k * step], x = re[b] * c + im[b] * d, y = im[b] * c - re[b] * d;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
// The log loudness of every quarter tone from C1, as rows of 144. samples: one channel at 22050.
export function tonesOf(samples, plan) {
  const count = 1 + Math.floor(samples.length / HOP), out = new Float32Array(count * TONES).fill(Math.log(1e-6)), re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  let sound = samples;
  for (let octave = 0, hop = HOP / 2; octave < OCTAVES; octave++, hop /= 2) {
    sound = halve(sound, plan.filter);
    for (let t = 0; t < count; t++) {
      for (let i = 0; i < SIZE; i++) { re[swapped[i]] = sound[t * hop + i - SIZE / 2] || 0; im[swapped[i]] = 0; }
      transform(re, im);
      for (let tone = 0; tone < 24; tone++) {
        let x = 0, y = 0;
        for (let i = plan.rows[octave * 24 + tone]; i < plan.rows[octave * 24 + tone + 1]; i++) { const b = plan.columns[i], p = plan.weights[2 * i], q = plan.weights[2 * i + 1]; x += re[b] * p - im[b] * q; y += re[b] * q + im[b] * p; }
        out[t * TONES + (OCTAVES - 1 - octave) * 24 + tone] = Math.log(Math.hypot(x, y) + 1e-6);
      }
    }
  }
  return out;
}

// What it can say about each of the twelve roots, in its own order. After those come two for no chord at all.
const KINDS = ['m', '', 'dim', 'aug', 'm6', '6', 'm7', 'm(maj7)', 'maj7', '7', 'dim7', 'm7b5', 'sus2', 'sus4'], CHORDS = 168, SAYS = 170;
const STEPS = { m: [0, 3, 7], '': [0, 4, 7], dim: [0, 3, 6], aug: [0, 4, 8], m6: [0, 3, 7, 9], 6: [0, 4, 7, 9], m7: [0, 3, 7, 10], 'm(maj7)': [0, 3, 7, 11], maj7: [0, 4, 7, 11], 7: [0, 4, 7, 10], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], sus2: [0, 2, 7], sus4: [0, 5, 7] };
const ALL = Array.from({ length: CHORDS }, (_, i) => { const root = Math.floor(i / 14), kind = KINDS[i % 14]; return { root, kind, notes: STEPS[kind].map(s => (root + s) % 12) }; });

// said: rows of 170, one a frame. bass: from followBass, or null. Gives back what detectChords does.
export function chordsFrom(said, count, { bass = null, change = 4 } = {}) {
  const likely = new Float32Array(count * SAYS);
  let sure = 0, sounding = 0;
  for (let t = 0; t < count; t++) {
    let top = -Infinity, sum = 0;
    for (let i = 0; i < SAYS; i++) top = Math.max(top, said[t * SAYS + i]);
    for (let i = 0; i < SAYS; i++) sum += Math.exp(said[t * SAYS + i] - top);
    for (let i = 0; i < SAYS; i++) likely[t * SAYS + i] = Math.max(-12, said[t * SAYS + i] - top - Math.log(sum));
    // A bass says what the root is, or at least a note that belongs.
    const played = bass?.find(b => b.note !== null && Math.abs(b.time - t * FRAME) < FRAME / 2)?.note ?? null;
    if (played !== null) ALL.forEach((c, i) => { likely[t * SAYS + i] += c.root === played ? 1.2 : c.notes.includes(played) ? 0.4 : 0; });
  }
  // The likeliest run of chords, where every change has to earn its place.
  let score = new Float64Array(SAYS);
  const from = [];
  for (let t = 0; t < count; t++) {
    let best = 0;
    for (let i = 1; i < SAYS; i++) if (score[i] > score[best]) best = i;
    const came = new Uint8Array(SAYS), next = new Float64Array(SAYS);
    for (let i = 0; i < SAYS; i++) { const stay = score[i] >= score[best] - change; came[i] = stay ? i : best; next[i] = (stay ? score[i] : score[best] - change) + likely[t * SAYS + i]; }
    score = next; from.push(came);
  }
  const path = new Uint8Array(count);
  for (let t = count - 1, at = score.indexOf(Math.max(...score)); t >= 0; t--) { path[t] = at; at = from[t][at]; }
  const chords = [];
  for (let start = 0, end; start < count; start = end) {
    for (end = start + 1; end < count && path[end] === path[start];) end++;
    // Nothing playing says nothing, so the chord before it carries on.
    if (path[start] >= CHORDS) continue;
    const total = new Float64Array(CHORDS), played = new Float64Array(12);
    for (let t = start; t < end; t++) { for (let i = 0; i < CHORDS; i++) total[i] += likely[t * SAYS + i] / (end - start); sure += Math.exp(Math.min(0, said[t * SAYS + path[start]] - Math.max(...said.subarray(t * SAYS, (t + 1) * SAYS)))); sounding++; }
    for (const b of bass || []) if (b.note !== null && b.time >= start * FRAME && b.time < end * FRAME) played[b.note] += b.time < (start + 8) * FRAME ? 2 : 1;
    const { root, kind } = ALL[path[start]], most = Math.max(...played), low = played.indexOf(most), under = most > 3 && most / played.reduce((a, b) => a + b) > 0.6 && low !== root ? low : null, last = chords.at(-1);
    if (last && last.root === root && last.kind === kind && last.bass === under) continue;
    const others = [...total.keys()].filter(i => i !== path[start]).sort((a, b) => total[b] - total[a]).slice(0, 5).map(i => ({ root: ALL[i].root, kind: ALL[i].kind, bass: null }));
    chords.push({ time: start < 5 ? 0 : start * FRAME, root, minor: /^m(?!aj)/.test(kind), kind, bass: under, others });
  }
  return { chords, sure: sounding ? sure / sounding : 0 };
}
