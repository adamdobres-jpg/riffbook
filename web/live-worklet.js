// Runs on the audio thread. Plays a song while a dial is being moved, so that the change is heard as it is made: one channel
// through its effects, added to all the others, then the equalizer on the whole mix. It uses the same sums as the finished sound.
import { bandFilter, compress, reverberate, roomOf } from './effects.js';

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
export class LiveMix {
  constructor(rate) { this.rate = rate; this.playing = false; this.at = 0; this.fade = 0; this.fx = NONE; this.own = new Glide(); this.whole = new Glide(); this.gain = this.lift = 1; this.hold = 1; this.parts = []; this.levels = []; this.clear(); }
  clear() { this.squeeze = {}; this.room = roomOf(this.rate); this.own.bands.forEach(b => b.old.length = 0); this.whole.bands.forEach(b => b.old.length = 0); }
  // rest: { samples, sides, rate }, everything but the channel. channel: { samples, rate, offset, left, right }, or null.
  // at, time: where to be in the song at that moment of the audio clock.
  // parts: for the mixer, every channel as [{ samples, rate, offset }], with its effects on. levels: [left, right] for each of them.
  take({ parts, levels, rest, channel, fx, whole, lift, at, time, stop }) {
    if (rest) { this.rest = rest; this.channel = channel; this.parts = parts || []; this.clear(); }
    if (levels) this.levels = levels;
    if (fx) { this.own.aim(fx.eq); this.fx = fx; }
    if (whole) this.whole.aim(whole);
    if (lift) this.lift = lift;
    if (at !== undefined) { this.chase = { at, time }; this.at = Math.max(0, at - 1); this.playing = false; this.fade = 0; this.clear(); this.own.snap(); this.whole.snap(); this.parts.forEach(p => { p.now = null; }); this.gain = this.lift; this.hold = 1; }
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
      for (let i = 0; i < n; i++) { const v = read(p.samples, 1, 0, near + i * move) / 32768, part = i / n; left[i] += v * (was[0] + l * part); right[i] += v * (was[1] + r * part); }
      p.now = [0, 1].map(s => { const v = was[s] + [l, r][s]; return Math.abs(v - to[s]) < 1e-4 ? to[s] : v; });
    });
    this.whole.run([left, right], this.rate);
    const back = 1 - Math.exp(-1 / (this.rate * 0.09)), ease = 1 / (this.rate * 0.015);
    for (let i = 0; i < n; i++) {
      this.gain += (this.lift - this.gain) * 0.002;
      const top = Math.max(Math.abs(left[i]), Math.abs(right[i])) * this.gain;
      this.hold += (1 - this.hold) * back;
      if (top * this.hold > 0.98) this.hold = 0.98 / top;
      this.fade = Math.min(1, Math.max(0, this.fade + (this.playing ? ease : -ease)));
      const g = this.gain * this.hold * this.fade;
      left[i] *= g; right[i] *= g;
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
      if (this.mix.playing && this.count++ % 8 === 0) this.port.postMessage({ at, time: currentTime, cut: this.mix.fx.comp ? this.mix.squeeze.cut || 0 : 0 });
      return !this.ended;
    }
  });
}
