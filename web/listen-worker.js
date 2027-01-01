import { detectKey, detectTempo } from './music.js';
import { detectChords, followBass } from './chords.js';
onmessage = ({ data: { samples, sampleRate, id, chords, key, bass } }) =>
  postMessage(chords ? detectChords(samples, sampleRate, key, bass && followBass(bass.samples, bass.sampleRate).map(b => ({ ...b, time: b.time + bass.later }))) : { id, key: detectKey(samples, sampleRate), bpm: detectTempo(samples, sampleRate) });
