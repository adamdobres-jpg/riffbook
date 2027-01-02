// Chords, keys, lyrics and listening. The same rules as RiffCore in the iPhone app. No browser APIs, so Node can test it.

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const wrap = n => ((n % 12) + 12) % 12;
export const noteName = (n, flats = false) => (flats ? FLATS : SHARPS)[wrap(n)];

// A key is { tonic: 0-11, minor: bool }.
export const prefersFlats = key => [5, 10, 3, 8, 1].includes(key.minor ? wrap(key.tonic + 3) : key.tonic);
export const keyName = key => noteName(key.tonic, prefersFlats(key)) + (key.minor ? 'm' : '');
export const shiftKey = (key, by) => key && { tonic: wrap(key.tonic + by), minor: key.minor };
export const ALL_KEYS = [false, true].flatMap(minor => [...Array(12).keys()].map(tonic => ({ tonic, minor })));

export function commonChords(key) {
  const shape = key.minor
    ? [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [7, ''], [8, ''], [10, '']]
    : [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [9, 'm'], [10, '']];
  return shape.map(([step, quality]) =>
    noteName(key.tonic + step, prefersFlats(key) || (!key.minor && step === 10)) + quality);
}

const CHORD = /^([A-G])([#b♯♭]?)((?:maj|min|dim|aug|sus|add|alt|m|M|\+|-|°|ø|Δ|\(|\)|,|\/9|#|b|\d)*)(?:\/([A-G])([#b♯♭]?))?$/;
const BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (letter, sign) => wrap(BASE[letter] + (/[#♯]/.test(sign) ? 1 : /[b♭]/.test(sign) ? -1 : 0));

// Null for anything that isn't a chord, which is how [Bridge] is told from [B].
export function parseChord(text) {
  const m = CHORD.exec(text);
  return m && { root: pitch(m[1], m[2]), quality: m[3], bass: m[4] ? pitch(m[4], m[5]) : null };
}
export function shiftChord(text, by, flats) {
  const c = parseChord(text);
  if (!c) return text;
  return noteName(c.root + by, flats) + c.quality + (c.bass === null ? '' : '/' + noteName(c.bass + by, flats));
}

// Lines are { heading }, { blank } or { segments: [{ chord, text }] }.
export function parseLyrics(source) {
  return source.split('\n').map(raw => {
    const line = raw.trim();
    if (!line) return { blank: true };
    const heading = /^\[([^[\]]+)\]$/.exec(line);
    if (heading && !parseChord(heading[1])) return { heading: heading[1] };
    const segments = [];
    let chord = null, text = '';
    const flush = () => { if (chord || text) segments.push({ chord, text }); chord = null; text = ''; };
    for (const part of line.split(/(\[[^[\]]*\])/)) {
      const inner = part.startsWith('[') && part.endsWith(']') ? part.slice(1, -1) : '';
      if (parseChord(inner)) { flush(); chord = inner; } else text += part;
    }
    flush();
    return { segments };
  });
}
export const shiftLyrics = (source, by, flats) =>
  source.replace(/\[([^[\]]*)\]/g, (whole, inner) => parseChord(inner) ? `[${shiftChord(inner, by, flats)}]` : whole);

export function transposeSong(song, by) {
  const key = shiftKey(song.key, by);
  const flats = key ? prefersFlats(shiftKey(key, -(song.capo || 0))) : by < 0;
  // What each chord might also have been, which moves along with it.
  const maybe = song.maybe && Object.fromEntries(Object.entries(song.maybe).map(([name, others]) => [shiftChord(name, by, flats), others.map(o => shiftChord(o, by, flats))]));
  return { ...song, key, lyrics: shiftLyrics(song.lyrics, by, flats), ...(maybe && { maybe }) };
}

// ---- Listening ----

export function makeFFT(size) {
  const cos = new Float32Array(size / 2), sin = new Float32Array(size / 2), window = new Float32Array(size);
  for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / size); sin[i] = -Math.sin(2 * Math.PI * i / size); }
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
  return (samples, start) => {
    const re = new Float32Array(size), im = new Float32Array(size), out = new Float32Array(size / 2);
    for (let i = 0; i < size && start + i < samples.length; i++) re[i] = samples[start + i] * window[i];
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const half = len / 2, stride = size / len;
      for (let block = 0; block < size; block += len) for (let k = 0; k < half; k++) {
        const wr = cos[k * stride], wi = sin[k * stride], a = block + k, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    for (let i = 0; i < size / 2; i++) out[i] = Math.hypot(re[i], im[i]);
    return out;
  };
}

export function decimate(samples, from, target) {
  const factor = Math.max(1, Math.floor(from / target));
  if (factor === 1) return [samples, from];
  const out = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += samples[i * factor + j];
    out[i] = sum / factor;
  }
  return [out, from / factor];
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function correlation(a, b) {
  const mean = v => v.reduce((x, y) => x + y) / v.length, ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  a.forEach((x, i) => { ab += (x - ma) * (b[i] - mb); aa += (x - ma) ** 2; bb += (b[i] - mb) ** 2; });
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export function detectKey(input, sampleRate) {
  const [samples, rate] = decimate(input, sampleRate, 11025), size = 4096, fft = makeFFT(size);
  if (samples.length < rate * 2) return null;
  const bins = [];
  for (let bin = 1; bin < size / 2 - 1; bin++) {
    const f = bin * rate / size;
    if (f > 100 && f < 2000) bins.push([bin, wrap(Math.round(69 + 12 * Math.log2(f / 440)))]);
  }
  const chroma = Array(12).fill(0);
  for (let start = 0; start + size <= samples.length; start += size / 2) {
    const mags = fft(samples, start), frame = Array(12).fill(0);
    if (Math.max(...mags) <= 0.5) continue;
    for (const [bin, pc] of bins) {
      if (!(mags[bin] > mags[bin - 1] && mags[bin] >= mags[bin + 1])) continue;
      let value = mags[bin];
      // A string's 3rd and 5th overtones sound a fifth and a third above it. Left in, they make C major look like E minor.
      for (const overtone of [3, 5]) {
        const from = Math.round(bin / overtone);
        if (from > 6) value -= Math.max(mags[from - 1], mags[from], mags[from + 1]) / overtone;
      }
      if (value > 0) frame[pc] += Math.sqrt(value);
    }
    const peak = Math.max(...frame);
    if (peak > 0) frame.forEach((v, i) => { chroma[i] += v / peak; });
  }
  if (!chroma.some(Boolean)) return null;
  let best = null, bestScore = 0.55;
  for (const key of ALL_KEYS) {
    const score = correlation(chroma.map((_, i) => chroma[wrap(i + key.tonic)]), key.minor ? MINOR : MAJOR);
    if (score > bestScore) { best = key; bestScore = score; }
  }
  return best;
}

export function detectTempo(input, sampleRate) {
  const [samples, rate] = decimate(input, sampleRate, 11025), size = 512, hop = 128, fft = makeFFT(size), fps = rate / hop;
  if (samples.length < rate * 5) return null;
  let previous = new Float32Array(size / 2);
  const flux = [];
  for (let start = 0; start + size <= samples.length; start += hop) {
    const now = fft(samples, start).map(v => Math.log1p(10 * v));
    let rise = 0;
    for (let i = 0; i < now.length; i++) rise += Math.max(0, now[i] - previous[i]);
    flux.push(rise);
    previous = now;
  }
  const radius = Math.floor(fps / 4), sums = [0];
  for (const v of flux) sums.push(sums[sums.length - 1] + v);
  const onsets = Float64Array.from(flux, (v, i) => {
    const lo = Math.max(0, i - radius), hi = Math.min(flux.length, i + radius + 1);
    return Math.max(0, v - (sums[hi] - sums[lo]) / (hi - lo));
  });
  const similarity = lag => {
    if (lag >= onsets.length) return 0;
    let sum = 0;
    for (let i = 0; i < onsets.length - lag; i++) sum += onsets[i] * onsets[i + lag];
    return sum / (onsets.length - lag);
  };
  const energy = similarity(0);
  if (!(energy > 0)) return null;
  let lag = 0, best = -1;
  for (let l = Math.floor(fps * 60 / 200); l <= Math.ceil(fps * 60 / 55); l++) {
    const octaves = Math.log2(60 * fps / l / 110), score = similarity(l) * Math.exp(-0.5 * octaves ** 2 / 0.64);
    if (score > best) { best = score; lag = l; }
  }
  if (similarity(lag) / energy <= 0.15) return null;
  let period = lag;
  for (const multiple of [1, 2, 4, 8, 16]) {
    const centre = Math.round(period * multiple);
    if (centre + 3 >= onsets.length / 2) break;
    let at = centre;
    for (let l = centre - 2; l <= centre + 2; l++) if (similarity(l) > similarity(at)) at = l;
    const l = similarity(at - 1), m = similarity(at), r = similarity(at + 1), bend = l - 2 * m + r;
    if (m <= energy * 0.1) break;
    period = (at + (bend < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / bend)) : 0)) / multiple;
  }
  return Math.round(60 * fps / period * 10) / 10;
}

// YIN: one note at a time, from a bass's low B upwards.
export function detectPitch(samples, sampleRate, lowest = 30, highest = 1400) {
  const maxLag = Math.floor(sampleRate / lowest), minLag = Math.max(2, Math.floor(sampleRate / highest));
  const width = samples.length - maxLag - 1;
  if (width < maxLag / 2) return null;
  let power = 0;
  for (const s of samples) power += s * s;
  if (power / samples.length <= 1e-7) return null;
  const diff = new Float32Array(maxLag + 1), norm = new Float32Array(maxLag + 1).fill(1);
  let running = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < width; i++) { const d = samples[i] - samples[i + lag]; sum += d * d; }
    diff[lag] = sum;
    running += sum;
    norm[lag] = running > 0 ? sum * lag / running : 1;
  }
  let lag = minLag;
  while (lag < maxLag && norm[lag] > 0.15) lag++;
  if (lag >= maxLag) return null;
  while (lag + 1 < maxLag && norm[lag + 1] < norm[lag]) lag++;
  const l = diff[lag - 1], m = diff[lag], r = diff[lag + 1], bend = l - 2 * m + r;
  return sampleRate / (lag + (bend > 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / bend)) : 0));
}
export function readNote(frequency, a4 = 440) {
  const exact = 69 + 12 * Math.log2(frequency / a4), midi = Math.round(exact);
  return { name: noteName(midi), octave: Math.floor(midi / 12) - 1, midi, cents: (exact - midi) * 100 };
}

// ---- Time and levels ----

export function spans(take) {
  const sorted = [...take.marks].sort((a, b) => a.time - b.time);
  return sorted.map((mark, i) => ({ ...mark, start: Math.min(mark.time, take.duration), end: Math.min(sorted[i + 1]?.time ?? take.duration, take.duration) }))
    .filter(s => s.end > s.start);
}
export function resample(peaks, count) {
  if (!peaks.length) return [];
  return Array.from({ length: count }, (_, i) => {
    const lo = Math.floor(i * peaks.length / count), hi = Math.max(lo + 1, Math.floor((i + 1) * peaks.length / count));
    return Math.max(...peaks.slice(lo, hi));
  });
}
export function nextTitle(takes, songId) {
  const word = songId ? 'Take' : 'Idea';
  const used = takes.filter(t => (t.songId || null) === (songId || null)).map(t => new RegExp(`^${word} (\\d+)$`).exec(t.title)).filter(Boolean);
  return `${word} ${Math.max(0, ...used.map(m => +m[1])) + 1}`;
}
// sides: 2 when the samples go left, right, left, right.
export function wavHeader(byteLength, sampleRate, sides = 1) {
  const v = new DataView(new ArrayBuffer(44)), text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + byteLength, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, sides, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2 * sides, true); v.setUint16(32, 2 * sides, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, byteLength, true);
  return v.buffer;
}
export function toInt16(floats) {
  const out = new Int16Array(floats.length);
  for (let i = 0; i < floats.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, floats[i])) * 32767);
  return out;
}

// Adds layers to a take. Each track is { samples, sampleRate, offset (seconds), volume }, with samples up to 32767.
// seconds: where to stop, if a track runs on past it. The last moment is faded, so that it does not click.
// A fade-out at the end of a song: how much is left of the sound, with so many seconds to go. It falls away evenly to the ear.
export const fadeAt = (left, seconds) => left >= seconds ? 1 : Math.max(0, left / seconds) ** 2;
// The same on the last part of a finished sound. Gives back the two parts, and leaves the sound itself as it was.
export function fadeOut(sound, sides, rate, seconds) {
  const frames = sound.length / sides, from = Math.max(0, frames - Math.round(seconds * rate)) * sides, tail = sound.slice(from);
  for (let i = 0; i < tail.length; i++) tail[i] = Math.round(tail[i] * fadeAt((tail.length / sides - 1 - Math.floor(i / sides)) / rate, seconds));
  return [sound.subarray(0, from), tail];
}
export const mix = (tracks, sampleRate, seconds) => toInt16(blend(tracks, sampleRate, seconds));
// The same in stereo. Each track may have a pan, from -100 (left) to 100 (right). In the middle it is as loud on each side
// as it would be in mono, and it keeps the same power as it moves across.
export const stereoMix = (tracks, sampleRate, seconds) => weave([Math.cos, Math.sin].map(side => toInt16(blend(tracks.map(t => ({ ...t, volume: t.volume * Math.SQRT2 * Math.max(0, side(((t.pan || 0) / 100 + 1) * Math.PI / 4)) })), sampleRate, seconds))));
// Two sides to one list of left, right, left, right, and back.
export function weave([left, right]) { const out = new Int16Array(left.length * 2); for (let i = 0; i < left.length; i++) { out[2 * i] = left[i]; out[2 * i + 1] = right[i]; } return out; }
export const unweave = (samples, sides) => sides === 1 ? [samples] : [0, 1].map(side => { const out = new Int16Array(samples.length / 2); for (let i = 0; i < out.length; i++) out[i] = samples[2 * i + side]; return out; });
export function toMono(samples, sides) { if (sides === 1) return samples; const out = new Int16Array(samples.length / 2); for (let i = 0; i < out.length; i++) out[i] = (samples[2 * i] + samples[2 * i + 1]) / 2; return out; }
function blend(tracks, sampleRate, seconds = Infinity) {
  const whole = Math.max(0, ...tracks.map(t => Math.floor((t.offset + t.samples.length / t.sampleRate) * sampleRate))), stop = Math.floor(seconds * sampleRate), length = Math.min(whole, stop), sum = new Float32Array(length);
  for (const { samples, sampleRate: rate, offset, volume } of tracks) {
    if (!volume) continue;
    const step = rate / sampleRate, first = Math.round(offset * sampleRate);
    for (let i = Math.max(0, first); i < length; i++) {
      const at = (i - first) * step, n = Math.floor(at);
      if (n >= samples.length) break;
      const a = samples[n], b = samples[n + 1] ?? a;
      sum[i] += (a + (b - a) * (at - n)) / 32768 * volume;
    }
  }
  const fade = whole > length + 1 ? Math.min(length, Math.round(sampleRate * 0.06)) : 0;
  for (let i = 1; i <= fade; i++) sum[length - i] *= i / fade;
  // Leaves normal levels alone and rounds off only what would clip.
  for (let i = 0; i < length; i++) {
    const size = Math.abs(sum[i]);
    if (size > 0.85) { const over = (size - 0.85) / 0.15; sum[i] = Math.sign(sum[i]) * (0.85 + 0.15 * over / (1 + over)); }
  }
  return sum;
}

// Turns a recording up. Normal levels are only multiplied; a rare peak past the top is rounded off.
export const louder = (v, gain) => { v *= gain; const size = Math.abs(v); if (size <= 0.9) return v; const over = (size - 0.9) / 0.1; return Math.sign(v) * (0.9 + 0.09 * over / (1 + over)); };
// An uncompressed zip, for backups. files: [{ name, data: Uint8Array }]
export function zip(files) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = data => { let c = 0xFFFFFFFF; for (const b of data) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const parts = [], directory = [];
  let offset = 0;
  for (const { name, data } of files) {
    const label = new TextEncoder().encode(name), sum = crc(data);
    const shared = v => { v.setUint16(2, 0x800, true); v.setUint16(6, 0, true); v.setUint16(8, 0x21, true); v.setUint32(10, sum, true); v.setUint32(14, data.length, true); v.setUint32(18, data.length, true); v.setUint16(22, label.length, true); };
    const local = new Uint8Array(30), central = new Uint8Array(46);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true); shared(new DataView(local.buffer, 4)); local[4] = 20;
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); shared(new DataView(central.buffer, 6)); central[6] = 20;
    c.setUint32(42, offset, true);
    parts.push(local, label, data); directory.push(central, label);
    offset += 30 + label.length + data.length;
  }
  const size = directory.reduce((n, p) => n + p.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return [...parts, ...directory, new Uint8Array(end.buffer)];
}
