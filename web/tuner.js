// A needle tuner. It hears one string at a time and says how far it is from the nearest note.
import { noteName, readNote } from './music.js';
import { FINISHES, plate, rounded, shades } from './tape.js';

export const A4_RANGE = [415, 528];
const TAU = Math.PI * 2, LONG = 8192, HARMONICS = 4, LOWEST = 27, HIGHEST = 1400;
const between = (a, b) => 1200 * Math.log2(a / b);
// Strings from the lowest up, as they sound without a capo.
export const TUNINGS = {
  any: ['Any note', 'Goes to the nearest note'],
  standard: ['Standard', 'E A D G B E', [40, 45, 50, 55, 59, 64]],
  dropd: ['Drop D', 'D A D G B E', [38, 45, 50, 55, 59, 64]],
  dadgad: ['DADGAD', 'D A D G A D', [38, 45, 50, 55, 57, 62]],
  openg: ['Open G', 'D G D G B D', [38, 43, 50, 55, 59, 62]],
  opend: ['Open D', 'D A D F♯ A D', [38, 45, 50, 54, 57, 62]],
  opene: ['Open E', 'E B E G♯ B E', [40, 47, 52, 56, 59, 64]],
  half: ['Half step down', 'E♭ A♭ D♭ G♭ B♭ E♭', [39, 44, 49, 54, 58, 63]],
  whole: ['Whole step down', 'D G C F A D', [38, 43, 48, 53, 57, 62]],
  bass: ['Bass', 'E A D G', [28, 33, 38, 43]],
  ukulele: ['Ukulele', 'G C E A', [67, 60, 64, 69]],
};
const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];

// How loud each frequency is, in steps of sampleRate / LONG.
const SWAP = Uint16Array.from({ length: LONG }, (_, i) => { let r = 0; for (let b = 1; b < LONG; b <<= 1) { r = r << 1 | (i & b ? 1 : 0); } return r; });
const WINDOW = Float32Array.from({ length: LONG }, (_, i) => 0.5 - 0.5 * Math.cos(TAU * i / LONG));
const COS = Float32Array.from({ length: LONG / 2 }, (_, i) => Math.cos(TAU * i / LONG)), SIN = Float32Array.from({ length: LONG / 2 }, (_, i) => -Math.sin(TAU * i / LONG));
function spectrum(sound) {
  const re = new Float32Array(LONG), im = new Float32Array(LONG), out = new Float32Array(LONG / 2);
  for (let i = 0; i < LONG; i++) re[SWAP[i]] = sound[i] * WINDOW[i];
  for (let size = 2; size <= LONG; size *= 2) for (let half = size / 2, skip = LONG / size, at = 0; at < LONG; at += size) for (let j = 0; j < half; j++) {
    const a = at + j, b = a + half, c = COS[j * skip], s = SIN[j * skip], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.hypot(re[i], im[i]) * 4 / LONG;
  return out;
}
// The note being played, to within a few cents, or null. A string sounds at its own pitch and at 2, 3, 4… times that, so this looks
// for the pitch that best accounts for everything loud. Another string ringing quietly, hum and hiss don't add up like that.
export function findPitch(sound, sampleRate) {
  const loud = spectrum(sound), bin = sampleRate / LONG, top = Math.min(loud.length - 2, Math.ceil(5000 / bin)), low = Math.max(3, Math.floor(LOWEST / bin));
  const hiss = [...loud.subarray(low, top)].sort((a, b) => a - b)[(top - low) >> 1];
  let most = 0;
  for (let i = low; i < top; i++) most = Math.max(most, loud[i]);
  if (most < 1.5e-4 || most < hiss * 12) return null;
  const peaks = [];
  for (let i = low; i < top; i++) if (loud[i] > loud[i - 1] && loud[i] >= loud[i + 1] && loud[i] > hiss * 5 && loud[i] > most * 0.03) {
    const l = Math.log(loud[i - 1] + 1e-12), m = Math.log(loud[i] + 1e-12), r = Math.log(loud[i + 1] + 1e-12);
    peaks.push({ hz: (i + 0.5 * (l - r) / (l - 2 * m + r)) * bin, loud: Math.sqrt(loud[i]) });
  }
  const all = peaks.reduce((n, p) => n + p.loud, 0);
  let best = null;
  for (const peak of [...peaks].sort((a, b) => b.loud - a.loud).slice(0, 6)) for (let part = 1; part <= 6; part++) {
    const hz = peak.hz / part;
    if (hz < LOWEST || hz > HIGHEST) continue;
    let heard = 0, last = 0, count = 0, sum = 0, weight = 0;
    for (let k = 1; k <= 12; k++) {
      let match = null;
      for (const p of peaks) if (Math.abs(p.hz - hz * k) < Math.max(bin * 0.6, hz * k * 0.012) && (!match || p.loud > match.loud)) match = p;
      if (!match) continue;
      heard += match.loud; last = k; count++;
      if (k <= 5) { const w = match.loud ** 2 * k; sum += match.hz / k * w; weight += w; }
    }
    const score = heard / all * (1 - 0.75 * (last - count) / last);
    if (weight && (!best || score > best.score + 0.01)) best = { hz: sum / weight, score };
  }
  return best && best.score > 0.4 ? best.hz : null;
}

export class Tuner {
  constructor(a4 = 440, sampleRate = 48000) { Object.assign(this, { a4, sampleRate, sound: new Float32Array(LONG), filled: 0, recent: [], steps: [], cents: 0, target: null, strings: null, quiet: 0, last: null, begun: null }); }

  // Only these notes are wanted, as [midi, …]. null: any note will do.
  aim(strings, flats = false) { this.strings = strings; this.flats = flats; this.target = null; this.last = null; this.recent = []; }
  nearest(hz) {
    const any = readNote(hz, this.a4);
    if (!this.strings) return any;
    const exact = any.midi + any.cents / 100, midi = this.strings.reduce((a, b) => Math.abs(b - exact) < Math.abs(a - exact) ? b : a);
    return { name: noteName(midi, this.flats), octave: Math.floor(midi / 12) - 1, midi, cents: (exact - midi) * 100 };
  }
  // samples: the newest sound. frame: when it began, counted in samples.
  hear(samples, frame) {
    this.sound.copyWithin(0, samples.length);
    this.sound.set(samples, LONG - samples.length);
    this.filled = Math.min(LONG, this.filled + samples.length);
    const rough = this.filled < LONG ? null : findPitch(this.sound, this.sampleRate);
    if (!rough) {
      this.last = null; this.recent = [];
      if ((this.quiet += samples.length) > this.sampleRate * 0.8) this.target = null;
      return;
    }
    this.quiet = 0;
    this.recent = [...this.recent, rough].slice(-4);
    // One odd reading, as when a string is first struck or another rings along, never changes the note. Several alike do.
    const tail = this.recent.slice(this.target ? -4 : -2), steady = tail.length === (this.target ? 4 : 2) && tail.every(p => Math.abs(between(p, rough)) < 40);
    const near = this.nearest(rough), stray = Math.abs(between(rough, this.target?.pitch || rough));
    if (!this.target || this.a4 !== this.target.a4 || (stray > 60 && near.midi !== this.target.midi)) {
      if (!steady && !(this.target && this.a4 !== this.target.a4)) { this.last = null; return; }
      const near = this.nearest(middle(tail));
      this.target = { midi: near.midi, name: near.name, octave: near.octave, pitch: this.a4 * 2 ** ((near.midi - 69) / 12), a4: this.a4 };
      this.last = null; this.steps = [near.cents]; this.cents = near.cents;
    }
    // Nearer to another string: that is the one being played, and the note is about to change.
    if (stray > 60 && near.midi !== this.target.midi) { this.last = null; return; }
    // A long way off, as a string being wound up to its note can be. Close enough will do until it is nearer.
    if (stray > 60) { this.last = null; this.steps = [between(rough, this.target.pitch)]; this.cents = this.steps[0]; return; }
    // How far through its cycle each overtone is, compared with a perfect note's. What changes from one moment to the next is the
    // error, and that is far finer than the pitch itself can be measured. A phone hardly hears a low string's own note, so the
    // overtones are asked too, the loudest counting most.
    const want = this.target.pitch, end = frame + samples.length, now = { end, parts: [] };
    for (let k = 1; k <= HARMONICS && want * k < this.sampleRate * 0.45; k++) {
      const turns = want * k / this.sampleRate, start = (end - LONG) * turns % 1 * TAU, step = TAU * turns;
      let re = 0, im = 0;
      for (let i = 0; i < LONG; i++) { const s = this.sound[i] * (0.5 - 0.5 * Math.cos(TAU * i / LONG)), a = start + step * i; re += s * Math.cos(a); im -= s * Math.sin(a); }
      now.parts.push({ phase: Math.atan2(im, re) / TAU, loud: re * re + im * im });
    }
    if (this.last) {
      const time = (end - this.last.end) / this.sampleRate;
      let sum = 0, weight = 0;
      now.parts.forEach((part, i) => {
        // Phase can't tell one whole turn from the next. The rough pitch settles which it was.
        const k = i + 1, moved = part.phase - this.last.parts[i].phase, guess = (rough - want) * k * time, turned = moved + Math.round(guess - moved), loud = Math.min(part.loud, this.last.parts[i].loud);
        sum += turned / time / k * loud; weight += loud;
      });
      if (weight > 0) {
        this.steps = [...this.steps, between(want + sum / weight, want)].slice(-5);
        this.cents += (middle(this.steps) - this.cents) * 0.45;
      }
    }
    this.last = now;
  }
  now() { return { note: this.target, cents: this.cents }; }
}

export const SIGNS = { '#': '♯', b: '♭' };
// Close enough to stop turning the peg.
export const IN_TUNE = 3;
const W = 360, H = 300, X = 180, PIVOT = 222, REACH = 158, WIDE = 0.72;
const DIAL = { x: 20, y: 20, w: 320, h: 158 }, LAMPS = [62, 298], LAMP = 238;

function still(c, f) {
  plate(c, f, W, H);
  // A black surround for the dial, sunk into the metal.
  c.shadowColor = '#fff8'; c.shadowOffsetY = 1.5;
  c.fillStyle = '#17100c'; rounded(c, DIAL.x - 7, DIAL.y - 7, DIAL.w + 14, DIAL.h + 14, 15); c.fill();
  c.shadowColor = 'transparent'; c.shadowOffsetY = 0;
  for (const x of LAMPS) {
    c.fillStyle = shades(c.createLinearGradient(x, LAMP - 28, x, LAMP + 28), ['#ffffff', '#8d9395', '#4f5557']);
    c.beginPath(); c.arc(x, LAMP, 27, 0, TAU); c.fill();
    c.fillStyle = '#1a0d06'; c.beginPath(); c.arc(x, LAMP, 22.5, 0, TAU); c.fill();
  }
  c.fillStyle = f.ink; c.textAlign = 'center'; c.font = '700 10.5px Jost, Futura, sans-serif';
  c.fillText('FLAT', LAMPS[0], 284); c.fillText('SHARP', LAMPS[1], 284);
}
// A domed amber lamp. lit: 0 to 1.
function lamp(c, x, lit) {
  // Light spilling over the metal.
  c.globalAlpha = lit;
  c.fillStyle = shades(c.createRadialGradient(x, LAMP, 16, x, LAMP, 62), ['rgba(255,140,40,.7)', 'rgba(255,140,40,.26)', 'rgba(255,140,40,0)']);
  c.beginPath(); c.arc(x, LAMP, 62, 0, TAU); c.fill();
  c.globalAlpha = 1;
  c.fillStyle = shades(c.createRadialGradient(x - 5, LAMP - 7, 1, x, LAMP, 22), ['#8a5a34', '#5b3016', '#2a1408']);
  c.beginPath(); c.arc(x, LAMP, 21, 0, TAU); c.fill();
  if (lit > 0.01) {
    c.globalAlpha = lit;
    c.fillStyle = shades(c.createRadialGradient(x, LAMP, 2, x, LAMP, 22), ['#ffe9b8', '#ffb650', '#ec7a1c']);
    c.beginPath(); c.arc(x, LAMP, 21, 0, TAU); c.fill();
    c.globalAlpha = 1;
  }
  c.fillStyle = '#fff5'; c.beginPath(); c.ellipse(x - 6, LAMP - 10, 7, 4, -0.5, 0, TAU); c.fill();
}

// The dial swings left when the string is flat and right when it is sharp, and the lamp on that side glows. In tune, both do.
export function tunerFace(finish) {
  const el = document.createElement('canvas'), under = document.createElement('canvas'), f = FINISHES[finish] || FINISHES.cream;
  el.className = 'needle';
  el.setAttribute('aria-hidden', 'true');
  let at = -58, glow = 0, left = 0, right = 0, seen = 0, shown = null, fade = 0;
  el.show = ({ note, cents }) => {
    if (!el.clientWidth) return;
    const scale = el.clientWidth / W * Math.min(3, devicePixelRatio || 1), c = el.getContext('2d'), time = performance.now(), gap = Math.min(0.1, (time - seen) / 1000);
    seen = time;
    if (el.width !== Math.round(W * scale)) {
      for (const canvas of [el, under]) { canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale); }
      const s = under.getContext('2d'); s.scale(scale, scale); still(s, f);
    }
    const ease = (from, to, time) => from + (to - from) * (1 - Math.exp(-gap / time)), off = Math.abs(cents), good = !!note && off < IN_TUNE, strong = Math.min(1, 0.45 + off / 30);
    at = ease(at, note ? Math.max(-54, Math.min(54, cents)) : -58, note ? 0.09 : 0.35);
    glow = ease(glow, note ? 1 : 0.35, 0.3);
    left = ease(left, !note ? 0 : good ? 1 : cents < 0 ? strong : 0, 0.18); right = ease(right, !note ? 0 : good ? 1 : cents > 0 ? strong : 0, 0.18);
    fade = ease(fade, note ? 1 : 0, 0.15);
    if (note) shown = note;
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(under, 0, 0); c.setTransform(scale, 0, 0, scale, 0, 0);

    c.save(); rounded(c, DIAL.x, DIAL.y, DIAL.w, DIAL.h, 9); c.clip();
    c.fillStyle = '#8f7a55'; c.fillRect(DIAL.x, DIAL.y, DIAL.w, DIAL.h);
    c.globalAlpha = glow;
    c.fillStyle = shades(c.createRadialGradient(X, DIAL.y + DIAL.h + 10, 20, X, DIAL.y + DIAL.h - 20, 220), ['#fff3cf', '#fbe0a4', '#e9b968', '#b87a36']);
    c.fillRect(DIAL.x, DIAL.y, DIAL.w, DIAL.h); c.globalAlpha = 1;
    const put = (v, r) => { const a = v / 50 * WIDE - Math.PI / 2; return [X + Math.cos(a) * r, PIVOT + Math.sin(a) * r]; };
    // Where the needle belongs.
    c.strokeStyle = good ? '#e8891f' : '#c9782c88'; c.lineWidth = 11;
    c.beginPath(); c.arc(X, PIVOT, REACH + 6, -Math.PI / 2 - 4 / 50 * WIDE, -Math.PI / 2 + 4 / 50 * WIDE); c.stroke();
    c.strokeStyle = c.fillStyle = '#33241a'; c.lineWidth = 1.6;
    c.beginPath(); c.arc(X, PIVOT, REACH, -Math.PI / 2 - WIDE, -Math.PI / 2 + WIDE); c.stroke();
    c.textAlign = 'center'; c.font = '600 12px Jost, Futura, sans-serif';
    for (let v = -50; v <= 50; v += 5) {
      const big = v % 10 === 0; c.lineWidth = v === 0 ? 3 : big ? 1.8 : 1;
      c.beginPath(); c.moveTo(...put(v, REACH)); c.lineTo(...put(v, REACH + (big ? 12 : 7))); c.stroke();
      if (v && v % 20 === 0) { const [x, y] = put(v, REACH + 17); c.fillText(Math.abs(v), x, y); }
    }
    c.globalAlpha = 0.75; c.font = '400 20px Yellowtail, cursive'; c.fillText('Songreel', X, 128); c.globalAlpha = 1;
    c.strokeStyle = '#a3261a'; c.lineWidth = 2.4; c.lineCap = 'round'; c.shadowColor = '#0006'; c.shadowBlur = 4; c.shadowOffsetX = 3; c.shadowOffsetY = 3;
    c.beginPath(); c.moveTo(...put(at, 20)); c.lineTo(...put(at, REACH + 4)); c.stroke();
    c.shadowColor = 'transparent'; c.shadowBlur = c.shadowOffsetX = c.shadowOffsetY = 0; c.lineCap = 'butt';
    c.fillStyle = shades(c.createLinearGradient(0, DIAL.y, 0, DIAL.y + 34), ['#0007', '#0000']); c.fillRect(DIAL.x, DIAL.y, DIAL.w, 34);
    c.fillStyle = shades(c.createLinearGradient(40, DIAL.y, 200, 200), ['#fff4', '#fff1', '#fff0']);
    c.beginPath(); c.moveTo(DIAL.x, DIAL.y); c.lineTo(200, DIAL.y); c.lineTo(110, 200); c.lineTo(DIAL.x, 200); c.fill();
    c.restore();

    lamp(c, LAMPS[0], left); lamp(c, LAMPS[1], right);
    c.fillStyle = f.ink; c.textAlign = 'center'; c.globalAlpha = fade;
    if (shown && fade > 0.02) {
      const sign = shown.name.slice(1);
      c.font = '700 74px Georgia, serif'; c.fillText(shown.name[0], X - (sign ? 10 : 0), 264);
      if (sign) { c.font = '700 32px Georgia, serif'; c.fillText(SIGNS[sign] || sign, X + 32, 236); }
      c.font = '600 17px Georgia, serif'; c.fillText(shown.octave, X + (sign ? 32 : 38), 268);
    }
    c.globalAlpha = 1 - fade; if (fade < 0.98) { c.font = '400 29px Yellowtail, cursive'; c.fillText('Play a string', X, 248); }
    c.globalAlpha = 1;
  };
  return el;
}
