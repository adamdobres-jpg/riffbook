// Getting a sung track ready to be written down, and making sense of what comes back. No browser APIs, so Node can test it.
// Everything here works on one channel of sound at 16000 samples a second, which is what the recognizer listens to.
export const RATE = 16000;
const HOP = 320, FRAME = HOP / RATE;

function loudnessOf(samples) {
  return Float32Array.from({ length: Math.floor(samples.length / HOP) }, (_, f) => { let sum = 0; for (let i = f * HOP; i < (f + 1) * HOP; i++) sum += samples[i] ** 2; return Math.sqrt(sum / HOP); });
}
// Where somebody is singing, as [{ from, to }] in seconds. Silence is left out because recognizers imagine words in it.
export function phrases(samples) {
  const loud = loudnessOf(samples), sorted = [...loud].sort((a, b) => a - b), top = sorted[Math.floor(sorted.length * 0.95)] || 0, floor = sorted[Math.floor(sorted.length * 0.1)] || 0;
  if (top < 0.001) return [];
  const over = Math.max(top * 0.07, Math.min(floor * 2.5, top * 0.3)), found = [];
  loud.forEach((level, f) => { if (level < over) return; const last = found.at(-1), at = f * FRAME; if (last && at - last.to < 0.35) last.to = at + FRAME; else found.push({ from: at, to: at + FRAME }); });
  return found.filter(p => p.to - p.from >= 0.12);
}
// The phrases gathered into pieces short enough to be listened to in one go, broken where there is the most quiet.
export function pieces(samples, longest = 24) {
  const loud = loudnessOf(samples), out = [];
  for (let { from, to } of phrases(samples)) {
    while (to - from > longest) {
      let cut = Math.floor((from + longest * 0.7) / FRAME);
      for (let f = cut; f < (from + longest) / FRAME; f++) if (loud[f] < loud[cut]) cut = f;
      out.push({ from, to: cut * FRAME }); from = cut * FRAME;
    }
    const last = out.at(-1);
    if (last && to - last.from <= longest && from - last.to < 3) last.to = to; else out.push({ from, to });
  }
  const end = samples.length / RATE;
  return out.map((p, i) => ({ from: Math.max(out[i - 1]?.to ?? 0, p.from - 0.25), to: Math.min(out[i + 1]?.from ?? end, p.to + 0.25) }));
}

// The shape of the sound in each frame, in 18 broad bands: enough to tell one vowel from another, whatever the note.
const SIZE = 512, BANDS = 18;
function shapes(samples) {
  const cos = new Float32Array(SIZE / 2), sin = new Float32Array(SIZE / 2), re = new Float32Array(SIZE), im = new Float32Array(SIZE), count = Math.max(0, Math.floor((samples.length - SIZE) / HOP) + 1), out = [];
  for (let i = 0; i < SIZE / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / SIZE); sin[i] = Math.sin(2 * Math.PI * i / SIZE); }
  const edge = b => Math.round((700 * (10 ** ((150 + b * 145) / 2595) - 1)) / RATE * SIZE) + 1;
  for (let f = 0; f < count; f++) {
    for (let i = 0; i < SIZE; i++) { let r = 0; for (let b = 1, v = i; b < SIZE; b <<= 1, v >>= 1) r = r << 1 | v & 1; re[r] = samples[f * HOP + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE)); im[r] = 0; }
    for (let half = 1; half < SIZE; half <<= 1) for (let s = 0; s < SIZE; s += half * 2) for (let k = 0; k < half; k++) {
      const w = k * SIZE / 2 / half, a = s + k, b = a + half, x = re[b] * cos[w] + im[b] * sin[w], y = im[b] * cos[w] - re[b] * sin[w];
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
    const bands = Array.from({ length: BANDS }, (_, b) => { let sum = 1e-7; const from = edge(b), to = Math.max(from + 1, edge(b + 1)); for (let i = from; i < to; i++) sum += re[i] ** 2 + im[i] ** 2; return Math.log10(sum / (to - from)); });
    const middle = bands.reduce((a, b) => a + b) / BANDS;
    out.push(bands.map(b => b - middle));
  }
  return out;
}
const apart = (a, b) => Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0) / a.length);
// A held note goes on long after its word is clear, and sounds like nothing anybody would say. This takes the middle out of each one.
// Gives back { samples, back }, where back(time) turns a time in the shorter sound into the time it was really sung.
export function shorten(samples, { keep = 0.45, held = 0.65, same = 0.5 } = {}) {
  const shape = shapes(samples), loud = loudnessOf(samples), top = Math.max(...loud.length ? loud : [0]), cuts = [];
  for (let f = 0; f < shape.length;) {
    if (loud[f] < top * 0.05) { f++; continue; }
    let to = f + 1, mean = [...shape[f]];
    while (to < shape.length && loud[to] >= top * 0.05 && apart(shape[to], mean) < same) { mean = mean.map((v, i) => v * 0.9 + shape[to][i] * 0.1); to++; }
    if ((to - f) * FRAME >= held) { const spare = (to - f) * FRAME - keep; cuts.push({ from: f * FRAME + keep * 0.6, to: f * FRAME + keep * 0.6 + spare }); f = to; } else f++;
  }
  if (!cuts.length) return { samples, back: t => t };
  const fade = Math.round(0.02 * RATE), out = new Float32Array(samples.length - cuts.reduce((n, c) => n + Math.round(c.to * RATE) - Math.round(c.from * RATE), 0)), joins = [];
  let read = 0, write = 0;
  for (const cut of [...cuts, { from: samples.length / RATE, to: samples.length / RATE }]) {
    const from = Math.round(cut.from * RATE), to = Math.round(cut.to * RATE);
    out.set(samples.subarray(read, from), write);
    write += from - read;
    // The join is blended, so that it doesn't click.
    if (to > from) { for (let i = 1; i <= fade && write - i >= 0; i++) out[write - i] = out[write - i] * (i / fade) + samples[to - i] * (1 - i / fade); joins.push({ at: write / RATE, more: cut.to - cut.from }); }
    read = to;
  }
  return { samples: out, back: t => joins.reduce((sum, j) => t > j.at ? sum + j.more : sum, t) };
}

// What the recognizer said, as [{ word, time, end }]. Noises it describes, such as [Music], are not words.
export function tidy(chunks, { from = 0, to = Infinity, back = t => t } = {}) {
  const out = [], text = chunks.map(c => c.text).join('');
  if (/^\W*(thank you|thanks for watching|you|bye)\W*$/i.test(text) && chunks.length < 4 && to - from < 1.2) return out;
  let inside = false;
  for (const { text, timestamp: [start, stop] } of chunks) {
    const word = text.replace(/[♪♫]|^\s*[.…-]+/g, '').replace(/(\p{L})\1{3,}/gu, '$1').trim();
    if (/^[[(*]/.test(word)) inside = true;
    const skip = inside;
    if (/[\])*][.,!?]?$/.test(word)) inside = false;
    if (skip || !/[\p{L}\p{N}]/u.test(word) || start == null) continue;
    const time = Math.min(to, Math.max(out.at(-1)?.time ?? from, from + back(start)));
    out.push({ word, time, end: Math.min(to, Math.max(time + 0.05, from + back(stop ?? start + 0.3))) });
  }
  // Stuck, and saying one thing over and over faster than anyone could sing it.
  return out.filter((w, i) => !(i >= 6 && w.time - out[i - 6].time < 0.3));
}
// A word lasts for as long as its note does: until the singing stops, or the next word begins.
export function hold(words, sung) {
  return words.map((w, i) => {
    const next = words[i + 1]?.time ?? Infinity, phrase = sung.find(p => w.time >= p.from - 0.15 && w.time < p.to);
    return { ...w, end: Math.min(next, Math.max(w.end, phrase ? phrase.to : w.end)) };
  });
}
