import { detectKey, detectTempo } from './music.js';
import { detectChords } from './chords.js';
onmessage = ({ data: { samples, sampleRate, id, chords, key } }) =>
  postMessage(chords ? detectChords(samples, sampleRate, key) : { id, key: detectKey(samples, sampleRate), bpm: detectTempo(samples, sampleRate) });
