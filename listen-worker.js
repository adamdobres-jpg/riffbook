import { detectKey, detectTempo } from './music.js';
onmessage = ({ data: { samples, sampleRate, id } }) =>
  postMessage({ id, key: detectKey(samples, sampleRate), bpm: detectTempo(samples, sampleRate) });
