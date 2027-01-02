// A drummer to play along to: real performances, played on recordings of a real kit. The timing and the touch are the drummer's own, and only the tempo changes.
// See sounds/CREDITS.txt.
import { GROOVES, KIT, PIECES } from './grooves.js';
export { GROOVES };

// A new kit goes in a new folder, as phones hold on to the old one.
const HITS = new URL('sounds/drums-2/kit.mp3', import.meta.url);
// Which set of grooves these are. Folk was on the ride cymbal in the first, and is played with brushes in the second.
export const EDITION = 2;
// How far below the rest the softest hits of a layer are, so that the steps between the layers can't be heard.
const SOFTEST = 0.55;
const CYMBALS = ['hat', 'half', 'open', 'pedal'];

// The hits in one bar, counting bars from 0: { beat, piece, loud, turn }. The eight go round and round.
export function barOf(feel, bar) {
  const { bars } = GROOVES[feel];
  return bars[bar % bars.length].map(([piece, beat, loud], i) => ({ beat, piece: PIECES[piece], loud, turn: bar * 5 + i }))
    // A crash answers a fill, so there is none to open with.
    .filter(hit => bar || hit.piece !== 'crash');
}
// Which recording a hit is, as [from, how long], and how loud to play it.
export function soundFor({ piece, loud, turn }) {
  const layers = KIT[piece], at = Math.min(layers.length - 1, Math.floor(loud / 128 * layers.length)), within = loud / 128 * layers.length - at;
  return { spot: layers[at][turn % layers[at].length], level: SOFTEST + (1 - SOFTEST) * Math.min(1, within) };
}

// Gets the recordings. Gives back a sound any player can use, or throws if they can't be had.
let kit = null;
export function loadKit() {
  return kit ||= (async () => {
    const answer = await fetch(HITS);
    if (!answer.ok) throw new Error(`The drums: ${answer.status}`);
    const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await answer.arrayBuffer()), samples = buffer.getChannelData(0);
    // Some phones leave a moment of silence at the front, which would make every hit late. The first hit is the softest kick, and starts 2 ms in.
    const first = KIT.kick[0][0], end = Math.floor((first[1] + 0.1) * buffer.sampleRate);
    let top = 0, start = 0;
    for (let i = 0; i < end; i++) top = Math.max(top, Math.abs(samples[i]));
    while (start < end && Math.abs(samples[start]) < top * 0.08) start++;
    return { buffer, late: Math.max(0, start / buffer.sampleRate - 0.002) };
  })().catch(error => { kit = null; throw error; });
}

export class Drummer {
  constructor(context, out, kit) { Object.assign(this, { context, out, kit, ringing: null }); }
  hit(hit, time, feel) {
    const { spot: [from, length], level: loud } = soundFor(hit), level = loud * (GROOVES[feel]?.level ?? 1), { context } = this, source = context.createBufferSource(), gain = context.createGain();
    // Closing the hi-hat stops it ringing.
    if (CYMBALS.includes(hit.piece)) {
      if (this.ringing) { this.ringing.gain.setValueAtTime(this.ringing.level, Math.max(0, time - 0.001)); this.ringing.gain.linearRampToValueAtTime(0, time + 0.03); }
      this.ringing = { gain: gain.gain, level };
    }
    source.buffer = this.kit.buffer;
    gain.gain.value = level;
    source.connect(gain).connect(this.out);
    source.start(Math.max(0, time), from + this.kit.late + Math.max(0, -time), length);
  }
  // Two sticks, or near enough: one for each beat of the count-in.
  count(time, first) { this.hit({ piece: 'stick', loud: first ? 120 : 84, turn: 0 }, time); }
  // start: when the first bar begins. beat: how long one is. Plays everything due before `until`, carrying on from last time.
  play(feel, start, beat, until) {
    const { beats } = GROOVES[feel];
    for (this.bar ??= 0, this.at ??= 0; ; this.bar++, this.at = 0) {
      const hits = barOf(feel, this.bar);
      for (; this.at < hits.length; this.at++) {
        const time = start + (this.bar * beats + hits[this.at].beat) * beat;
        if (time >= until) return;
        this.hit(hits[this.at], time, feel);
      }
      if (start + (this.bar + 1) * beats * beat - 0.2 * beat >= until) { this.bar++; this.at = 0; return; }
    }
  }
}
// How loud the drums are at a moment, from 0 to 1, to draw them as they play.
export function loudAt(feel, bpm, seconds) {
  const { beats } = GROOVES[feel], beat = seconds * bpm / 60, bar = Math.floor(beat / beats);
  return beat < 0 ? 0 : Math.max(0, ...barOf(feel, bar).map(hit => { const since = (beat - bar * beats - hit.beat) * 60 / bpm; return since < 0 ? 0 : hit.loud / 128 * Math.exp(-since * 14); }));
}
// How many bars a stretch of drums comes to. A bar that is cut short counts.
export const barsIn = (feel, bpm, seconds) => Math.max(1, Math.ceil(seconds * bpm / 60 / GROOVES[feel].beats - 0.02));
// What was played along to, as a track of its own. Gives back samples.
export async function drumTrack(feel, bpm, seconds, rate) {
  const context = new OfflineAudioContext(1, Math.max(1, Math.round(seconds * rate)), rate);
  new Drummer(context, context.destination, await loadKit()).play(feel, 0, 60 / bpm, seconds);
  return (await context.startRendering()).getChannelData(0);
}
