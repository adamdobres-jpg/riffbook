import assert from 'node:assert/strict';
import test from 'node:test';
import * as m from '../music.js';

const rate = 22050;
const pluck = (midi, seconds, sr = rate) => Float32Array.from({ length: seconds * sr | 0 }, (_, i) => {
  const t = i / sr, f = 440 * 2 ** ((midi - 69) / 12);
  let v = 0;
  for (let n = 1; n <= 5; n++) v += Math.sin(2 * Math.PI * f * n * t) / n;
  return 0.15 * v * Math.exp(-t * 2);
});
const strum = (notes, seconds) => notes.map(n => pluck(n, seconds)).reduce((a, b) => a.map((v, i) => v + b[i]));

test('chords are told from words', () => {
  for (const c of ['A', 'Am', 'F#m7', 'Bb', 'C/E', 'Gsus4', 'Dmaj7', 'E7#9', 'C6/9', 'Bm7b5', 'Ab/Bb', 'D(add9)']) assert(m.parseChord(c), c);
  for (const w of ['Bridge', 'Chorus', 'Break', 'End', 'Coda', 'x2', '', 'Dance', 'am']) assert(!m.parseChord(w), w);
});
test('transposing', () => {
  assert.equal(m.shiftChord('F#m7/C#', 1, false), 'Gm7/D');
  assert.equal(m.shiftLyrics('[Bridge]\n[G]Go [D/F#]on [unclosed', 2, false), '[Bridge]\n[A]Go [E/G#]on [unclosed');
  const song = { key: { tonic: 7, minor: false }, capo: 2, lyrics: '[F]a [Bb/D]b' };
  assert.deepEqual(m.transposeSong(m.transposeSong(song, 3), -3), song);
  assert.deepEqual(m.commonChords({ tonic: 0, minor: false }), ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bb']);
});
test('lyrics', () => assert.deepEqual(m.parseLyrics('[Chorus]\n[Am]Midnight on the [F]radio\n\n[C]\nOh [laughs] yeah'), [
  { heading: 'Chorus' }, { segments: [{ chord: 'Am', text: 'Midnight on the ' }, { chord: 'F', text: 'radio' }] }, { blank: true },
  { segments: [{ chord: 'C', text: '' }] }, { segments: [{ chord: null, text: 'Oh [laughs] yeah' }] }]));
test('key in all 24 keys', () => {
  const chord = (n, minor) => [n, n + (minor ? 3 : 4), n + 7, n + 12];
  for (let t = 0; t < 12; t++) for (const minor of [false, true]) {
    const r = 48 + t, p = minor ? [[r, 1], [r + 8, 0], [r + 5, 1], [r + 7, 0], [r, 1]] : [[r, 0], [r + 7, 0], [r + 9, 1], [r + 5, 0], [r, 0]];
    assert.deepEqual(m.detectKey(Float32Array.from(p.flatMap(([n, mi]) => [...strum(chord(n, mi), 1)])), rate), { tonic: t, minor });
  }
  assert.equal(m.detectKey(new Float32Array(1e5), rate), null);
});
test('tempo', () => {
  for (const bpm of [72, 90, 104.5, 120, 138]) {
    const audio = new Float32Array(rate * 20);
    for (let t = 0.3, i = 0; t < 19; t += 60 / bpm, i++) strum([[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48]][(i >> 2) % 4], 0.42).forEach((v, k) => { audio[(t * rate | 0) + k] += v; });
    assert(Math.abs(m.detectTempo(audio, rate) - bpm) < 1, `${bpm}: ${m.detectTempo(audio, rate)}`);
  }
  assert.equal(m.detectTempo(new Float32Array(2e5), rate), null);
});
test('tuner', () => {
  for (const midi of [28, 40, 45, 50, 55, 59, 64, 72, 84]) {
    const note = m.readNote(m.detectPitch(pluck(midi, 4097 / 48000, 48000), 48000));
    assert.equal(note.midi, midi);
    assert(Math.abs(note.cents) < 3);
  }
  assert.equal(m.detectPitch(new Float32Array(4096), 48000), null);
});
test('sections and titles', () => {
  const take = { duration: 10, marks: [{ kind: 'chorus', time: 6 }, { kind: 'verse', time: 2 }, { kind: 'outro', time: 40 }] };
  assert.deepEqual(m.spans(take).map(s => [s.start, s.end]), [[2, 6], [6, 10]]);
  assert.equal(m.nextTitle([{ title: 'Idea 7', songId: null }, { title: 'Humming' }], null), 'Idea 8');
  assert.deepEqual(m.resample([1, 5, 2, 3], 2), [5, 3]);
});
test('mixing layers', () => {
  const base = { samples: new Int16Array(100).fill(8192), sampleRate: 100, offset: 0, volume: 1 };
  const out = m.mix([base, { samples: new Int16Array(100).fill(16384), sampleRate: 200, offset: 0.8, volume: 0.5 }], 100);
  assert.equal(out.length, 130);
  assert.deepEqual([out[0], out[79], out[80], out[99], out[100], out[129]].map(v => Math.round(v / 819.2)), [10, 10, 20, 20, 10, 10]);
  assert.equal(m.mix([{ ...base, offset: -0.5 }], 100).length, 50);
  assert(Math.max(...m.mix([{ ...base, volume: 20 }], 100)) < 32768);
});

test('the strobe stands still on a true note and measures a small error exactly', async () => {
  globalThis.window ??= {};
  const { Strobe } = await import('../strobe.js');
  const play = (frequency, a4, seconds = 1.5) => {
    const strobe = new Strobe(a4, 48000);
    for (let at = 0; at < 48000 * seconds; at += 2048) strobe.hear(Float32Array.from({ length: 2048 }, (_, i) => [1, 2, 3].reduce((n, k) => n + 0.2 / k * Math.sin(2 * Math.PI * frequency * k * (at + i) / 48000), 0)), at);
    return strobe;
  };
  for (const [frequency, a4, name, cents] of [[440, 440, 'A', 0], [432, 432, 'A', 0], [528, 528, 'A', 0], [528, 444, 'C', 0], [440 * 2 ** (3.3 / 1200), 440, 'A', 3.3], [82.4069 * 2 ** (-12 / 1200), 440, 'E', -12], [41.2034, 440, 'E', 0], [659.255 * 2 ** (30 / 1200), 440, 'E', 30]]) {
    const { target, cents: got } = play(frequency, a4);
    assert.equal(target.name, name);
    assert.ok(Math.abs(got - cents) < 0.2, `${frequency} Hz read ${got} cents, not ${cents}`);
  }
});
