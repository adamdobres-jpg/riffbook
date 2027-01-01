// Hears the chords in a recording: plain major and minor ones, which is what most songs are strummed in.
// No browser APIs, so Node can test it.
import { decimate, makeFFT } from './music.js';

const SIZE = 4096, HOP = 1024, CHANGE = 1.1, wrap = n => ((n % 12) + 12) % 12;
const SHAPES = [false, true].flatMap(minor => [...Array(12).keys()].map(root => ({ root, minor, notes: [root, wrap(root + (minor ? 3 : 4)), wrap(root + 7)] })));
const IN_MAJOR = [[0, false], [2, true], [4, true], [5, false], [7, false], [9, true]];

// key: { tonic, minor } or null, which leans it towards chords that belong. Gives back { chords: [{ time, root, minor }], sure: 0 to 1 }.
export function detectChords(input, sampleRate, key = null) {
  const [samples, rate] = decimate(input, sampleRate, 11025), fft = makeFFT(SIZE), frames = [];
  let east = 0, north = 0, loudest = 0;
  for (let start = 0; start + SIZE <= samples.length; start += HOP) {
    const mags = fft(samples, start), peaks = [];
    let loud = 0;
    for (let bin = Math.ceil(70 * SIZE / rate); bin < 1400 * SIZE / rate; bin++) {
      const l = mags[bin - 1], m = mags[bin], r = mags[bin + 1];
      if (!(m > l && m >= r)) continue;
      let value = m;
      for (const overtone of [3, 5]) { const from = Math.round(bin / overtone); if (from > 20) value -= Math.max(mags[from - 1], mags[from], mags[from + 1]) / overtone; }
      if (value <= 0) continue;
      const pitch = 69 + 12 * Math.log2((bin + 0.5 * (l - r) / (l - 2 * m + r)) * rate / SIZE / 440);
      peaks.push([pitch, value]);
      loud += value;
      // Guitars are seldom tuned to exactly 440, so how far off this one is gets worked out from all its notes.
      if (pitch > 50) { east += value * Math.cos(2 * Math.PI * pitch); north += value * Math.sin(2 * Math.PI * pitch); }
    }
    loudest = Math.max(loudest, loud);
    frames.push({ time: (start + SIZE / 2) / rate, peaks, loud });
  }
  if (!frames.length || !loudest) return { chords: [], sure: 0 };
  const off = Math.atan2(north, east) / (2 * Math.PI), home = key && wrap(key.minor ? key.tonic + 3 : key.tonic);
  const belongs = SHAPES.map(s => key && (IN_MAJOR.some(([step, minor]) => wrap(home + step) === s.root && minor === s.minor) || (key.minor && !s.minor && s.root === wrap(key.tonic + 7))) ? 0.05 : 0);
  const fits = frames.map(({ peaks, loud }) => {
    // Silence says nothing, so the chord before it carries on.
    if (loud < loudest * 0.02) return null;
    const notes = new Float64Array(12), low = new Float64Array(12);
    for (const [pitch, value] of peaks) { const pc = wrap(Math.round(pitch - off)), size = Math.sqrt(value); notes[pc] += size; if (pitch < 55) low[pc] += size; }
    const long = Math.hypot(...notes) || 1, deep = Math.max(...low) || 1;
    return SHAPES.map((s, i) => s.notes.reduce((n, pc) => n + notes[pc], 0) / long / Math.sqrt(3) + 0.08 * low[s.root] / deep + belongs[i]);
  });
  // The likeliest run of chords, where every change has to earn its place.
  let score = new Float64Array(24);
  const from = fits.map(fit => {
    let best = 0;
    for (let i = 1; i < 24; i++) if (score[i] > score[best]) best = i;
    const came = new Uint8Array(24), next = new Float64Array(24);
    for (let i = 0; i < 24; i++) { const stay = score[i] >= score[best] - CHANGE; came[i] = stay ? i : best; next[i] = (stay ? score[i] : score[best] - CHANGE) + (fit ? fit[i] : 0); }
    score = next;
    return came;
  });
  let at = score.indexOf(Math.max(...score)), sum = 0, count = 0;
  const path = Array(frames.length);
  for (let i = frames.length - 1; i >= 0; i--) { path[i] = at; if (fits[i]) { sum += fits[i][at]; count++; } at = from[i][at]; }
  // Strings that are still ringing hide a new chord at first. It really began with the strum, where the sound jumped up.
  const strummed = i => {
    let top = i, most = 0;
    for (let k = Math.max(1, i - 5); k <= Math.min(frames.length - 1, i + 2); k++) { const rise = (frames[k].loud - frames[k - 1].loud) * (1 - Math.abs(k - i) * 0.17); if (rise > most) { most = rise; top = k; } }
    return frames[top].time;
  };
  const chords = [], first = fits.findIndex(Boolean);
  path.forEach((shape, i) => { if (i >= first && (i === first || shape !== path[i - 1])) chords.push({ time: i === first ? (i < 4 ? 0 : frames[i].time) : strummed(i), root: SHAPES[shape].root, minor: SHAPES[shape].minor }); });
  return { chords, sure: count ? sum / count : 0 };
}
