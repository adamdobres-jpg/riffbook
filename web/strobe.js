// A strobe tuner. It follows the phase of the sound against a perfect note, as the old spinning-disc
// tuners did, so the stripes stand still only when the string is truly in tune.
import { detectPitch, readNote } from './music.js';
import { FINISHES, plate, rounded, shades } from './tape.js';

export const A4_RANGE = [415, 528];
const TAU = Math.PI * 2, LONG = 8192;

export class Strobe {
  constructor(a4 = 440, sampleRate = 48000) { Object.assign(this, { a4, sampleRate, sound: new Float32Array(LONG), filled: 0, turns: 0, drift: 0, cents: 0, target: null, quiet: 0, seen: 0 }); }

  // samples: the newest sound. frame: when it began, counted in samples.
  hear(samples, frame) {
    this.sound.copyWithin(0, samples.length);
    this.sound.set(samples, LONG - samples.length);
    this.filled = Math.min(LONG, this.filled + samples.length);
    const end = frame + samples.length, rough = detectPitch(this.sound.subarray(LONG - 4096), this.sampleRate);
    if (!rough) { if ((this.quiet += samples.length) > this.sampleRate * 0.7) this.target = null; this.last = null; return; }
    this.quiet = 0;
    // Stay with a note until the string is clearly nearer to another.
    const near = readNote(rough, this.a4), pitch = rough * 2 ** (-near.cents / 1200);
    if (!this.target || this.a4 !== this.target.a4 || Math.abs(1200 * Math.log2(rough / this.target.pitch)) > 60) {
      this.target = { name: near.name, octave: near.octave, pitch, a4: this.a4 };
      this.last = null;
      this.cents = near.cents;
      this.drift = rough - pitch;
    }
    const want = this.target.pitch;
    if (this.filled < LONG) return;
    // How far through its cycle the sound is, compared with a perfect note running since time began.
    let re = 0, im = 0;
    const first = end - LONG, step = TAU * want / this.sampleRate, start = (first * want / this.sampleRate % 1) * TAU;
    for (let i = 0; i < LONG; i++) { const s = this.sound[i] * (0.5 - 0.5 * Math.cos(TAU * i / LONG)), a = start + step * i; re += s * Math.cos(a); im -= s * Math.sin(a); }
    const phase = Math.atan2(im, re) / TAU;
    if (this.last) {
      const time = (end - this.last.end) / this.sampleRate, guess = (rough - want) * time;
      // Phase alone can't tell one whole turn from the next. The rough pitch settles which it was.
      const moved = phase - this.last.phase, turned = moved + Math.round(guess - moved), drift = turned / time;
      this.drift += (drift - this.drift) * 0.35;
      this.cents = 1200 * Math.log2((want + this.drift) / want);
    }
    this.last = { phase, end };
  }

  // What to show at this moment. turns: how far the stripes have moved, in cycles of the note.
  now() {
    const time = performance.now(), gap = Math.min(0.1, (time - this.seen) / 1000);
    this.seen = time;
    if (this.target) this.turns += this.drift * gap;
    return { note: this.target, cents: this.cents, drift: this.drift, turns: this.turns };
  }
}

const W = 360, H = 300, X = 180, Y = 142, OUTER = 118, INNER = 45, RINGS = 5;

function lamp(c, x, y, color, lit) {
  if (lit) { c.shadowColor = color; c.shadowBlur = 16; }
  c.fillStyle = shades(c.createRadialGradient(x - 3, y - 3, 0.5, x, y, 9), lit ? ['#ffffff', color, color] : ['#b9ada0', '#4c4038', '#251d18']);
  c.beginPath(); c.arc(x, y, 8, 0, TAU); c.fill();
  c.shadowColor = 'transparent'; c.shadowBlur = 0;
  c.strokeStyle = shades(c.createLinearGradient(x, y - 10, x, y + 10), ['#ffffff', '#5d6263']); c.lineWidth = 2.4;
  c.beginPath(); c.arc(x, y, 9.4, 0, TAU); c.stroke();
}
function still(c, f) {
  plate(c, f, W, H);
  // A chrome ring round the window.
  c.shadowColor = '#000a'; c.shadowBlur = 10; c.shadowOffsetY = 4;
  c.fillStyle = shades(c.createConicGradient ? c.createConicGradient(-0.7, X, Y) : c.createLinearGradient(60, 20, 300, 260), ['#ffffff', '#8d9395', '#e4e7e8', '#6d7375', '#f4f6f6', '#878d8f', '#dfe2e3', '#737a7c', '#ffffff']);
  c.beginPath(); c.arc(X, Y, OUTER + 9, 0, TAU); c.fill();
  c.shadowColor = 'transparent'; c.shadowBlur = c.shadowOffsetY = 0;
  c.fillStyle = '#0b0605'; c.beginPath(); c.arc(X, Y, OUTER + 2, 0, TAU); c.fill();
  c.fillStyle = f.ink; c.textAlign = 'center'; c.font = '700 11px Jost, Futura, sans-serif';
  c.fillText('FLAT', 38, 262); c.fillText('SHARP', 322, 262);
  c.font = '400 19px Yellowtail, cursive'; c.fillText('Stroboscope', X, 288);
}

// The strobe in miniature, lit up, for the button that opens it.
export function strobeArt() {
  const el = document.createElement('span'), ring = (r, w, n) => { const part = 2 * Math.PI * r / n / 2; return `<circle r="${r}" fill="none" stroke="#1c0a04" stroke-width="${w}" stroke-dasharray="${part} ${part}"/>`; };
  el.className = 'minidisc'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="-24 -24 48 48"><circle r="23" fill="#d5d9da" stroke="#5d6162"/><circle r="20.5" fill="#ff7a26" stroke="#1c0a04"/>
    <g class="turning">${ring(17.6, 5, 16)}${ring(12.2, 4.6, 8)}</g><circle r="14.9" fill="none" stroke="#1c0a04" stroke-width=".8"/>
    <circle r="9.6" fill="#f6ecd2" stroke="#1c0a04"/><text y="4.6" text-anchor="middle" style="font:700 13px Georgia,serif" fill="#2a2018">A</text>
    <path d="M-18-6A19 19 0 0 1 2-19Q-9-15-18-6z" fill="#fff" fill-opacity=".45"/></svg>`;
  return el;
}

export function strobeFace(finish) {
  const el = document.createElement('canvas'), under = document.createElement('canvas'), f = FINISHES[finish] || FINISHES.cream;
  el.className = 'strobe';
  el.setAttribute('aria-hidden', 'true');
  let glow = 0, idle = 0;
  el.show = ({ note, cents, drift, turns }) => {
    if (!el.clientWidth) return;
    const scale = el.clientWidth / W * Math.min(3, devicePixelRatio || 1), c = el.getContext('2d');
    if (el.width !== Math.round(W * scale)) {
      for (const canvas of [el, under]) { canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale); }
      const s = under.getContext('2d'); s.scale(scale, scale); still(s, f);
    }
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(under, 0, 0); c.setTransform(scale, 0, 0, scale, 0, 0);
    glow += ((note ? 1 : 0) - glow) * 0.12;
    // The disc, lit from behind by a neon lamp.
    c.fillStyle = shades(c.createRadialGradient(X, Y, INNER, X, Y, OUTER), [`rgba(255,150,60,${0.16 + glow * 0.84})`, `rgba(255,104,28,${0.13 + glow * 0.8})`, `rgba(190,52,10,${0.12 + glow * 0.7})`]);
    c.beginPath(); c.arc(X, Y, OUTER, 0, TAU); c.fill();
    // Each ring has twice the stripes of the one inside it. Stripes passing too quickly to see blur into a grey.
    const wide = (OUTER - INNER) / RINGS;
    idle += 0.004;
    for (let k = 0; k < RINGS; k++) {
      const count = 6 * 2 ** k, r = INNER + wide * (k + 0.5), speed = Math.abs(drift) * 2 ** k, sharp = note ? 1 / (1 + (speed / 9) ** 2) : 0.55;
      const angle = (note ? turns / 6 * TAU : idle) - Math.PI / 2, half = TAU / count / 4;
      c.lineWidth = wide - 1.6;
      c.strokeStyle = `rgba(14,5,2,${0.5 * (1 - sharp)})`; c.beginPath(); c.arc(X, Y, r, 0, TAU); c.stroke();
      c.strokeStyle = `rgba(14,5,2,${0.94 * sharp})`; c.beginPath();
      for (let i = 0; i < count; i++) { const a = angle + i * TAU / count; c.moveTo(X + Math.cos(a - half) * r, Y + Math.sin(a - half) * r); c.arc(X, Y, r, a - half, a + half); }
      c.stroke();
    }
    c.strokeStyle = '#0b0605'; c.lineWidth = 1.6;
    for (let k = 0; k <= RINGS; k++) { c.beginPath(); c.arc(X, Y, INNER + wide * k, 0, TAU); c.stroke(); }
    // Shade at the rim, then the glass.
    c.fillStyle = shades(c.createRadialGradient(X, Y + 4, OUTER * 0.72, X, Y, OUTER + 1), ['#0000', '#0002', '#000b']);
    c.beginPath(); c.arc(X, Y, OUTER, 0, TAU); c.fill();
    c.save(); c.beginPath(); c.arc(X, Y, OUTER, 0, TAU); c.clip();
    c.fillStyle = shades(c.createLinearGradient(X - 80, Y - 110, X + 10, Y + 10), ['#fff6', '#fff1', '#fff0']);
    c.beginPath(); c.ellipse(X - 26, Y - 62, 96, 56, -0.45, 0, TAU); c.fill(); c.restore();
    // The note, on an enamel plate in the middle.
    const good = note && Math.abs(cents) < 2;
    c.shadowColor = good ? '#7dff6a' : '#000c'; c.shadowBlur = good ? 22 : 8;
    c.fillStyle = shades(c.createRadialGradient(X - 12, Y - 16, 3, X, Y, INNER), ['#fffaf0', '#f1e6cc', '#cfc09a']);
    c.beginPath(); c.arc(X, Y, INNER - 3, 0, TAU); c.fill();
    c.shadowColor = 'transparent'; c.shadowBlur = 0;
    c.strokeStyle = '#6d5a35'; c.lineWidth = 1; c.beginPath(); c.arc(X, Y, INNER - 7, 0, TAU); c.stroke();
    c.fillStyle = good ? '#1f6b12' : '#2a2018'; c.textAlign = 'center';
    if (note) {
      const letter = note.name[0], sign = note.name.slice(1);
      c.font = '700 44px Georgia, serif'; c.fillText(letter, X - (sign ? 8 : 0), Y + 15);
      c.font = '700 20px Georgia, serif'; if (sign) c.fillText(sign, X + 18, Y - 3);
      c.font = '600 12px Georgia, serif'; c.fillText(note.octave, X + (sign ? 19 : 22), Y + 19);
    } else { c.font = '400 24px Yellowtail, cursive'; c.fillText('Play', X - 1, Y + 8); }
    lamp(c, 38, 238, '#ff5a2c', !!note && cents <= -2);
    lamp(c, 322, 238, '#ff5a2c', !!note && cents >= 2);
    lamp(c, 38, 40, '#4fe03c', good); lamp(c, 322, 40, '#4fe03c', good);
  };
  return el;
}
