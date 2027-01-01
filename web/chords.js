// Hears the chords in a recording. First come the changes, by following plain major and minor chords, which everything else leans
// on. Then each stretch is listened to as a whole, to tell what kind of chord it is and what else it might be called.
// No browser APIs, so Node can test it.
import { decimate, detectPitch, makeFFT } from './music.js';
import { stepsOf } from './harmony.js';

const SIZE = 4096, HOP = 1024, CHANGE = 1.1, wrap = n => ((n % 12) + 12) % 12;
const SHAPES = [false, true].flatMap(minor => [...Array(12).keys()].map(root => ({ root, minor, notes: [root, wrap(root + (minor ? 3 : 4)), wrap(root + 7)] })));
const IN_MAJOR = [[0, false], [2, true], [4, true], [5, false], [7, false], [9, true]];

// The kinds worth listening for. Rarer ones are a tap away, since guessing at them does more harm than good.
// cost: how much better than a plainer chord each has to fit.
const HEARD = Object.entries({ '': 0, m: 0, 5: 0.02, 7: 0.01, m7: 0.01, maj7: 0.01, sus2: 0.02, sus4: 0.02, add9: 0.02, 'm(add9)': 0.03, 6: 0.03, m6: 0.03, '7sus4': 0.03, 9: 0.025, maj9: 0.025, m9: 0.025, '6/9': 0.04, '7b9': 0.04, '7#9': 0.04, 'm(maj7)': 0.04, dim: 0.02, dim7: 0.02, m7b5: 0.015, aug: 0.03 })
  .flatMap(([kind, cost]) => [...Array(12).keys()].map(root => ({ root, kind, cost, notes: [...new Set(stepsOf(kind).map(s => wrap(root + s)))] })));
const SCALE = [0, 2, 4, 5, 7, 9, 11];

// What a bass is playing, as [{ time, note: 0-11 or null }]. One note at a time is far easier to be sure of than a whole chord.
const STEP = 1024;
export function followBass(input, sampleRate) {
  const [samples, rate] = decimate(input, sampleRate, 11025), heard = [];
  let loudest = 0, east = 0, north = 0;
  for (let start = 0; start + STEP <= samples.length; start += STEP) {
    const piece = samples.subarray(start, start + STEP);
    let power = 0;
    for (const v of piece) power += v * v;
    loudest = Math.max(loudest, power);
    heard.push({ time: (start + STEP / 2) / rate, power, piece });
  }
  for (const h of heard) {
    const hertz = h.power > loudest * 0.004 ? detectPitch(h.piece, rate, 30, 400) : null;
    h.pitch = hertz && 69 + 12 * Math.log2(hertz / 440);
    if (h.pitch) { east += Math.cos(2 * Math.PI * h.pitch); north += Math.sin(2 * Math.PI * h.pitch); }
  }
  const off = Math.atan2(north, east) / (2 * Math.PI);
  return heard.map(({ time, pitch }) => ({ time, note: pitch ? wrap(Math.round(pitch - off)) : null }));
}

// key: { tonic, minor } or null, which leans it towards chords that belong. bass: from followBass, with its times on the same clock.
// Gives back { chords: [{ time, root, minor, kind, bass, others: [{ root, kind, bass }] }], sure: 0 to 1 }, likeliest others first.
export function detectChords(input, sampleRate, key = null, bass = null) {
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
  const under = frames.map(({ time }) => { const at = bass ? Math.round(time * 11025 / STEP - 0.5) : -1; return bass?.slice(Math.max(0, at - 1), at + 2).find(b => b.note !== null && Math.abs(b.time - time) < 0.2)?.note ?? null; });
  const sounds = [], fits = frames.map(({ peaks, loud }, n) => {
    // Silence says nothing, so the chord before it carries on.
    if (loud < loudest * 0.02) return null;
    const notes = new Float64Array(12), low = new Float64Array(12);
    for (const [pitch, value] of peaks) { const pc = wrap(Math.round(pitch - off)), size = Math.sqrt(value); notes[pc] += size; if (pitch < 55) low[pc] += size; }
    const long = Math.hypot(...notes) || 1, deep = Math.max(...low) || 1, top = peaks.reduce((n, [, value]) => Math.max(n, value), 0);
    // The lowest string that is really sounding, which more often than not is the root.
    const lowest = peaks.find(([pitch, value]) => pitch < 57 && value > top * 0.2), deepest = lowest ? [wrap(Math.round(lowest[0] - off)), lowest[0]] : null;
    sounds[n] = { notes: notes.map(v => v / long), low: low.map(v => v / deep), deepest };
    return SHAPES.map((s, i) => (under[n] === null ? 0 : under[n] === s.root ? 0.12 : s.notes.includes(under[n]) ? 0.05 : 0) + s.notes.reduce((n, pc) => n + notes[pc], 0) / long / Math.sqrt(3) + 0.08 * low[s.root] / deep + belongs[i]);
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
  const first = fits.findIndex(Boolean), starts = [];
  path.forEach((shape, i) => { if (i >= first && (i === first || shape !== path[i - 1])) starts.push(i); });
  const scale = key && new Set(SCALE.map(step => wrap(home + step)));
  // One stretch of sound, as the chords that fit it, best first.
  const name = (from, to) => {
    const notes = new Float64Array(12), low = new Float64Array(12), played = new Float64Array(12);
    const floor = new Float64Array(12);
    let bassed = 0, bottom = Infinity, floored = 0;
    for (let i = from; i < to; i++) if (sounds[i]?.deepest) bottom = Math.min(bottom, sounds[i].deepest[1]);
    for (let i = from; i < to; i++) {
      // The strum itself is a blur of old strings and new ones.
      if (sounds[i] && (i >= from + 3 || to - from < 8)) for (let pc = 0; pc < 12; pc++) { notes[pc] += sounds[i].notes[pc]; low[pc] += sounds[i].low[pc]; }
      // While picking, the thumb leaves gaps, so only what comes near the bottom counts.
      if (sounds[i]?.deepest && sounds[i].deepest[1] < bottom + 5) { floor[sounds[i].deepest[0]]++; floored++; }
      // A bass player says what the chord is on the first beat, and may wander after that.
      if (under[i] !== null) { const weight = i < from + 8 ? 2 : 1; played[under[i]] += weight; bassed += weight; }
    }
    const long = Math.hypot(...notes) || 1, deep = Math.max(...low) || 1, main = bassed > 3 ? played.indexOf(Math.max(...played)) : -1, firm = main >= 0 && played[main] / bassed > 0.6;
    const ranked = HEARD.map(s => ({ ...s, score: s.notes.reduce((n, pc) => n + notes[pc], 0) / long / Math.sqrt(s.notes.length) - s.cost + 0.05 * low[s.root] / deep
      + (bassed > 3 ? 0.14 * played[s.root] / bassed : floored ? 0.08 * floor[s.root] / floored : 0) + (scale && s.notes.every(pc => scale.has(pc)) ? 0.02 : 0) })).sort((a, b) => b.score - a.score);
    return ranked.map(({ root, kind, notes, score }) => ({ root, kind, notes, bass: firm && main !== root ? main : null, score }));
  };
  // A chord that only changes its colour, as Dsus4 does on its way to D, was one chord as far as the changes go. Looks for where it turned.
  const turns = (from, to) => {
    if (to - from < 16) return [from];
    const whole = name(from, to)[0], scoreOf = (ranked, c) => ranked.find(r => r.root === c.root && r.kind === c.kind).score;
    let best = null;
    for (let i = from + 8; i <= to - 8; i += 2) {
      const [a, b] = [name(from, i), name(i, to)], gain = a[0].score - scoreOf(a, whole) + b[0].score - scoreOf(b, whole);
      // A picked chord is only its first few notes to begin with. That isn't another chord, unless it goes on for a while.
      const growing = a[0].notes.every(pc => b[0].notes.includes(pc)) && (a[0].kind === '5' || i - from < 15);
      if (a[0].root === b[0].root && a[0].kind !== b[0].kind && !growing && gain > 0.07 && gain > (best?.gain ?? 0)) best = { at: i, gain };
    }
    return best ? [...turns(from, best.at), ...turns(best.at, to)] : [from];
  };
  const parts = starts.flatMap((i, k) => turns(i, starts[k + 1] ?? frames.length));
  const chords = [];
  parts.forEach((i, k) => {
    const [best, ...rest] = name(i, parts[k + 1] ?? frames.length), last = chords.at(-1);
    if (last && last.root === best.root && last.kind === best.kind && last.bass === best.bass) return;
    chords.push({ time: i === first ? (i < 4 ? 0 : frames[i].time) : strummed(i), root: best.root, minor: /^m(?!aj)/.test(best.kind), kind: best.kind, bass: best.bass,
      others: rest.filter(r => best.score - r.score < 0.16).slice(0, 5).map(({ root, kind, bass }) => ({ root, kind, bass })) });
  });
  return { chords, sure: count ? sum / count : 0 };
}
