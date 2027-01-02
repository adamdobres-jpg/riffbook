// Runs on the audio thread. Plays a song while it is in the mixer, so that the change is heard as it is made: one channel
// through its effects, added to all the others, then the equalizer on the whole mix. It uses the same sums as the finished sound.
import { bandFilter, compress, reverberate, roomOf } from './effects.js';
import { fadeAt } from './music.js';
import { pass, TAPES } from './master.js';

const GAP = 0.05;
const NONE = { eq: [], comp: null, reverb: null };
// An equalizer that glides to where it is asked to go.
class Glide {
  constructor() { this.bands = []; }
  aim(bands) {
    if (bands.length !== this.bands.length) this.bands = bands.map(b => ({ ...b, gain: 0, old: [] }));
    this.goal = bands;
    this.moving = true;
  }
  snap() { if (this.goal) this.bands.forEach((b, i) => Object.assign(b, this.goal[i])); this.moving = true; }
  run(sides, rate) {
    if (this.moving) {
      this.moving = false;
      this.bands.forEach((b, i) => {
        for (const k of ['pitch', 'gain', 'q']) { const off = this.goal[i][k] - b[k]; if (Math.abs(off) < 0.002) b[k] = this.goal[i][k]; else { b[k] += off * 0.2; this.moving = true; } }
        b.sums = bandFilter(b, i, rate);
      });
    }
    for (const b of this.bands) {
      if (!b.gain && !this.moving) { b.old.length = 0; continue; }
      const [b0, b1, b2, a1, a2] = b.sums;
      sides.forEach((x, side) => {
        let [z1, z2] = b.old[side] || [0, 0];
        for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
        b.old[side] = [z1, z2];
      });
    }
  }
}
// An old machine, as in master.js but for its uneven speed. How loud the song is has to be learned as it goes.
class Machine {
  constructor(rate) { this.rate = rate; this.clear(); }
  clear() { this.old = [[], []]; this.heard = 0; this.before = this.after = 0; this.low = this.click = 0; this.sign = 1; this.seed = 20071; }
  set({ kind, amount }) {
    const name = `${kind} ${amount}`;
    if (name === this.name) return;
    const t = TAPES[kind], a = amount / 100, { rate } = this, between = (clean, worn) => clean * (worn / clean) ** Math.min(1, a * 1.25);
    Object.assign(this, { name, a, drive: (1 + (t.drive - 1) * a) * 0.22, lean: 0.12 * a, hiss: 10 ** (t.hiss / 20) * a * 2, crackle: !!t.crackle,
      filters: [...[0.54, 1.31].flatMap(q => [pass('high', between(18, t.bottom), rate, q), pass('low', between(19000, t.top), rate, q)]), ...(t.bump ? [bandFilter({ type: 'peak', pitch: Math.log2(95), gain: t.bump * a, q: 1 }, 1, rate)] : [])] });
    this.old = [[], []];
  }
  run(sides) {
    const n = sides[0].length, { rate, a, lean } = this, rest = Math.tanh(lean), power = () => sides.reduce((sum, x) => { for (let i = 0; i < n; i++) sum += x[i] * x[i]; return sum; }, 0) / (n * sides.length);
    const now = power();
    if (now > 1e-9) this.heard = Math.min(4, this.heard + n / rate);
    const learn = now > 1e-9 ? n / rate / this.heard : 0;
    this.before += (now - this.before) * learn;
    if (this.before < 1e-9) return;
    const drive = this.drive / Math.sqrt(this.before);
    sides.forEach((x, side) => {
      for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * drive + lean) - rest;
      this.filters.forEach(([b0, b1, b2, a1, a2], k) => {
        let [z1, z2] = this.old[side][k] || [0, 0];
        for (let i = 0; i < n; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
        this.old[side][k] = [z1, z2];
      });
    });
    this.after += (power() - this.after) * learn;
    const back = Math.sqrt(this.before / (this.after || 1)), chance = () => (this.seed = this.seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      const white = chance() * 2 - 1;
      this.low += (white - this.low) * 0.35;
      if (this.crackle) { if (chance() < 9 * a / rate) { this.click = 0.02 + chance() ** 4 * 0.11; this.sign = -1; } this.click *= 0.9; this.sign = -this.sign; }
      const noise = this.low * this.hiss + this.click * a * (white * 0.6 + 0.4);
      for (const x of sides) x[i] = x[i] * back + noise;
    }
  }
}
export class LiveMix {
  constructor(rate) { this.machine = new Machine(rate); this.tape = null; this.loud = 0; this.rate = rate; this.playing = false; this.at = 0; this.fade = 0; this.fx = NONE; this.own = new Glide(); this.whole = new Glide(); this.gain = this.lift = 1; this.hold = 1; this.parts = []; this.levels = []; this.clear(); }
  clear() { this.squeeze = {}; this.room = roomOf(this.rate); this.own.bands.forEach(b => b.old.length = 0); this.whole.bands.forEach(b => b.old.length = 0); }
  // rest: { samples, sides, rate }, everything but the channel. channel: { samples, rate, offset, left, right }, or null.
  // at, time: where to be in the song at that moment of the audio clock.
  // parts: for the mixer, every channel as [{ samples, rate, offset }], with its effects on. levels: [left, right] for each of them.
  take({ parts, levels, rest, channel, fx, whole, lift, tape, out, at, time, stop }) {
    // The song may be playing on, so only what belongs to the channel starts afresh.
    if (rest) { this.rest = rest; this.channel = channel; this.parts = parts || []; this.squeeze = {}; this.room = roomOf(this.rate); this.own.bands.forEach(b => b.old.length = 0); }
    if (tape !== undefined) { this.tape = tape; if (tape) this.machine.set(tape); }
    // out: { end, seconds } for a fade-out, or null.
    if (out !== undefined) this.out = out;
    if (levels) this.levels = levels;
    if (fx) { this.own.aim(fx.eq); this.fx = fx; if (rest) this.own.snap(); }
    if (whole) this.whole.aim(whole);
    if (lift) this.lift = lift;
    if (at !== undefined) { this.chase = { at, time }; this.at = Math.max(0, at - 1); this.playing = false; this.fade = 0; this.clear(); this.machine.clear(); this.own.snap(); this.whole.snap(); this.parts.forEach(p => { p.now = null; }); this.gain = this.lift; this.hold = 1; this.dim = null; }
    if (stop) { this.playing = false; this.chase = null; }
  }
  // Runs through the last second in silence and at speed, so that the room is already ringing when it starts. Once it is there it says so,
  // with onNear, and waits for the other player to fall silent, as both at once are heard as a double. True when it starts.
  catchUp(now, left, right) {
    const want = () => this.chase.at + now - this.chase.time;
    for (let i = 0; i < 12 && this.at < want(); i++) this.fill(left, right, true);
    left.fill(0); right.fill(0);
    if (this.at < want()) return false;
    if (this.chase.near === undefined) { this.chase.near = now; this.onNear?.(); }
    if (now - this.chase.near < GAP) return false;
    this.at = want(); this.chase = null; this.fade = 0;
    return this.playing = true;
  }
  // How loud it has been since this was last asked, and each channel before its fader.
  meters(n) { const level = Math.sqrt(this.loud / n), parts = this.parts.map(p => { const v = Math.sqrt((p.sum || 0) / n); p.sum = 0; return v; }); this.loud = 0; return { level, parts }; }
  // Fills two sides. It eases in and out, so that taking over from the other player doesn't click.
  fill(left, right, warming) {
    const n = left.length, { rest, channel } = this;
    if (!rest || !warming && !this.playing && this.fade <= 0) { left.fill(0); right.fill(0); return; }
    const read = (s, sides, side, place) => { const i = Math.floor(place), f = place - i; if (i < 0) return 0; const a = s[i * sides + side] || 0; return f ? a + ((s[(i + 1) * sides + side] || 0) - a) * f : a; };
    const step = 1 / this.rate, from = this.at * rest.rate, go = rest.rate * step;
    const snap = Math.abs(from - Math.round(from)) < 1e-3 ? Math.round(from) : from;
    for (let i = 0; i < n; i++) { left[i] = read(rest.samples, rest.sides, 0, snap + i * go) / 32768; right[i] = rest.sides === 2 ? read(rest.samples, 2, 1, snap + i * go) / 32768 : left[i]; }
    if (channel) {
      const x = this.piece?.length === n ? this.piece : this.piece = new Float32Array(n), start = (this.at - channel.offset) * channel.rate, near = Math.abs(start - Math.round(start)) < 1e-3 ? Math.round(start) : start, move = channel.rate * step;
      for (let i = 0; i < n; i++) x[i] = read(channel.samples, 1, 0, near + i * move) / 32768;
      this.own.run([x], this.rate);
      if (this.fx.comp) compress([x], this.fx.comp, this.rate, this.squeeze); else this.squeeze = {};
      if (this.fx.reverb) reverberate(x, this.fx.reverb, this.rate, this.room);
      for (let i = 0; i < n; i++) { left[i] += x[i] * channel.left; right[i] += x[i] * channel.right; }
    }
    this.parts.forEach((p, k) => {
      const to = this.levels[k], was = p.now || to, l = (to[0] - was[0]) * 0.25, r = (to[1] - was[1]) * 0.25;
      if (!was[0] && !was[1] && !to[0] && !to[1]) { p.now = was; return; }
      const start = (this.at - p.offset) * p.rate, near = Math.abs(start - Math.round(start)) < 1e-3 ? Math.round(start) : start, move = p.rate * step;
      for (let i = 0; i < n; i++) { const v = read(p.samples, 1, 0, near + i * move) / 32768, part = i / n; p.sum = (p.sum || 0) + v * v; left[i] += v * (was[0] + l * part); right[i] += v * (was[1] + r * part); }
      p.now = [0, 1].map(s => { const v = was[s] + [l, r][s]; return Math.abs(v - to[s]) < 1e-4 ? to[s] : v; });
    });
    if (this.tape) this.machine.run([left, right]);
    this.whole.run([left, right], this.rate);
    const back = 1 - Math.exp(-1 / (this.rate * 0.09)), ease = 1 / (this.rate * 0.015);
    // Switching it on or off while the end is playing is eased into.
    const { out } = this, dimAt = i => out ? fadeAt(out.end - this.at - i * step, out.seconds) : 1;
    this.dim ??= dimAt(0);
    for (let i = 0; i < n; i++) {
      this.dim += (dimAt(i) - this.dim) * 0.01;
      this.gain += (this.lift - this.gain) * 0.002;
      const top = Math.max(Math.abs(left[i]), Math.abs(right[i])) * this.gain;
      this.hold += (1 - this.hold) * back;
      if (top * this.hold > 0.98) this.hold = 0.98 / top;
      this.fade = Math.min(1, Math.max(0, this.fade + (this.playing ? ease : -ease)));
      const g = this.gain * this.hold * this.fade * this.dim;
      left[i] *= g; right[i] *= g;
      const both = (left[i] + right[i]) / 2; this.loud += both * both;
    }
    this.at += n * step;
  }
}
if (globalThis.registerProcessor) {
  registerProcessor('live', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.mix = new LiveMix(sampleRate);
      this.mix.onNear = () => this.port.postMessage({ started: true });
      this.port.onmessage = ({ data }) => { if (data.end) this.ended = true; else this.mix.take(data); };
      this.count = 0;
    }
    process(_, [[left, right], [alone]]) {
      const other = right || new Float32Array(left.length);
      if (this.mix.chase) { this.mix.catchUp(currentTime, left, other); return !this.ended; }
      const at = this.mix.at;
      this.mix.fill(left, other);
      // The channel by itself, for the RTA.
      if (alone && this.mix.channel && this.mix.piece && this.mix.playing) alone.set(this.mix.piece);
      if (this.mix.playing && this.count++ % 8 === 0) this.port.postMessage({ at, time: currentTime, cut: this.mix.fx.comp ? this.mix.squeeze.cut || 0 : 0, ...this.mix.meters(left.length * 8) });
      return !this.ended;
    }
  });
}
