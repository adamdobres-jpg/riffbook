// A keyboard to play on the screen, with a piano, an electric piano, a bass and an organ.

export const SOUNDS = {
  piano: { label: 'Piano', name: 'Piano', from: 60, low: 24, high: 96, extra: 'Sustain' },
  electric: { label: 'E-Piano', name: 'Electric piano', from: 60, low: 24, high: 96, extra: 'Sustain' },
  bass: { label: 'Bass', name: 'Bass', from: 36, low: 24, high: 60 },
  organ: { label: 'Organ', name: 'Organ', from: 60, low: 36, high: 84, extra: 'Spin' },
};
const TAU = Math.PI * 2, hertz = midi => 440 * 2 ** ((midi - 69) / 12);

// A hammer on a tine: nearly a plain note, with a bell far above it that is gone in a moment.
function tine(midi, rate) {
  const f = hertz(midi), lasts = Math.min(5, 2.6 * 2 ** ((60 - midi) / 24)), out = new Float32Array(Math.ceil(Math.min(6, lasts * 1.5) * rate)), rise = rate * 0.002, fall = rate * 0.25;
  const parts = [[1, 1, lasts * 0.5], [2, 0.34, lasts * 0.3], [3, 0.1, lasts * 0.2], [7.1, 0.12, 0.09]].filter(([n]) => n * f < rate * 0.42);
  for (let i = 0; i < out.length; i++) { let v = 0; for (const [n, size, time] of parts) v += Math.sin(TAU * f * n * i / rate) * size * Math.exp(-i / rate / time); out[i] = v * 0.56 * Math.min(1, i / rise) * Math.min(1, (out.length - 1 - i) / fall); }
  return out;
}
// A struck or plucked string, as [sample, …]. Each overtone is a little sharper than the last, as stiff strings are, and the high
// ones die away first.
export function strike(kind, midi, rate) {
  if (kind === 'electric') return tine(midi, rate);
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

// Real recordings: a Yamaha concert grand, a 1977 electric piano with tines, and a hollow-bodied electric bass with its tone rolled down, each played softly, firmly and hard. See sounds/CREDITS.txt. They
// are fetched the first time the instrument is opened and kept for offline. Until they are here, the sounds above stand in.
export const TAPES = { piano: Array.from({ length: 30 }, (_, i) => 21 + i * 3), electric: [29, 35, 40, 45, 50, 55, 59, 62, 65, 71, 76, 81, 86, 91, 96], bass: Array.from({ length: 21 }, (_, i) => 24 + i * 2) };
// A new set of recordings goes in a new folder, as phones hold on to the old ones.
export const FOLDERS = { piano: 'piano', electric: 'electric', bass: 'hollow' };
// The ends of a real piano are tuned wide, which would rub against a guitar. This brings them most of the way in, in cents.
const TRUE = { piano: { 21: 17, 24: 16, 27: 9, 30: 5, 36: 5, 39: 5, 90: -7, 93: -7, 96: -15, 99: -11, 102: -21, 105: -31, 108: -90 }, electric: {}, bass: {} };
const nearest = (list, midi) => list.reduce((best, n) => Math.abs(n - midi) < Math.abs(best - midi) ? n : best);
const touchOf = loud => loud < 0.62 ? 0 : loud < 0.86 ? 1 : 2;

// The organ works as a Hammond does. Ninety-one wheels never stop turning, and a key only joins nine of them to the wire, each
// through a contact of its own. That is where its click comes from, and why notes that share a wheel blend. Each drawbar: how far
// it sounds from the key, what is printed on it, and its colour.
const BARS = [[-12, '16', 'brown'], [7, '5⅓', 'brown'], [0, '8', 'white'], [12, '4', 'white'], [19, '2⅔', 'black'], [24, '2', 'white'], [28, '1⅗', 'black'], [31, '1⅓', 'black'], [36, '1', 'white']];
// How far each is pulled to begin with, out of 8.
export const PULLED = [8, 8, 8, 4, 2, 0, 0, 0, 3];
// Every step is 3 dB.
const strength = pulled => pulled ? 0.05 * 10 ** ((pulled - 8) * 3 / 20) : 0;
const LOW = 24, HIGH = 114;
// The gears are not quite in tune, which is part of the sound.
const GEARS = [85 / 104, 71 / 82, 67 / 73, 105 / 108, 103 / 100, 84 / 77, 74 / 64, 98 / 80, 96 / 74, 88 / 64, 67 / 46, 108 / 70];
const wheelHertz = midi => 40 * GEARS[midi % 12] * 2 ** (Math.floor(midi / 12) - 2);

// How far the valve's curve reaches, and how hard it is driven with the knob all the way down.
const REACH = 24, DRIVEN = 2.1;
export const tubeAt = amount => ({ driven: 10 ** (amount * 28 / 20), level: 10 ** (-12 * (1 - (1 - amount) ** 2.2) / 20), low: 38 + amount * 70 });

class Organ {
  constructor(context, out) {
    Object.assign(this, { context, wheels: new Map(), a4: 440, playing: 0, bars: [...PULLED], sounding: new Set() });
    const gain = v => { const g = context.createGain(); g.gain.value = v; return g; };
    const filter = (type, hz, q = 0.707, db = 0) => { const f = context.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = db; return f; };
    const turn = hz => { const o = context.createOscillator(); o.frequency.value = hz; o.start(); return o; };
    const chain = (...nodes) => { nodes.reduce((a, b) => (a.connect(b), b)); return nodes.at(-1); };
    this.in = gain(1);
    // The chorus: the sound beside a copy of itself whose pitch wavers.
    const scan = context.createDelay(0.01), wire = gain(1);
    scan.delayTime.value = 0.0012;
    chain(turn(6.9), gain(0.00042), scan.delayTime);
    chain(this.in, gain(0.62), wire); chain(this.in, scan, gain(0.5), wire);
    // The valve amplifier, which grows warmer as more is played, and growls once it is driven hard. setTube sets how hard.
    const valve = context.createWaveShaper(), bias = 0.16, drive = this.drive = gain(DRIVEN / REACH), makeUp = this.makeUp = gain(1), tight = this.tight = filter('highpass', 38);
    valve.curve = Float32Array.from({ length: 8193 }, (_, i) => { const x = (i / 4096 - 1) * REACH; return (Math.tanh(x + bias) - Math.tanh(bias)) * 0.8; });
    valve.oversample = '4x';
    const amp = chain(wire, tight, drive, valve, makeUp, filter('highpass', 30), filter('peaking', 190, 0.8, 2), filter('lowpass', 6200, 0.6));
    // The spinning speaker: a horn for the highs, a drum for the lows. As each comes round it is nearer, so louder, brighter and a
    // touch sharp, then falls away. The horn is also heard off the back wall, half a turn behind.
    const mouth = gain(1), horn = turn(0.8), drum = turn(0.68);
    const high = chain(amp, filter('highpass', 800), filter('highpass', 800), filter('peaking', 2300, 0.9, 5)), low = chain(amp, filter('lowpass', 800), filter('lowpass', 800));
    const pass = (from, rotor, { wait, bend, loud, swell, dull, bright }) => {
      const delay = context.createDelay(0.05), level = gain(loud), tone = filter('lowpass', dull, 0.5);
      delay.delayTime.value = wait;
      chain(rotor, gain(-bend), delay.delayTime); chain(rotor, gain(swell), level.gain); chain(rotor, gain(bright), tone.frequency);
      chain(from, delay, tone, level, mouth);
    };
    pass(high, horn, { wait: 0.002, bend: 0.0005, loud: 0.62, swell: 0.3, dull: 4200, bright: 2200 });
    pass(high, horn, { wait: 0.0083, bend: -0.0004, loud: 0.26, swell: -0.14, dull: 3000, bright: -1000 });
    pass(low, drum, { wait: 0.002, bend: 0.00022, loud: 0.85, swell: 0.17, dull: 1200, bright: 150 });
    // A little of the room it stands in.
    const room = context.createConvolver(), size = Math.round(context.sampleRate * 0.5), walls = context.createBuffer(1, size, context.sampleRate), wall = walls.getChannelData(0);
    for (let i = 0, soft = 0; i < size; i++) { soft += (Math.random() * 2 - 1 - soft) * 0.35; wall[i] = i < context.sampleRate * 0.006 ? 0 : soft * Math.exp(-i / (context.sampleRate * 0.09)); }
    room.buffer = walls;
    chain(mouth, gain(0.95), out); chain(mouth, room, gain(0.22), out);
    // Each takes its own time to get going and to slow down. The drum is the heavier.
    this.rotors = [[horn, 0.8, 6.8, 0.3, 0.55], [drum, 0.68, 5.8, 1.4, 1.1]];
  }
  // amount: 0, as warm as it always is, to 1. What goes in is turned up as much as what comes out is turned down, so that it changes the sound and not how loud it is.
  setTube(amount) {
    const { driven, level, low } = tubeAt(amount), now = this.context.currentTime;
    for (const [param, value] of [[this.drive.gain, DRIVEN / REACH * driven], [this.makeUp.gain, level], [this.tight.frequency, low]]) { param.cancelScheduledValues(now); param.setTargetAtTime(value, now, 0.015); }
  }
  setSpin(on) { for (const [rotor, slow, fast, up, down] of this.rotors) { rotor.frequency.cancelScheduledValues(0); rotor.frequency.setTargetAtTime(on ? fast : slow, this.context.currentTime, on ? up : down); } }
  setBar(i, pulled) { if (this.bars[i] === pulled) return; this.bars[i] = pulled; for (const pull of this.sounding) pull(i); }
  tune(a4) { this.a4 = a4; for (const [midi, wheel] of this.wheels) wheel.frequency.value = wheelHertz(midi) * a4 / 440; }
  wheel(midi) {
    while (midi > HIGH) midi -= 12;
    while (midi < LOW) midi += 12;
    if (!this.wheels.has(midi)) { const o = this.context.createOscillator(); o.frequency.value = wheelHertz(midi) * this.a4 / 440; o.start(); this.wheels.set(midi, o); }
    return this.wheels.get(midi);
  }
  on(midi) {
    const { context } = this, now = context.currentTime, level = context.createGain(), taps = [], parts = [];
    const tap = semis => { const wheel = this.wheel(midi + semis), contact = context.createGain(); contact.gain.value = 0; wheel.connect(contact).connect(level); taps.push([wheel, contact]); return contact.gain; };
    this.bars.forEach((pulled, i) => {
      if (!pulled) return;
      // No two contacts close at quite the same moment.
      const at = now + Math.random() * 0.005, part = parts[i] = tap(BARS[i][0]);
      part.setValueAtTime(0, at); part.linearRampToValueAtTime(strength(pulled), at + 0.0006);
    });
    // A drawbar that is moved is heard in the notes that are held.
    const pull = i => { const now = context.currentTime, part = parts[i] ||= tap(BARS[i][0]); part.cancelScheduledValues(now); part.setTargetAtTime(strength(this.bars[i]), now, 0.012); };
    this.sounding.add(pull);
    // Percussion: a quick ping on the first note of a phrase, and not again until every key is up.
    if (!this.playing) { const ping = tap(19); ping.setValueAtTime(0, now); ping.linearRampToValueAtTime(0.06, now + 0.001); ping.setTargetAtTime(0, now + 0.001, 0.11); }
    level.connect(this.in);
    this.playing++;
    return { level, stop: () => {
      this.playing--;
      this.sounding.delete(pull);
      level.gain.setTargetAtTime(0, context.currentTime, 0.003);
      setTimeout(() => { for (const [wheel, contact] of taps) wheel.disconnect(contact); level.disconnect(); }, 120);
    } };
  }
}

export class Instrument {
  constructor(context) {
    Object.assign(this, { context, kind: 'piano', held: new Map(), made: new Map(), tapes: new Map(), asked: new Map(), sustain: false, spin: false, tube: 0, tremolo: 0, bars: [...PULLED], tuned: 440 });
    // Clean until it is very loud, and then it rounds off instead of breaking up.
    const clip = context.createWaveShaper();
    clip.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = (i / 2048 - 1) * 2, a = Math.abs(x); return Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.37 * Math.tanh((a - 0.6) / 0.37)); });
    this.out = clip;
    this.in = context.createGain();
    // The curve above reaches twice as far as full volume.
    this.in.gain.value = 0.5;
    // How loud you hear it. What is recorded comes from before this, so it is always at its full level.
    this.ears = context.createGain();
    this.in.connect(clip).connect(this.ears).connect(context.destination);
  }
  get organ() { if (!this.hammond) { this.hammond = new Organ(this.context, this.in); this.hammond.tune(this.a4); this.hammond.setSpin(this.spin); this.hammond.setTube(this.tube); this.bars.forEach((v, i) => this.hammond.setBar(i, v)); } return this.hammond; }
  get a4() { return this.tuned; }
  // Notes that are held bend along with it.
  set a4(a4) { if (a4 === this.tuned) return; for (const { source } of this.held.values()) if (source) source.playbackRate.value *= a4 / this.tuned; this.tuned = a4; this.hammond?.tune(a4); }
  // The electric piano's slow pulse, which never stops turning, so that notes join it where it is. amount: 0 to 1.
  get pulse() {
    if (!this.pulsing) {
      const { context } = this, through = context.createGain(), depth = context.createGain(), turn = context.createOscillator();
      turn.frequency.value = 5.2; depth.gain.value = 0;
      turn.connect(depth).connect(through.gain); through.connect(this.in); turn.start();
      this.pulsing = { through, depth }; this.setTremolo(this.tremolo);
    }
    return this.pulsing;
  }
  setTremolo(amount) {
    this.tremolo = amount;
    if (this.pulsing) for (const [param, value] of [[this.pulsing.through.gain, 1 - amount * 0.3], [this.pulsing.depth.gain, amount * 0.36]]) param.setTargetAtTime(value, this.context.currentTime, 0.02);
  }
  // Gets the recordings for these notes, and then the rest of the instrument's to have offline. Gives back whether they all came.
  async load(midis, kind = this.kind) {
    const list = TAPES[kind];
    if (!list) return true;
    const near = [...new Set(midis.map(m => nearest(list, m)))], want = [1, 2, 0].flatMap(touch => near.map(n => [n, touch]));
    const some = async () => { let all = true; for (let next; next = want.shift();) all = await this.tape(kind, ...next) && all; return all; };
    return (await Promise.all(Array.from({ length: 6 }, some))).every(Boolean);
  }
  tape(kind, note, touch) {
    const name = `${kind}/${note}-${touch}`;
    if (!this.asked.has(name)) this.asked.set(name, (async () => {
      try {
        const answer = await fetch(new URL(`sounds/${FOLDERS[kind]}/${note}-${touch}.mp3`, import.meta.url));
        if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
        const bytes = await answer.arrayBuffer(), buffer = await new Promise((done, failed) => { this.context.decodeAudioData(bytes, done, failed)?.catch?.(failed); });
        // Some phones leave a moment of silence at the front, which would make every note late.
        const samples = buffer.getChannelData(0);
        let top = 0, start = 0;
        for (const v of samples) top = Math.max(top, Math.abs(v));
        while (start < samples.length && Math.abs(samples[start]) < top * 0.03) start++;
        this.tapes.set(name, { buffer, from: Math.max(0, start / buffer.sampleRate - 0.003), note, off: TRUE[kind][note] });
        return true;
      } catch (error) { console.warn('A sound did not arrive', error); this.asked.delete(name); return false; }
    })());
    return this.asked.get(name);
  }
  // The recording to play a note from: the right touch if it is here, or else the closest one that is.
  find(midi, loud) {
    const touch = touchOf(loud), list = TAPES[this.kind];
    for (const near of [...list].sort((a, b) => Math.abs(a - midi) - Math.abs(b - midi)).slice(0, 4)) for (const t of [touch, 1, 2, 0]) { const tape = this.tapes.get(`${this.kind}/${near}-${t}`); if (tape) return tape; }
    return null;
  }
  // Works a stand-in out, for when the recordings can't be had.
  ready(midi, kind = this.kind) {
    const key = `${kind} ${midi}`;
    if (!this.made.has(key)) {
      const samples = strike(kind, midi, this.context.sampleRate), buffer = this.context.createBuffer(1, samples.length, this.context.sampleRate);
      buffer.getChannelData(0).set(samples);
      this.made.set(key, { buffer, from: 0, note: midi });
    }
    return this.made.get(key);
  }
  // loud: 0 to 1.
  on(midi, loud = 0.8) {
    if (this.context.state !== 'running') this.context.resume();
    this.stop(midi, 0.03);
    const { context, kind } = this, now = context.currentTime;
    if (kind === 'organ') { this.held.set(midi, { kind, down: true, ...this.organ.on(midi) }); return; }
    const level = context.createGain(), source = context.createBufferSource(), tape = this.find(midi, loud) || this.ready(midi);
    source.buffer = tape.buffer;
    source.playbackRate.value = 2 ** ((midi - tape.note + (tape.off || 0) / 100) / 12) * this.a4 / 440;
    level.gain.value = (kind === 'bass' ? 1 : 0.8) * (0.2 + 0.8 * loud ** 1.6);
    source.connect(level).connect(kind === 'electric' ? this.pulse.through : this.in);
    source.start(now, tape.from);
    const note = { source, level, kind, down: true };
    source.onended = () => { level.disconnect(); if (this.held.get(midi) === note) this.held.delete(midi); };
    this.held.set(midi, note);
  }
  off(midi) {
    const note = this.held.get(midi);
    if (!note) return;
    note.down = false;
    if (!(this.sustain && note.kind !== 'bass')) this.stop(midi);
  }
  stop(midi, over) {
    const note = this.held.get(midi), now = this.context.currentTime;
    if (!note) return;
    this.held.delete(midi);
    if (note.stop) { note.stop(); return; }
    // A piano's top strings have no dampers, and low ones take longer to settle.
    const fade = over ?? (note.kind === 'bass' ? 0.12 : note.kind === 'electric' ? 0.2 + Math.max(0, 60 - midi) * 0.004 : midi > 88 ? 2 : 0.22 + Math.max(0, 60 - midi) * 0.006);
    note.level.gain.cancelScheduledValues(now);
    note.level.gain.setTargetAtTime(0, now, fade / 3);
    note.source.stop(now + fade * 2.5);
  }
  setSustain(on) { this.sustain = on; if (!on) for (const [midi, note] of [...this.held]) if (!note.down) this.stop(midi); }
  setTube(amount) { this.tube = amount; this.hammond?.setTube(amount); }
  setLoudness(amount) { this.ears.gain.setTargetAtTime(amount ** 2, this.context.currentTime, 0.015); }
  setBar(i, pulled) { this.bars[i] = pulled; this.hammond?.setBar(i, pulled); }
  setSpin(on) { this.spin = on; this.organ.setSpin(on); }
  quiet() { for (const midi of [...this.held.keys()]) this.stop(midi, 0.05); }
}

const BLACK = new Set([1, 3, 6, 8, 10]);
// The keys themselves. Lower down a key is louder, as on a real one it is easier to lean on. Sliding plays what is slid over.
// shown: told which notes are on it.
// How wide a white key is, about, and the fewest to a row. A phone held upright has 9, 7, 5 or 4 of them.
export const KEY_SIZES = {
  small: { label: 'Small', about: 'The most notes at once', wide: 43, least: 7 },
  medium: { label: 'Medium', about: 'About an octave in each row', wide: 54, least: 6 },
  large: { label: 'Large', about: 'Room for most fingers', wide: 72, least: 5 },
  huge: { label: 'Extra large', about: 'For the biggest fingers', wide: 93, least: 4 },
};
export function keybed({ h, instrument, shown, size, built }) {
  const el = h('div.keybed', { role: 'group', 'aria-label': 'Keyboard' }), fingers = new Map(), landed = new Map();
  let first = 60, whites = 0, later = 0;
  const keyAt = (x, y) => { const key = document.elementFromPoint(x, y)?.closest?.('.ivory, .ebony'); return key && el.contains(key) ? key : null; };
  const press = (key, y) => { const box = key.getBoundingClientRect(); key.classList.add('down'); instrument.on(+key.dataset.midi, 0.45 + 0.55 * Math.min(1, Math.max(0, (y - box.top) / box.height * 1.15))); };
  const lift = key => { if ([...fingers.values()].includes(key)) return; key.classList.remove('down'); instrument.off(+key.dataset.midi); };
  el.addEventListener('pointerdown', e => {
    const key = keyAt(e.clientX, e.clientY);
    e.preventDefault();
    if (e.target.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
    fingers.set(e.pointerId, key); landed.set(e.pointerId, key);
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
  const up = e => { landed.delete(e.pointerId); const key = fingers.get(e.pointerId); if (fingers.delete(e.pointerId) && key) lift(key); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  // A long press would otherwise bring up the phone's own menu.
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  const fit = () => { const { wide, least } = KEY_SIZES[size()]; return Math.max(least, Math.round((el.clientWidth || innerWidth) / wide)); };
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const build = () => {
    // A key that a finger came down on and hasn't left, as when the phone is turned, is hidden and not taken away: a phone can lose track of a touch
    // whose key has gone, and then it holds back the taps that come after it.
    const held = new Set(landed.values());
    fingers.clear(); instrument.quiet();
    whites = fit();
    const wide = 100 / whites, keys = [];
    let midi = first;
    for (let n = 0; n < whites; midi++) {
      const dark = BLACK.has(midi % 12), name = names[midi % 12] + (Math.floor(midi / 12) - 1);
      keys.push(h(dark ? 'div.ebony' : 'div.ivory', { 'data-midi': midi, 'data-name': name, style: dark ? `left:${n * wide - wide * 0.31}%;width:${wide * 0.62}%` : `left:${n * wide}%;width:${wide}%` }, (midi % 12 === 0 || midi === first) && h('span', {}, name)));
      if (!dark) n++;
    }
    for (const key of [...el.children]) if (held.has(key)) { key.style.display = 'none'; key.removeAttribute('data-midi'); } else key.remove();
    el.append(...keys);
    // The row above goes up an octave, or carries on from here when this row is shorter than one.
    built?.(whites < 7 ? midi + BLACK.has(midi % 12) : first + 12);
    clearTimeout(later);
    later = setTimeout(() => shown?.(keys.map(k => +k.dataset.midi)), 60);
  };
  const watch = new ResizeObserver(() => { if (el.clientWidth && fit() !== whites) build(); });
  watch.observe(el);
  return { el, show(from) { first = from; build(); }, get first() { return first; }, close() { clearTimeout(later); watch.disconnect(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); instrument.quiet(); } };
}

// The organ's drawbars, which hang from the top and sound louder the further down they are pulled. A finger can sweep across them.
// bars: how far each is pulled, which is changed as they move. moved(i, pulled), and settled() once the finger is off them.
export function drawbars({ h, bars, moved, settled }) {
  const sliders = BARS.map(([, feet, ink], i) => h(`div.drawbar.${ink}`, { role: 'slider', tabIndex: 0, 'aria-label': `Drawbar ${feet} foot`, 'aria-orientation': 'vertical', 'aria-valuemin': 0, 'aria-valuemax': 8,
    onkeydown: e => { const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (by) { e.preventDefault(); pull(i, bars[i] + by); settled(); } } }, h('i'), h('b', {}, feet)));
  const rail = h('div.rails', {}, sliders), back = h('button.usualbars', { 'aria-label': 'Put the drawbars back', onclick: () => { PULLED.forEach((v, i) => pull(i, v)); settled(); } }, '↺');
  const el = h('div.drawbars', { role: 'group', 'aria-label': 'Drawbars' }, rail, back), fingers = new Set();
  const show = i => { sliders[i].style.setProperty('--out', bars[i] / 8); sliders[i].setAttribute('aria-valuenow', bars[i]); back.disabled = bars.every((v, n) => v === PULLED[n]); };
  function pull(i, to) { to = Math.min(8, Math.max(0, Math.round(to))); if (to === bars[i]) return; bars[i] = to; show(i); moved(i, to); }
  const follow = e => {
    const box = rail.getBoundingClientRect(), i = Math.min(8, Math.max(0, Math.floor((e.clientX - box.left) / box.width * 9))), tall = sliders[i].lastChild.offsetHeight;
    pull(i, (e.clientY - box.top - tall / 2) / (box.height - tall) * 8);
  };
  rail.addEventListener('pointerdown', e => { e.preventDefault(); rail.setPointerCapture(e.pointerId); fingers.add(e.pointerId); follow(e); });
  rail.addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) follow(e); });
  for (const end of ['pointerup', 'pointercancel']) rail.addEventListener(end, e => { if (fingers.delete(e.pointerId)) settled(); });
  bars.forEach((_, i) => show(i));
  return el;
}
