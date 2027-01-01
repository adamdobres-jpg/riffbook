// A keyboard to play on the screen, with a piano, a bass and an organ. The sounds are worked out here, so there is nothing to
// download and nobody else's recordings in anyone's song.

export const SOUNDS = {
  piano: { label: 'Piano', name: 'Piano', from: 60, low: 24, high: 96, extra: 'Sustain' },
  bass: { label: 'Bass', name: 'Bass', from: 36, low: 24, high: 60 },
  organ: { label: 'Organ', name: 'Organ', from: 60, low: 36, high: 84, extra: 'Spin' },
};
const TAU = Math.PI * 2, hertz = midi => 440 * 2 ** ((midi - 69) / 12);

// A struck or plucked string, as [sample, …]. Each overtone is a little sharper than the last, as stiff strings are, and the high
// ones die away first.
export function strike(kind, midi, rate) {
  const piano = kind === 'piano', f = hertz(midi), up = (midi - 60) / 12, stiff = (piano ? 0.00035 : 0.00008) * 2 ** up;
  const lasts = piano ? Math.min(9, 4.2 * 2 ** (-up * 0.62)) : 3.2 * 2 ** (-(midi - 36) / 30), seconds = Math.min(piano ? 6 : 4, lasts * 1.5), out = new Float32Array(Math.ceil(seconds * rate));
  // A piano's hammer hits an eighth of the way along, and a finger plucks a bass at about a fifth.
  const where = piano ? 1 / 8.3 : 1 / 5.2, most = piano ? Math.round(Math.min(26, 30 - up * 6)) : 14, strings = piano ? midi < 40 ? [0] : [-0.45, 0.5] : [0];
  let seed = midi * 7919 + 13;
  const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let n = 1; n <= most; n++) {
    const part = n * f * Math.sqrt((1 + stiff * n * n) / (1 + stiff));
    if (part > rate * 0.42 || part > 12000) break;
    // Low strings are mostly overtones. High ones are mostly the note itself.
    const size = Math.abs(Math.sin(Math.PI * n * where)) / n ** 0.55 * Math.exp(-((part / (piano ? 2600 : 900)) ** 0.85)) * (piano && part < 130 ? (part / 130) ** 0.8 : 1);
    const quick = (piano ? 0.28 : 0.35) * lasts / (1 + 0.16 * n + part / 5000), slow = quick * 3.6;
    for (const cents of strings) {
      const w = TAU * part * 2 ** (cents / 1200) / rate, turn = 2 * Math.cos(w), start = chance() * 0.6;
      let a = Math.sin(start - w), b = Math.sin(start), fast = size * 0.72 / strings.length, long = size * 0.28 / strings.length;
      const less = Math.exp(-1 / (quick * rate)), little = Math.exp(-1 / (slow * rate));
      for (let i = 0; i < out.length; i++) { out[i] += b * (fast + long); const next = turn * b - a; a = b; b = next; fast *= less; long *= little; }
    }
  }
  // The knock of the hammer, or the finger leaving the string.
  let soft = 0;
  for (let i = 0, n = rate * 0.03; i < n; i++) { soft += (chance() * 2 - 1 - soft) * (piano ? 0.16 : 0.07); out[i] += soft * (piano ? 0.5 : 0.35) * (1 - i / n) ** 3; }
  let top = 0;
  for (const v of out) top = Math.max(top, Math.abs(v));
  const rise = rate * (piano ? 0.0015 : 0.004), fall = rate * 0.25;
  for (let i = 0; i < out.length; i++) out[i] *= 0.9 / top * Math.min(1, i / rise) * Math.min(1, (out.length - i) / fall);
  return out;
}

// The organ's nine drawbars, as overtones of the note an octave down: how far each is pulled, out of 8.
const BARS = [[1, 8], [3, 7], [2, 8], [4, 5], [6, 2], [8, 2], [10, 0], [12, 0], [16, 2]];

export class Instrument {
  constructor(context) {
    Object.assign(this, { context, kind: 'piano', held: new Map(), made: new Map(), sustain: false, spin: false, a4: 440 });
    const clip = context.createWaveShaper();
    clip.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.15) / Math.tanh(1.15) * 0.97);
    this.out = clip;
    this.in = context.createGain();
    this.in.gain.value = 0.5;
    this.in.connect(clip).connect(context.destination);
    // The organ goes round a spinning speaker: a horn for the highs and a slower drum for the lows. Each comes nearer and goes
    // away again, so its sound swells and bends.
    this.cabinet = context.createGain();
    this.rotors = [['highpass', 1, 0.00042, 0.26], ['lowpass', 0.86, 0.0009, 0.14]].map(([type, pace, bend, swell]) => {
      const split = context.createBiquadFilter(), delay = context.createDelay(0.02), level = context.createGain(), turn = context.createOscillator(), bends = context.createGain(), swells = context.createGain();
      split.type = type; split.frequency.value = 800; split.Q.value = 0.5; delay.delayTime.value = 0.004; level.gain.value = 0.8; bends.gain.value = bend; swells.gain.value = swell;
      turn.frequency.value = 0.75 * pace;
      turn.connect(bends).connect(delay.delayTime); turn.connect(swells).connect(level.gain);
      this.cabinet.connect(split).connect(delay).connect(level).connect(this.in);
      turn.start();
      return { turn, pace };
    });
    const real = new Float32Array(17), imag = new Float32Array(17);
    for (const [n, pulled] of BARS) imag[n] = pulled / 8;
    this.wave = context.createPeriodicWave(real, imag, { disableNormalization: true });
  }
  // Works a note out ahead of time, so that it is there the moment it is played.
  ready(midi, kind = this.kind) {
    if (kind === 'organ') return null;
    const key = `${kind} ${midi}`;
    if (!this.made.has(key)) {
      const samples = strike(kind, midi, this.context.sampleRate), buffer = this.context.createBuffer(1, samples.length, this.context.sampleRate);
      buffer.getChannelData(0).set(samples);
      this.made.set(key, buffer);
    }
    return this.made.get(key);
  }
  // loud: 0 to 1.
  on(midi, loud = 0.8) {
    if (this.context.state !== 'running') this.context.resume();
    this.stop(midi, 0.03);
    const { context } = this, now = context.currentTime, level = context.createGain();
    let source;
    if (this.kind === 'organ') {
      source = context.createOscillator();
      source.setPeriodicWave(this.wave);
      source.frequency.value = hertz(midi - 12) * this.a4 / 440;
      level.gain.setValueAtTime(0, now); level.gain.linearRampToValueAtTime(0.13, now + 0.004);
      source.connect(level).connect(this.cabinet);
      source.start(now);
    } else {
      source = context.createBufferSource();
      source.buffer = this.ready(midi);
      source.playbackRate.value = this.a4 / 440;
      const tone = context.createBiquadFilter();
      tone.type = 'lowpass'; tone.Q.value = 0.3; tone.frequency.value = Math.min(context.sampleRate * 0.45, (this.kind === 'piano' ? 900 : 500) + hertz(midi) * 2 + loud ** 2 * (this.kind === 'piano' ? 9000 : 2600));
      level.gain.value = (this.kind === 'piano' ? 0.62 : 0.95) * (0.25 + 0.75 * loud ** 1.4);
      source.connect(tone).connect(level).connect(this.in);
      source.start(now);
    }
    const note = { source, level, kind: this.kind, down: true };
    source.onended = () => { level.disconnect(); if (this.held.get(midi) === note) this.held.delete(midi); };
    this.held.set(midi, note);
  }
  off(midi) {
    const note = this.held.get(midi);
    if (!note) return;
    note.down = false;
    if (!(this.sustain && note.kind === 'piano')) this.stop(midi);
  }
  stop(midi, over) {
    const note = this.held.get(midi), now = this.context.currentTime;
    if (!note) return;
    this.held.delete(midi);
    // A piano's top strings have no dampers, and low ones take longer to settle.
    const fade = over ?? { organ: 0.02, bass: 0.07, piano: midi > 88 ? 1.5 : 0.11 + Math.max(0, 60 - midi) * 0.004 }[note.kind];
    note.level.gain.cancelScheduledValues(now);
    note.level.gain.setTargetAtTime(0, now, fade / 3);
    note.source.stop(now + fade * 2.5);
  }
  setSustain(on) { this.sustain = on; if (!on) for (const [midi, note] of [...this.held]) if (!note.down) this.stop(midi); }
  setSpin(on) { this.spin = on; for (const { turn, pace } of this.rotors) turn.frequency.setTargetAtTime((on ? 6.7 : 0.75) * pace, this.context.currentTime, on ? 0.45 : 0.8); }
  quiet() { for (const midi of [...this.held.keys()]) this.stop(midi, 0.05); }
}

const BLACK = new Set([1, 3, 6, 8, 10]);
// The keys themselves. Lower down a key is louder, as on a real one it is easier to lean on. Sliding plays what is slid over.
export function keybed({ h, instrument }) {
  const el = h('div.keybed', { role: 'group', 'aria-label': 'Keyboard' }), fingers = new Map();
  let first = 60, whites = 0, later = 0;
  const keyAt = (x, y) => { const key = document.elementFromPoint(x, y)?.closest?.('.ivory, .ebony'); return key && el.contains(key) ? key : null; };
  const press = (key, y) => { const box = key.getBoundingClientRect(); key.classList.add('down'); instrument.on(+key.dataset.midi, 0.45 + 0.55 * Math.min(1, Math.max(0, (y - box.top) / box.height * 1.15))); };
  const lift = key => { if ([...fingers.values()].includes(key)) return; key.classList.remove('down'); instrument.off(+key.dataset.midi); };
  el.addEventListener('pointerdown', e => {
    const key = keyAt(e.clientX, e.clientY);
    e.preventDefault();
    if (e.target.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
    fingers.set(e.pointerId, key);
    if (key) press(key, e.clientY);
  });
  addEventListener('pointermove', move);
  function move(e) {
    if (!fingers.has(e.pointerId)) return;
    const was = fingers.get(e.pointerId), key = keyAt(e.clientX, e.clientY);
    if (key === was) return;
    fingers.set(e.pointerId, key);
    if (was) lift(was);
    if (key) press(key, e.clientY);
  }
  const up = e => { const key = fingers.get(e.pointerId); if (fingers.delete(e.pointerId) && key) lift(key); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  // A long press would otherwise bring up the phone's own menu.
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const build = () => {
    fingers.clear(); instrument.quiet();
    whites = Math.max(7, Math.round((el.clientWidth || innerWidth) / 43));
    const wide = 100 / whites, keys = [];
    for (let midi = first, n = 0; n < whites; midi++) {
      const dark = BLACK.has(midi % 12), name = names[midi % 12] + (Math.floor(midi / 12) - 1);
      keys.push(h(dark ? 'div.ebony' : 'div.ivory', { 'data-midi': midi, 'data-name': name, style: dark ? `left:${n * wide - wide * 0.31}%;width:${wide * 0.62}%` : `left:${n * wide}%;width:${wide}%` }, midi % 12 === 0 && h('span', {}, name)));
      if (!dark) n++;
    }
    el.replaceChildren(...keys);
    // The notes on show are worked out one at a time, between taps.
    clearTimeout(later);
    const todo = keys.map(k => +k.dataset.midi), next = () => { const midi = todo.shift(); if (midi === undefined) return; instrument.ready(midi); later = setTimeout(next, 8); };
    later = setTimeout(next, 30);
  };
  const size = new ResizeObserver(() => { if (el.clientWidth && Math.max(7, Math.round(el.clientWidth / 43)) !== whites) build(); });
  size.observe(el);
  return { el, show(from) { first = from; build(); }, get first() { return first; }, close() { clearTimeout(later); size.disconnect(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); instrument.quiet(); } };
}
