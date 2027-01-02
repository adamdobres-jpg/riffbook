import assert from 'node:assert/strict';
import test from 'node:test';
import * as m from '../music.js';
import * as e from '../edit.js';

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

test('the tuner reads a small error exactly', async () => {
  globalThis.window ??= {};
  const { Tuner } = await import('../tuner.js');
  const play = (frequency, a4, strings = null, seconds = 1.5) => {
    const tuner = new Tuner(a4, 48000);
    tuner.aim(strings);
    for (let at = 0; at < 48000 * seconds; at += 2048) tuner.hear(Float32Array.from({ length: 2048 }, (_, i) => [1, 2, 3].reduce((n, k) => n + 0.2 / k * Math.sin(2 * Math.PI * frequency * k * (at + i) / 48000), 0)), at);
    return tuner;
  };
  for (const [frequency, a4, name, cents] of [[440, 440, 'A', 0], [432, 432, 'A', 0], [528, 528, 'A', 0], [528, 444, 'C', 0], [440 * 2 ** (3.3 / 1200), 440, 'A', 3.3], [82.4069 * 2 ** (-12 / 1200), 440, 'E', -12], [41.2034, 440, 'E', 0], [659.255 * 2 ** (30 / 1200), 440, 'E', 30]]) {
    const { target, cents: got } = play(frequency, a4);
    assert.equal(target.name, name);
    assert.ok(Math.abs(got - cents) < 0.2, `${frequency} Hz read ${got} cents, not ${cents}`);
  }
  // A string nearer to another note still goes to the one this tuning wants.
  const { target, cents } = play(440 * 2 ** ((40.3 - 69) / 12), 440, [38, 45, 50, 55, 57, 62]);
  assert.equal(target.midi, 38);
  assert.ok(Math.abs(cents - 230) < 3, `${cents}`);
});

const kinds = edit => edit.marks.map(m => [m.kind, +m.time.toFixed(3)]);
const song = () => e.startEdit(12, [{ id: 'a', kind: 'verse', time: 0 }, { id: 'b', kind: 'chorus', time: 4 }, { id: 'c', kind: 'outro', time: 8 }]);
test('cutting, and markers that follow the sound', () => {
  const cut = e.cutAt(e.cutAt(song(), 4), 8);
  assert.equal(cut.clips.length, 3);
  assert(!e.soundChanged(cut, 12));
  assert.equal(e.cutAt(cut, 4.01), null);
  assert.deepEqual(kinds(e.takeOut(cut, 1, 2)), [['verse', 0], ['outro', 4]]);
  const twice = e.repeatClip(cut, 1);
  assert.deepEqual(kinds(twice), [['verse', 0], ['chorus', 4], ['chorus', 8], ['outro', 12]]);
  assert.equal(new Set(twice.marks.map(m => m.id)).size, 4);
  assert.deepEqual(kinds(e.moveClip(cut, 0, 1)), [['chorus', 0], ['verse', 4], ['outro', 8]]);
  // What is left of a section keeps its name.
  assert.deepEqual(kinds(e.takeOut(e.cutAt(song(), 5), 0, 1)), [['chorus', 0], ['outro', 3]]);
  assert.deepEqual(kinds(e.trimClip(song(), 0, 'from', 5, 12)), [['chorus', 0], ['outro', 3]]);
  assert.deepEqual(e.rejoin(e.cutAt(song(), 5), 1).clips, song().clips);
  assert.deepEqual(kinds(song()), [['verse', 0], ['chorus', 4], ['outro', 8]]);
});
test('an edit sounds right', () => {
  const sound = Int16Array.from({ length: 12000 }, (_, i) => i), cut = e.cutAt(e.cutAt(e.startEdit(12, []), 4), 8);
  assert.deepEqual(e.renderEdit(sound, 1000, cut), sound);
  const out = e.renderEdit(sound, 1000, e.setFade(e.takeOut(cut, 1, 2), 1, 1));
  assert.equal(out.length, 8000);
  // Untouched outside the crossfade, and an even blend at the middle of it.
  assert.deepEqual([out[0], out[3499], out[4500], out[7999]], [0, 3499, 8500, 11999]);
  assert(Math.abs(out[4000] - (4000 + 8000) * Math.SQRT1_2) < 10);
  // A layer that starts late is cut at the same moments.
  assert.deepEqual([...e.renderEdit(sound, 1000, e.setFade(e.takeOut(cut, 0, 1), 0, 0), 5).slice(998, 1002)], [0, 0, 1, 2].map((_, i) => Math.max(0, i - 2)));
  const faded = e.renderEdit(new Int16Array(2000).fill(1000), 1000, e.setFade(e.setFade(e.startEdit(2, []), 0, 0.5), 1, 0.5));
  assert.deepEqual([faded[0], faded[1000], faded[1999]], [0, 1000, 0]);
  assert(faded[250] > 600 && faded[250] < 800);
});
test('the effects do what they say', async () => {
  const { applyEffects, response, hertz, BANDS, START, PRESETS, working } = await import('../effects.js');
  const rate = 48000, tone = (f, size, seconds = 1) => Int16Array.from({ length: rate * seconds }, (_, i) => Math.sin(2 * Math.PI * f * i / rate) * size);
  const loud = (x, from = 0.5, to = 1) => { let sum = 0; const a = rate * from, b = rate * to; for (let i = a; i < b; i++) sum += x[i] * x[i]; return 10 * Math.log10(sum / (b - a) + 1e-9); };
  assert(!working(undefined) && !working(START) && working({ comp: { ...START.comp, on: true } }) && !working({ eq: { ...START.eq, on: true } }));
  // Each band of the equalizer changes its own frequency by the gain set, and the graph says the same as the sound.
  BANDS.forEach((band, i) => {
    const eq = { on: true, bands: START.eq.bands.map((b, j) => ({ ...b, gain: i === j ? 9 : 0 })) }, f = band.type === 'low' ? 30 : band.type === 'high' ? 16000 : hertz(band.pitch);
    const heard = loud(applyEffects(tone(f, 5000), rate, { eq })) - loud(tone(f, 5000)), drawn = response(eq, [f])[0];
    assert(Math.abs(heard - 9) < 0.8, `${band.name} ${heard}`);
    assert(Math.abs(heard - drawn) < 0.1, `${band.name} ${heard} ${drawn}`);
  });
  // 4:1, 18 dB over the threshold, is turned down by 13.5 dB. Quiet sound is left alone.
  const comp = { on: true, threshold: -24, ratio: 4, attack: 5, release: 100, makeup: 0 }, size = db => 32768 * 10 ** (db / 20);
  const cut = db => loud(applyEffects(tone(1000, size(db)), rate, { comp })) - loud(tone(1000, size(db)));
  assert(Math.abs(cut(-6) + 13.5) < 0.7, `${cut(-6)}`);
  assert(Math.abs(cut(-40)) < 0.05);
  // The reverb rings on after the sound and dies away, for longer in a bigger room, and is never louder than the sound.
  const clap = new Int16Array(rate / 2), noise = new Int16Array(rate * 2);
  for (let i = 0, seed = 1; i < noise.length; i++) { seed = seed * 48271 % 2147483647; noise[i] = (seed / 2147483647 - 0.5) * 16000; }
  for (let i = 0; i < 480; i++) clap[i] = Math.sin(i * i) * 20000;
  const tail = (size, a, b) => loud(applyEffects(clap, rate, { reverb: { on: true, amount: 50, size, tone: 50 } }), a, b);
  assert(tail(20, 0.5, 0.7) > 0 && tail(95, 1, 1.4) > tail(20, 1, 1.4) + 20 && tail(95, 3.5, 4) < tail(95, 0.5, 1) - 15);
  for (const reverb of Object.values(PRESETS.reverb)) { const more = loud(applyEffects(noise, rate, { reverb: { ...reverb, on: true } }), 1, 2) - loud(noise, 1, 2); assert(more > 0 && more < 2, `${more}`); }
  // Every preset at once stays finite.
  for (const eq of Object.values(PRESETS.eq)) for (const c of Object.values(PRESETS.comp)) assert(applyEffects(noise, 44100, { eq: { ...eq, on: true }, comp: { ...c, on: true }, reverb: { ...PRESETS.reverb.Cathedral, on: true } }).every(Number.isFinite));
});

test('mastering reaches the loudness asked for, under the ceiling', async () => {
  const { finish, loudnessOf, truePeak, finishing, START_FINISH, TARGETS, TAPES } = await import('../master.js');
  const rate = 48000, sine = (f, size, seconds) => Float32Array.from({ length: rate * seconds }, (_, i) => Math.sin(2 * Math.PI * f * i / rate) * size);
  // The standard's own check: a 997 Hz tone at full scale on one channel reads -3.01 LUFS.
  assert(Math.abs(loudnessOf(sine(997, 1, 5), rate) + 3.01) < 0.05, loudnessOf(sine(997, 1, 5), rate));
  assert(Math.abs(loudnessOf(sine(997, 0.1, 5), 48000) + 23.01) < 0.05);
  // Samples that miss the top of the wave: a quarter of the rate, 45 degrees off.
  assert(Math.abs(truePeak(Float32Array.from({ length: 4800 }, (_, i) => Math.sin(Math.PI / 2 * i + Math.PI / 4) * 0.5)) + 6.02) < 0.3);
  // Something like a song: plucked notes of uneven loudness over quiet noise.
  let seed = 3; const noise = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
  const song = Int16Array.from({ length: rate * 20 }, (_, i) => { const t = i / rate, at = t % 0.5, n = Math.floor(t * 2), f = [110, 165, 220, 147][n % 4]; return 3200 * (0.5 + 0.5 * ((n * 7) % 5) / 4) * Math.exp(-at * 5) * [1, 2, 3, 5, 9].reduce((s, k) => s + Math.sin(2 * Math.PI * f * k * t) / k, 0) + noise() * 30; });
  assert(!finishing(undefined) && !finishing(START_FINISH));
  for (const target in TARGETS) {
    const { sound, report } = finish(song, rate, { master: { on: true, target, style: 'warm' } }), x = Float32Array.from(sound, v => v / 32768);
    assert.equal(sound.length, song.length);
    assert(Math.abs(loudnessOf(x, rate) - TARGETS[target][1]) < 0.3, `${target} ${loudnessOf(x, rate)} ${JSON.stringify(report)}`);
    assert(truePeak(x) <= -0.95, `${target} ${truePeak(x)}`);
  }
  const quiet = finish(new Int16Array(rate), rate, { master: { on: true, target: 'streaming', style: 'balanced' } });
  assert(quiet.report === null && quiet.sound.every(v => v === 0));
  // The old machines keep the length and the loudness, and never clip.
  for (const kind in TAPES) {
    const { sound } = finish(song, rate, { tape: { on: true, kind, amount: 100 } }), rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    assert.equal(sound.length, song.length);
    assert(Math.abs(20 * Math.log10(rms(sound) / rms(song))) < 1.5, `${kind} ${rms(sound)} ${rms(song)}`);
    assert(sound.some((v, i) => Math.abs(v - song[i]) > 300), kind);
  }
});

test('panning moves a channel across without changing its strength, and mastering keeps it there', async () => {
  const { finish, loudnessOf, truePeak } = await import('../master.js');
  const rate = 48000, tone = (f, size) => Int16Array.from({ length: rate * 6 }, (_, i) => Math.sin(2 * Math.PI * f * i / rate) * size * (0.4 + 0.6 * Math.abs(Math.sin(i / 9000))));
  const track = (samples, pan, volume = 1) => ({ samples, sampleRate: rate, offset: 0, volume, pan }), power = x => x.reduce((s, v) => s + v * v, 0) / x.length, a = tone(440, 5000), b = tone(900, 5000);
  const sides = (...tracks) => m.unweave(m.stereoMix(tracks, rate), 2);
  const middle = sides(track(a, 0)), left = sides(track(a, -100)), part = sides(track(a, 50));
  assert.deepEqual(middle[0], middle[1]);
  assert(Math.abs(power(middle[0]) / power(a) - 1) < 0.01);
  assert(left[1].every(v => v === 0));
  for (const [l, r] of [left, part]) assert(Math.abs((power(l) + power(r)) / (2 * power(a)) - 1) < 0.01);
  assert(power(part[1]) > 2 * power(part[0]));
  const woven = m.stereoMix([track(a, -60), track(b, 60)], rate);
  assert.deepEqual(m.weave(m.unweave(woven, 2)), woven);
  assert.equal(m.toMono(woven, 2).length, a.length);
  const header = new DataView(m.wavHeader(400, rate, 2));
  assert.deepEqual([header.getUint16(22, true), header.getUint32(28, true), header.getUint16(32, true)], [2, rate * 4, 4]);
  const { sound } = finish(woven, rate, { master: { on: true, target: 'streaming', style: 'balanced' }, tape: { on: true, kind: 'cassette', amount: 40 } }, 2);
  assert.equal(sound.length, woven.length);
  const done = m.unweave(sound, 2).map(x => Float32Array.from(x, v => v / 32768)), before = m.unweave(woven, 2);
  assert(Math.abs(loudnessOf(done, rate) + 14) < 0.3, loudnessOf(done, rate));
  assert(truePeak(done) <= -0.95, truePeak(done));
  assert(Math.abs(10 * Math.log10(power(done[0]) / power(done[1])) - 10 * Math.log10(power(before[0]) / power(before[1]))) < 1);
});

test('the sound check measures the delay under noise, and says so when it cannot', async () => {
  const { chirp, measureDelay } = await import('../chirp.js');
  const rate = 48000, wave = chirp(rate), starts = Array.from({ length: 8 }, (_, i) => 4800 + i * 28800);
  let seed = 7; const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5;
  for (const [delay, size] of [[0.0125, 0.3], [0.187, 0.05], [0.31, 0.3]]) {
    const heard = new Float32Array(rate * 6).map(() => noise() * 0.04);
    for (const s of starts) wave.forEach((v, i) => { heard[s + Math.round(delay * rate) + i] -= v * size; });
    assert(Math.abs(measureDelay(heard, starts, rate) - delay) < 0.0002, delay);
  }
  assert.equal(measureDelay(new Float32Array(rate * 6).map(() => noise()), starts, rate), null);
  assert.equal(measureDelay(new Float32Array(rate * 6), starts, rate), null);
});

test('a quiet recording is brought up to a good level, and one knock does not stop it', async () => {
  const { levelFor, loudnessOf } = await import('../master.js');
  const rate = 48000, song = size => Int16Array.from({ length: rate * 8 }, (_, i) => Math.sin(i * 0.06) * size * (0.4 + 0.6 * Math.abs(Math.sin(i / 9000))));
  const raised = (x, gain) => Float32Array.from(x, v => m.louder(v / 32768, gain)), quiet = song(700);
  const gain = levelFor(quiet, rate, -16);
  assert(gain > 5 && Math.abs(loudnessOf(raised(quiet, gain), rate) + 16) < 0.3, gain);
  const knock = quiet.slice(); for (let i = 0; i < 30; i++) knock[rate * 4 + i] = 30000;
  assert(Math.abs(levelFor(knock, rate, -16) / gain - 1) < 0.1);
  assert(raised(knock, gain).every(v => Math.abs(v) < 1));
  assert.equal(levelFor(song(20000), rate, -16), 1);
  assert.equal(levelFor(new Int16Array(rate * 3), rate, -16), 1);
  assert.equal(levelFor(Int16Array.from({ length: rate * 3 }, (_, i) => i % 3 - 1), rate, -16), 1);
});

test('what is deleted can leave a gap, so the rest stays in time', () => {
  const rate = 1000, x = new Int16Array(4000).fill(1000), whole = e.startEdit(4, [{ id: 'a', kind: 'verse', time: 3 }]), part = e.isolate(whole, 1, 2);
  assert.deepEqual([part.first, part.last, part.edit.clips.length], [1, 2, 3]);
  const held = e.takeOut(part.edit, 1, 2, true), out = e.renderEdit(x, rate, held);
  assert(e.soundChanged(held, 4));
  assert.deepEqual([out.length, e.lengthOf(held), held.marks[0].time], [4000, 4, 3]);
  assert(out.subarray(1000, 2000).every(v => v === 0));
  assert(out.subarray(0, 970).every(v => v === 1000) && out.subarray(2030).every(v => v === 1000));
  // A long fade beside a gap never lets what was deleted be heard.
  assert(e.renderEdit(x, rate, e.setFade(e.setFade(held, 1, 0.5), 2, 0.5)).subarray(1000, 2000).every(v => v === 0));
  const over = e.takeOut(part.edit, 1, 2, false);
  assert.deepEqual([e.renderEdit(x, rate, over).length, over.marks.at(-1).time], [3000, 2]);
  assert(!e.soundChanged(e.fillGap(held, 1), 4));
  // Two gaps side by side are one silence, even when they come from different places.
  assert.equal(e.renderEdit(x, rate, { ...held, clips: [held.clips[0], held.clips[1], { ...held.clips[1], from: 0, to: 0.5 }, held.clips[2]] }).length, 4500);
  // Near a cut, a selection goes to it.
  assert.equal(e.isolate(part.edit, 1.02, 2.03).edit, part.edit);
  assert.equal(e.isolate(whole, 1, 1.01), null);
  assert.deepEqual([e.isolate(whole, 0, 4).first, e.isolate(whole, 0, 4).last], [0, 1]);
});
test('trimming one track of several never moves the rest', () => {
  const whole = e.startEdit(4, []), spots = edit => e.placed(edit).map(c => [c.silent ? 'gap' : 'sound', +c.start.toFixed(3), +c.end.toFixed(3)]);
  const front = e.trimInPlace(whole, 0, 'from', 1);
  assert.deepEqual(spots(front), [['gap', 0, 1], ['sound', 1, 4]]);
  assert.deepEqual(spots(e.trimInPlace(front, 1, 'from', 0.5)), [['gap', 0, 0.5], ['sound', 0.5, 4]]);
  assert(!e.soundChanged(e.trimInPlace(front, 1, 'from', -3), 4));
  const held = e.takeOut(e.isolate(whole, 1, 2).edit, 1, 2, true);
  assert.deepEqual(spots(e.trimInPlace(held, 0, 'to', 1.5)), [['sound', 0, 1.5], ['gap', 1.5, 2], ['sound', 2, 4]]);
  assert(!e.soundChanged(e.trimInPlace(held, 0, 'to', 9), 4));
  assert.deepEqual(spots(e.trimInPlace(whole, 0, 'to', 3)), [['sound', 0, 3], ['gap', 3, 4]]);
});
test('auto crossfade listens to the cut', () => {
  const rate = 1000, tone = Int16Array.from({ length: 6000 }, (_, i) => 8000 * Math.sin(i)), over = x => { const p = e.isolate(e.startEdit(6, []), 2, 4); return e.autoFades(x, rate, e.takeOut(p.edit, p.first, p.last, false)); };
  const quiet = tone.slice().fill(0, 1800, 4300), struck = tone.slice().fill(0, 3000, 4000);
  const long = e.fadeAt(over(tone), 1), hush = e.fadeAt(over(quiet), 1), hit = e.fadeAt(over(struck), 1);
  assert(long > 0.1 && hush < 0.05 && hit < 0.05, [long, hush, hit].join());
  // One set by hand is left alone.
  assert.equal(e.fadeAt(e.autoFades(tone, rate, e.setFade(over(tone), 1, 1)), 1), 1);
});

test('a session survives the trip, and only what is new is added', async () => {
  const { news, pack, squeeze, unpack, unsqueeze } = await import('../trade.js');
  const make = (n, f) => Int16Array.from({ length: n }, (_, i) => f(i));
  const sounds = [make(50001, i => 9000 * Math.sin(i / 20) + (i * 7919 % 97)), make(5000, i => i % 2 ? 32767 : -32768), make(4097, () => 0), make(1, () => -32768), make(9000, () => Math.random() * 65536 - 32768)];
  for (const s of sounds) assert.deepEqual(unsqueeze(squeeze(s), s.length), s);
  assert.ok(squeeze(sounds[0]).length < sounds[0].length * 1.4);
  const channel = (sound, track, more) => ({ sound, track, kin: [sound], sampleRate: 48000, name: `Track ${track}`, ...more });
  const about = { trade: 'x1', from: 'Sam', message: 'hi', song: { title: 'T', lyrics: 'la', bpm: 9999, key: { tonic: 99 } }, take: { id: 't', title: 'Take 1', marks: [{ kind: 'verse', time: 0 }, { kind: '<b>', time: 1 }], channels: [channel('a', 1), channel('b', 2, { volume: Infinity, pan: -9 })] } };
  const bytes = new Uint8Array(await new Blob(pack(about, [{ id: 'a', samples: sounds[0] }, { id: 'b', samples: sounds[1] }])).arrayBuffer()), got = unpack(bytes, ['verse']);
  assert.deepEqual(got.sounds.get('b').samples, sounds[1]);
  assert.deepEqual([got.song.bpm, got.song.key, got.take.marks.length, got.take.channels[1].volume, got.take.channels[1].pan], [240, null, 1, 1, -1]);
  assert.throws(() => unpack(bytes.slice(0, -50), ['verse']));
  assert.throws(() => unpack(new Uint8Array(100), ['verse']));
  const mine = [{ track: 1, ids: ['a'], highest: 1 }, { track: 2, ids: ['m'], highest: 2 }], c = (id, track, kin = []) => ({ id, track, name: `Track ${track}`, kin: [id, ...kin] });
  const found = news(mine, [c('a', 1), c('new', 2), c('redo', 2, ['m']), c('old', 4)], new Set(['old']));
  assert.deepEqual([found.layers.map(l => [l.id, l.track, l.name]), found.takes.map(t => [t.channel.id, t.track, t.channel.number]), found.gone], [[['new', 3, 'Track 3']], [['redo', 2, 3]], 1]);
});

test('the pianos and bass are in tune and die away', async () => {
  globalThis.window ??= {};
  const { strike } = await import('../keys.js'), { findPitch } = await import('../tuner.js');
  const loud = a => Math.sqrt(a.reduce((n, v) => n + v * v, 0) / a.length);
  for (const [kind, midi] of [['piano', 36], ['piano', 60], ['piano', 79], ['electric', 40], ['electric', 64], ['bass', 28], ['bass', 43]]) {
    const sound = strike(kind, midi, 48000), cents = 1200 * Math.log2(findPitch(sound.subarray(4800, 4800 + 8192), 48000) / (440 * 2 ** ((midi - 69) / 12)));
    assert.ok(Math.abs(cents) < 8, `${kind} ${midi} is ${cents} cents out`);
    assert.ok(sound.every(v => Math.abs(v) <= 0.9001));
    assert.ok(loud(sound.subarray(48000, 52800)) < loud(sound.subarray(0, 4800)) * 0.75);
    assert.ok(Math.abs(sound.at(-1)) < 1e-3);
  }
});

test('every recording the keyboard asks for is there', async () => {
  const { readdirSync } = await import('node:fs'), have = kind => readdirSync(new URL(`../sounds/${kind}`, import.meta.url)).sort();
  const wanted = list => list.flatMap(n => [0, 1, 2].map(t => `${n}-${t}.mp3`)).sort();
  const { TAPES, FOLDERS } = await import('../keys.js');
  for (const kind of ['piano', 'electric', 'bass']) assert.deepEqual(have(FOLDERS[kind]), wanted(TAPES[kind]));
});

test('timings stay with their lines', async () => {
  const f = await import('../follow.js'), song = '[Verse]\n[Am]One little line\n\nTwo is next\nThree to go', rows = f.sungRows(song), saved = rows.map((r, i) => ({ text: r.text, time: i * 4 + 1 }));
  assert.deepEqual(rows.map(r => r.index), [1, 3, 4]);
  assert.deepEqual(f.timesFor(rows, saved), [1, 5, 9]);
  assert.deepEqual(f.timesFor(f.sungRows(song.replace('Two is next', 'Something else')), saved), [1, 5, 9]);
  assert.deepEqual(f.timesFor(f.sungRows(song.replace('Two', 'A new one\nTwo')), saved), [1, null, 5, 9]);
  assert.deepEqual(f.timesFor(rows, undefined), [null, null, null]);
  assert.deepEqual([0, 1, 4.9, 5, 99].map(t => f.rowAt([1, 5, 9], t)), [-1, 0, 0, 1, 2]);
  assert.equal(f.rowAt([1, null, 9], 6), 0);
  // The middle four seconds cut out, then the ends swapped over.
  const cut = { clips: [{ from: 0, to: 4, fade: 0 }, { from: 8, to: 12, fade: 0 }], fadeOut: 0, marks: [] };
  assert.deepEqual(f.moveTimes(saved, cut).map(s => s.time), [1, 5]);
  assert.deepEqual(f.moveTimes(saved, { ...cut, clips: cut.clips.toReversed() }).map(s => [s.text, s.time]), [['Three to go', 1], ['One little line', 5]]);
});

test('words light up one at a time', async () => {
  const f = await import('../follow.js'), rows = f.sungRows('One two three four\nNot timed\nFive six\nSeven eight');
  const made = f.wordsFor(rows, [{ text: 'One two three four', time: 2, words: [2, null, 4, null] }, { text: 'Five six', time: 6 }, { text: 'Seven eight', time: 9 }]);
  assert.equal(made[1], null);
  assert.deepEqual([made[0][0], made[0][2], made[2][0], made[3][0]], [2, 4, 6, 9]);
  for (const [row, end] of [[0, 6], [2, 9], [3, 12]]) made[row].forEach((t, i) => assert(t > (made[row][i - 1] ?? -1) && t < end));
  const heard = f.matchHeard(f.sungRows('Don’t stop — now'), [['dont', 1], ['stop', 2], ['now', 4]].map(([word, time]) => ({ word, time })));
  assert.deepEqual(heard[0].words, [1, 2, null, 4]);
  assert.deepEqual(f.wordsFor(f.sungRows('Don’t stop — now'), heard)[0].filter((t, i) => i !== 2), [1, 2, 4]);
});

test('chords go above the right words, and can be changed', async () => {
  const f = await import('../follow.js'), song = '[Verse]\nOne two three four\n[G]Not timed\nFive six';
  const rows = f.sungRows(song), made = f.placeChords(song, rows, [2, null, 6], [{ time: 0, name: 'Am' }, { time: 3.2, name: 'F' }, { time: 6.1, name: 'C' }, { time: 9, name: 'G' }], 10);
  assert.equal(made, '[Verse]\n[Am]One two [F]three four\n[G]Not timed\n[C]Five six[G]');
  assert.deepEqual(f.sungRows(made).map(r => r.text), rows.map(r => r.text));
  assert.equal(f.changeChord(made, 1, 1, { name: 'Dm7' }).split('\n')[1], '[Am]One two [Dm7]three four');
  assert.equal(f.changeChord(made, 1, 1, { by: -1 }).split('\n')[1], '[Am]One [F]two three four');
  assert.equal(f.changeChord(made, 1, 0, null).split('\n')[1], 'One two [F]three four');
  assert.equal(f.changeChord(made, 1, 0, { by: -1 }), made);
});

test('words heard while singing become lines, or find the ones already written', async () => {
  const f = await import('../follow.js'), say = (text, from) => text.split(' ').map((word, i) => ({ word, time: from + i * 0.4 }));
  const heard = [...say('i think im writing a song', 2), ...say('and its all about you', 7)];
  assert.deepEqual(f.linesOf(heard), [{ text: 'I think im writing a song', time: 2, words: heard.slice(0, 6).map(h => h.time) }, { text: 'And its all about you', time: 7, words: heard.slice(6).map(h => h.time) }]);
  assert.deepEqual(f.linesOf([['so', 0, 3], ['long,', 3.1, 4], ['my', 4.6, 4.8], ['old', 4.8, 5], ['friend.', 5, 6], ['Go', 6.1, 7]].map(([word, time, end]) => ({ word, time, end }))).map(l => l.text), ['So long', 'My old friend', 'Go']);
  const found = f.matchHeard(f.sungRows("I think I'm writing a song\nAnd it's about you"), heard);
  assert.deepEqual(found.map(r => r.time), [2, 7]);
  assert.equal(f.matchHeard(f.sungRows('Nothing like it\nAt all whatsoever'), heard), null);
});

test('chords are heard in strumming, in and out of tune', async () => {
  const { detectChords } = await import('../chords.js');
  const names = [[9, true], [5, false], [0, false], [7, false], [2, true], [4, false]], long = 2;
  for (const [cents, noise, strum] of [[0, 0, 0.02], [30, 0.02, 0.03], [-40, 0.01, 0.01]]) {
    // The same strings are fretted again for the next chord, which stops what was ringing on them.
    const song = new Float32Array(names.length * long * rate);
    names.forEach(([root, minor], n) => { for (const hit of [0, 0.5, 1, 1.5]) [-24, -12, 0, minor ? 3 : 4, 7].forEach((step, k) => { const from = Math.round((n * long + hit + k * strum) * rate); pluck(60 + root % 12 + step + cents / 100, 0.9).forEach((v, i) => { if (from + i < (n + 1) * long * rate) song[from + i] += v * 0.5; }); }); });
    for (let i = 0; i < song.length; i++) song[i] += (Math.sin(i * 12.9898) * 43758.5453 % 1) * noise;
    const { chords, sure } = detectChords(song, rate);
    assert.deepEqual(chords.map(c => [c.root, c.minor]), names, `${cents} cents out`);
    chords.forEach((c, n) => assert.ok(Math.abs(c.time - n * long) < 0.3, `change ${n} at ${c.time}`));
    assert.ok(sure > 0.7);
  }
  assert.deepEqual(detectChords(new Float32Array(rate * 3), rate).chords, []);
});

test('every kind of chord can be written, moved and played', async () => {
  const { KINDS, chordName, sameNotes, stepsOf, voicing } = await import('../harmony.js');
  for (const [, kinds] of KINDS) for (const [kind, steps] of kinds) {
    const name = chordName({ root: 1, kind, bass: 8 }, true);
    assert.equal(name, `Db${kind}/Ab`);
    assert.equal(m.parseChord(name).quality, kind);
    assert.equal(m.shiftChord(name, 2, false), `D#${kind}/A#`);
    assert.equal(voicing(name).length, steps.length + 1);
  }
  assert.deepEqual(sameNotes('Am7'), ['C6']);
  assert.deepEqual(sameNotes('Gsus4'), ['Csus2']);
  assert.deepEqual(stepsOf('min7'), stepsOf('m7'));
  assert.equal(voicing('C(what)'), null);
  assert.deepEqual(m.transposeSong({ key: null, capo: 0, lyrics: '[Am7]x', maybe: { Am7: ['C6'] } }, 2), { key: null, capo: 0, lyrics: '[Bm7]x', maybe: { Bm7: ['D6'] }, });
});

test('richer chords are heard, and a bass settles the root', async () => {
  const { detectChords, followBass } = await import('../chords.js'), { chordName } = await import('../harmony.js');
  const play = (chords, long = 2) => {
    const out = new Float32Array(chords.length * long * rate);
    chords.forEach((notes, n) => { for (const hit of [0, 0.5, 1, 1.5]) notes.forEach((midi, k) => { const from = Math.round((n * long + hit + k * 0.012) * rate); pluck(midi, 0.48).forEach((v, i) => { if (from + i < out.length) out[from + i] += v * 0.5; }); }); });
    return out;
  };
  const names = (chords, bass) => detectChords(play(chords), rate, null, bass && followBass(play(bass.map(n => [n])), rate)).chords.map(c => chordName(c));
  const G = [43, 47, 50, 55, 59, 67], Cadd9 = [48, 52, 55, 62, 64], Cmaj7 = [48, 52, 55, 59, 64], Dsus4 = [50, 57, 62, 67], D = [50, 57, 62, 66], Am7 = [45, 52, 55, 60, 64];
  assert.deepEqual(names([G, Cadd9, Dsus4, D, Am7, Cmaj7]), ['G', 'Cadd9', 'Dsus4', 'D', 'Am7', 'Cmaj7']);
  // The same four notes, high up, over two different basses.
  const high = [60, 64, 67, 69];
  assert.deepEqual(names([high], [33]), ['Am7']);
  assert.deepEqual(names([high], [36]), ['C6']);
  assert.deepEqual(names([G, D], [31, 30]), ['G', 'D/F#']);
  assert.ok(detectChords(play([high]), rate).chords[0].others.length);
  // Two notes are a power chord, whatever their overtones suggest, and the lowest string speaks for the root.
  assert.deepEqual(names([[38, 45, 50, 57, 62]]), ['D5']);
  assert.deepEqual(names([[43, 50, 55, 57, 62]]), ['Gsus2']);
  // A chord picked one note at a time is one chord, not one for each note that joins in.
  const picked = new Float32Array(rate * 4);
  [48, 55, 52, 59, 48, 64, 55, 59, 48, 64, 55, 59, 48, 64, 55, 59].forEach((midi, n) => pluck(midi, 1).forEach((v, i) => { const at = Math.round(n * 0.25 * rate) + i; if (at < picked.length) picked[at] += v * 0.5; }));
  assert.deepEqual(detectChords(picked, rate).chords.map(c => chordName(c)), ['Cmaj7']);
});

test('a backup brings everything back, and a broken one is turned away', async () => {
  const { isBackup, makeBackup, openBackup } = await import('../backup.js');
  const sounds = { a: Int16Array.from({ length: 50000 }, (_, i) => Math.sin(i / 20) * 20000), b: Int16Array.from({ length: 9000 }, (_, i) => (i * 7919) % 65536 - 32768), c: new Int16Array(0) };
  const sound = (id, more) => ({ id, sampleRate: 48000, duration: 1, ...more }), about = { songs: [{ id: 's', title: 'Porch Light', lyrics: '[G]Words é', created: 1, maybe: { G: ['Em7'] } }],
    takes: [sound('t', { sound: 'a', songId: 's', title: 'Take 1', created: 2, marks: [], peaks: [0.5], times: [{ text: 'Words', time: 1 }], layers: [sound('b', { name: 'Bass', volume: 0.7, others: [sound('c')] })] })] };
  const file = await makeBackup(about, ['a', 'b', 'c'], async id => sounds[id]), held = await openBackup(file);
  assert.ok(await isBackup(file));
  assert.deepEqual(held.songs, about.songs);
  assert.deepEqual(held.takes, about.takes);
  assert.deepEqual(held.soundsOf(held.takes[0]), ['a', 'b', 'c']);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(await held.soundOf(id), sounds[id]);
  await assert.rejects(openBackup(file.slice(0, file.size - 5)));
  await assert.rejects(openBackup(new Blob(['something else entirely, which is long enough to look at'])));
  // A take whose sound is missing is left out, and said to be.
  const short = await openBackup(await makeBackup(about, ['a', 'b'], async id => sounds[id]));
  assert.deepEqual([short.takes.length, short.missing], [0, 1]);
});

test('rhymes, near rhymes, and words nobody listed', async () => {
  const { readFileSync } = await import('node:fs'), { rhymer, wordAt } = await import('../rhymes.js'), find = rhymer(readFileSync(new URL('../rhymes.txt', import.meta.url), 'utf8'));
  const light = find('Light,');
  for (const w of ['night', 'right', 'tonight']) assert.ok(light.exact.includes(w), w);
  assert.ok(!light.exact.includes('light') && !light.exact.some(w => light.near.includes(w)));
  assert.ok(find('time').near.includes('fine') && !find('time').exact.includes('fine'));
  assert.ok(find('runnin’').exact.includes('stunning'));
  assert.ok(find('Alabama').exact.includes('mama'));
  assert.deepEqual([find('zzz').exact, find('').exact], [[], []]);
  const song = '[Verse]\n[Am]Walking in the [F]light\n\n[C]';
  assert.deepEqual([song.length, 20, song.indexOf('light') + 5, 2, 0].map(at => wordAt(song, at)), ['light', 'in', 'light', '', '']);
});

test('the organ is driven harder without getting much louder', async () => {
  const { tubeAt } = await import('../keys.js'), steps = [0, 0.25, 0.5, 0.75, 1].map(tubeAt);
  assert.equal(steps[0].driven, 1); assert.equal(steps[0].level, 1);
  steps.slice(1).forEach((s, i) => assert(s.driven > steps[i].driven && s.level < steps[i].level));
});

test('the drummer keeps time', async () => {
  const { Drummer, GROOVES, barOf, soundFor } = await import('../drums.js'), { KIT } = await import('../grooves.js');
  for (const [feel, g] of Object.entries(GROOVES)) {
    for (let bar = 0; bar < 9; bar++) for (const hit of barOf(feel, bar)) {
      const { spot, level } = soundFor(hit);
      assert(hit.beat > -0.5 && hit.beat < g.beats && spot[1] > 0 && level > 0 && level <= 1, `${feel} ${JSON.stringify(hit)}`);
      assert(KIT[hit.piece].flat().includes(spot));
    }
    // However often it is asked to carry on, every hit comes once and in the same place.
    const played = steps => { const out = [], drummer = new Drummer(null, null, null); drummer.hit = (hit, time) => out.push(`${hit.piece} ${time.toFixed(4)}`); for (const until of steps) drummer.play(feel, 1, 0.5, until); return out; };
    const end = 1 + 0.5 * g.beats * 17, once = played([end]), often = played([...Array.from({ length: Math.ceil(end * 10) }, (_, i) => i / 10).filter(t => t < end), end]);
    assert.deepEqual(often, once);
    assert.equal(once.length, Array.from({ length: 17 }, (_, bar) => barOf(feel, bar).length).reduce((a, b) => a + b) + barOf(feel, 17).filter(h => h.beat < 0).length);
  }
});

test('the chord recognizer is fed and understood', async () => {
  const e = await import('../ears.js'), { readFile } = await import('node:fs/promises');
  const file = await readFile(new URL('../vendor/chords-1/cqt-plan.bin', import.meta.url)), plan = e.readPlan(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  // A4 is 45 semitones above C1, and there are two rows to each.
  const tones = e.tonesOf(Float32Array.from({ length: e.RATE * 2 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / e.RATE)), plan), middle = [...tones.subarray(10 * 144, 11 * 144)];
  assert.equal(middle.indexOf(Math.max(...middle)), 90);
  const count = 60, said = new Float32Array(count * 170), say = (from, to, i) => { for (let t = from; t < to; t++) said[t * 170 + i] = 8; };
  // C, one stray frame of something else, Am7, then nothing.
  say(0, 30, 1); said[12 * 170 + 1] = 0; said[12 * 170 + 30] = 8; say(30, 50, 9 * 14 + 6); say(50, 60, 169);
  const { chords, sure } = e.chordsFrom(said, count);
  assert.deepEqual(chords.map(c => [c.root, c.kind]), [[0, ''], [9, 'm7']]);
  assert(Math.abs(chords[1].time - 30 * 2048 / e.RATE) < 0.01 && sure > 0.9 && chords[0].others.length === 5);
  const low = e.chordsFrom(said, count, { bass: Array.from({ length: 30 }, (_, t) => ({ time: t * 2048 / e.RATE, note: 4 })) });
  assert.equal(low.chords[0].bass, 4);
});

test('a sung track is got ready to be written down', async () => {
  const t = await import('../transcribe.js'), R = t.RATE;
  // A vowel is a buzz with two loud places in it.
  const vowel = (seconds, [f1, f2], pitch = 180) => Float32Array.from({ length: seconds * R }, (_, i) => { let v = 0; for (let n = 1; n * pitch < 4000; n++) v += Math.sin(2 * Math.PI * n * pitch * i / R + Math.sin(i / R * 30) * 0.1 * n) * (Math.exp(-(((n * pitch - f1) / 150) ** 2)) + 0.6 * Math.exp(-(((n * pitch - f2) / 200) ** 2)) + 0.01); return v * 0.15; });
  const join = (...parts) => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }, quiet = s => new Float32Array(s * R);
  const ah = [700, 1200], ee = [300, 2300], sung = join(quiet(1), vowel(0.3, ee), vowel(3, ah), vowel(0.3, ee), quiet(2), vowel(0.5, ah), quiet(1));
  const found = t.phrases(sung);
  assert.equal(found.length, 2);
  assert(Math.abs(found[0].from - 1) < 0.05 && Math.abs(found[0].to - 4.6) < 0.05);
  assert.deepEqual(t.phrases(quiet(3)), []);
  // The held note loses its middle, and times after it still come back right.
  const short = t.shorten(sung), gone = (sung.length - short.samples.length) / R;
  assert(gone > 2 && gone < 2.8, `${gone}`);
  assert.equal(short.back(1), 1);
  assert(Math.abs(short.back(6.6 - gone) - 6.6) < 0.001);
  const quick = join(vowel(0.3, ee), vowel(0.3, ah), vowel(0.3, ee));
  assert.equal(t.shorten(quick).samples.length, quick.length);
  const long = t.pieces(join(...Array.from({ length: 20 }, () => [vowel(2, ah), quiet(0.6)]).flat()));
  assert(long.length > 1 && long.every((p, i) => p.to - p.from < 25 && p.from >= (long[i - 1]?.to ?? 0)));
  const words = t.tidy([{ text: ' [Music]', timestamp: [0, 1] }, { text: ' Stay,', timestamp: [0.1, 0.5] }, { text: ' ♪', timestamp: [0.5, 0.6] }, { text: ' now', timestamp: [0.6, 0.9] }], { from: 1, to: 4.6, back: x => x > 0.4 ? x + 2 : x });
  assert.deepEqual(words.map(w => w.word), ['Stay,', 'now']);
  assert(Math.abs(words[0].time - 1.1) < 1e-9 && Math.abs(words[0].end - 3.5) < 1e-9);
  assert.equal(t.hold(words, found)[0].end, words[1].time);
  assert(Math.abs(t.hold(words, found)[1].end - 4.6) < 0.05);
});

test('bars of drums are counted, and drawn where they are hit', async () => {
  const { GROOVES, barsIn, loudAt } = await import('../drums.js');
  for (const [feel, { beats }] of Object.entries(GROOVES)) for (const n of [1, 4, 8, 32]) assert.equal(barsIn(feel, 97, n * beats * 60 / 97), n);
  assert.equal(barsIn('rock', 100, 6.6), 3);
  assert.equal(loudAt('rock', 100, -1), 0);
  for (let t = 0; t < 20; t += 0.05) { const v = loudAt('rock', 100, t); assert(v >= 0 && v <= 1); }
  assert(loudAt('rock', 100, 0.02) > 0.2);
});

test('the drummer goes to a friend as the drummer', async () => {
  const { news } = await import('../trade.js');
  const sound = c => ({ id: c, kin: [c], track: 0, name: 'Drums', drums: 'rock', beat: { sound: c, bpm: 100 } });
  const main = { track: 1, ids: ['a'], highest: 1 };
  assert.deepEqual(news([main], [sound('d')], new Set()).layers.map(l => [l.track, l.drums]), [[0, 'rock']]);
  const second = news([main, { track: 0, ids: ['mine'], highest: 1 }], [sound('d')], new Set()).layers[0];
  assert.deepEqual([second.track, second.drums, second.name], [2, undefined, 'Drums']);
});

test('folk is brushes on the snare, with no cymbals', async () => {
  const { GROOVES, barOf } = await import('../drums.js'), hits = GROOVES.folk.bars.flatMap((_, bar) => barOf('folk', bar));
  assert.deepEqual([...new Set(hits.map(h => h.piece))].sort(), ['brush', 'kick']);
  // The slaps are on two and four.
  const slaps = hits.filter(h => h.piece === 'brush' && h.loud > 75);
  assert(slaps.length >= 15 && slaps.every(h => Math.abs(h.beat % 2 - 1) < 0.1));
});

test('the graphic equalizer does what its sliders say', async () => {
  const { FLAT, GRAPHICS, OCTAVES, graphic, response } = await import('../effects.js'), { finish, finishing, polished } = await import('../master.js');
  for (const all of Object.values(GRAPHICS)) assert.equal(all.length, 10);
  OCTAVES.forEach((f, i) => { const got = response(graphic(FLAT.with(i, 6)), OCTAVES); assert(Math.abs(got[i] - 6) < 0.3, `${f} ${got[i]}`); if (i < 8) got.forEach((g, n) => Math.abs(n - i) > 2 && assert(Math.abs(g) < 0.6)); });
  const rate = 44100, tone = f => Int16Array.from({ length: rate }, (_, i) => 3000 * Math.sin(2 * Math.PI * f * i / rate)), size = x => Math.sqrt(x.slice(rate / 2).reduce((a, v) => a + v * v, 0));
  const change = (f, gains, count = 1) => { const x = tone(f); return 20 * Math.log10(size(finish(x, rate, { graphic: { on: true, gains } }, count).sound) / size(x)); };
  assert(Math.abs(change(1000, FLAT.with(5, 6)) - 6) < 0.2 && Math.abs(change(125, FLAT.with(2, -9)) + 9) < 0.3);
  assert(Math.abs(change(4000, FLAT.with(2, 9))) < 0.1);
  // Turned all the way up it still doesn't break up.
  const loud = Int16Array.from(tone(1000), v => v * 9);
  assert(Math.max(...finish(loud, rate, { graphic: { on: true, gains: FLAT.with(5, 12) } }).sound) < 32767);
  assert(!finishing({ graphic: { on: true, gains: FLAT } }) && !finishing({ graphic: { on: false, gains: FLAT.with(1, 3) } }) && finishing({ graphic: { on: true, gains: FLAT.with(1, 3) } }) && !polished({ graphic: { on: true, gains: FLAT.with(1, 3) } }));
});

test('thirty-one bands sound like the ten they came from, and the RTA sees where a note is', async () => {
  const { FLAT, GRAPHICS, OCTAVES, THIRDS, graphic, regraph, response } = await import('../effects.js'), { analyzer } = await import('../rack.js');
  assert.equal(THIRDS.length, 31);
  for (const all of Object.values(GRAPHICS)) {
    const many = regraph(all, 31), want = response(graphic(all), THIRDS), got = response(graphic(many), THIRDS);
    want.forEach((w, i) => assert(Math.abs(w - got[i]) < 0.8, `${THIRDS[i]} ${w} ${got[i]}`));
    response(graphic(regraph(many, 10)), OCTAVES).forEach((g, i) => assert(Math.abs(g - response(graphic(all), [OCTAVES[i]])[0]) < 1));
  }
  assert.deepEqual(regraph(FLAT, 31), THIRDS.map(() => 0));
  const notch = regraph(THIRDS.map((_, i) => i === 20 ? -12 : 0), 10);
  assert(notch[6] < -2 && notch[6] > -9, String(notch));
  const look = analyzer();
  for (const rate of [44100, 48000]) for (const i of [3, 7, 13, 17, 23, 28]) {
    const f = THIRDS[i], seen = look(Int16Array.from({ length: rate }, (_, n) => 16000 * Math.sin(2 * Math.PI * f * n / rate)), rate, 0.5);
    assert.equal(seen.indexOf(Math.max(...seen)), i, `${f} at ${rate}`);
    assert(seen[i] > 0.8 && seen[i] < 1 && seen.every((v, n) => Math.abs(n - i) < 4 || v < 0.45), `${f} ${seen.map(v => v.toFixed(2))}`);
  }
  assert(look(new Int16Array(44100), 44100, 0.5).every(v => v === 0));
});

test('what is heard while a dial moves is the same as the finished sound', async () => {
  const { LiveMix } = await import('../live-worklet.js'), { BANDS, PRESETS, FLAT, applyEffects, graphic } = await import('../effects.js');
  const rate = 44100, n = rate * 3, samples = Int16Array.from({ length: n }, (_, i) => 5000 * Math.sin(i * 0.03) * (i % 9000 < 3000 ? 1 : 0.2) + 1500 * Math.sin(i * 0.41)), rest = { samples: Int16Array.from({ length: n }, (_, i) => 2000 * Math.sin(i * 0.011)), sides: 1, rate };
  const flat = BANDS.map(b => ({ ...b, gain: 0, q: 1 })), whole = graphic(FLAT).bands, L = new Float32Array(128), R = new Float32Array(128);
  for (const fx of [{}, { eq: PRESETS.eq['Clear voice'] }, { comp: PRESETS.comp.Steady }, { reverb: PRESETS.reverb.Hall }, { eq: PRESETS.eq.Warm, comp: PRESETS.comp.Squash, reverb: PRESETS.reverb.Room }]) {
    const on = Object.fromEntries(Object.entries(fx).map(([k, v]) => [k, { ...v, on: true }])), want = applyEffects(samples, rate, on), live = new LiveMix(rate);
    live.take({ rest, channel: { samples, rate, offset: 0, left: 0.8, right: 0.8 }, fx: { eq: fx.eq?.bands || flat, comp: fx.comp || null, reverb: fx.reverb || null }, whole, lift: 1 });
    live.take({ at: 1.5, time: 10 });
    let now = 10, calls = 0;
    while (!live.catchUp(now, L, R)) { now += 128 / rate; assert(++calls < 200); }
    let off = 0, size = 0;
    for (let b = 0; b < 250; b++) { const from = Math.round(live.at * rate); live.fill(L, R); if (b > 20) for (let i = 0; i < 128; i++) { const w = (want[from + i] * 0.8 + rest.samples[from + i]) / 32768; off += (w - L[i]) ** 2; size += w * w; } }
    assert(off / size < 0.01, `${Object.keys(fx)} ${off / size}`);
  }
  // Turning a dial doesn't crackle: no step from one sample to the next is much bigger than the sound's own.
  const live = new LiveMix(rate), low = Int16Array.from({ length: n }, (_, i) => 8000 * Math.sin(i * 0.02));
  live.take({ rest: { samples: new Int16Array(n), sides: 1, rate }, channel: { samples: low, rate, offset: 0, left: 1, right: 1 }, fx: { eq: flat, comp: null, reverb: null }, whole, lift: 1 });
  live.take({ at: 0, time: 0 }); live.catchUp(0, L, R);
  let last = 0, jump = 0;
  for (let b = 0; b < 600; b++) { if (b > 50 && b % 6 === 0) live.take({ fx: { eq: flat.map((f, i) => i === 1 ? { ...f, pitch: 6 + b / 120, gain: 12 } : f), comp: null, reverb: null } }); live.fill(L, R); for (const v of L) { jump = Math.max(jump, Math.abs(v - last)); last = v; } }
  assert(jump < 8000 / 32768 * 0.02 * 4.6, String(jump));
});

test('moving faders and pans sounds like the mix it will become', async () => {
  const { LiveMix } = await import('../live-worklet.js'), { stereoMix } = await import('../music.js'), { FLAT, graphic } = await import('../effects.js'), rate = 44100, n = rate * 2;
  const one = Int16Array.from({ length: n }, (_, i) => 4000 * Math.sin(i * 0.03)), two = Int16Array.from({ length: n }, (_, i) => 3000 * Math.sin(i * 0.07)), law = (v, pan) => [Math.cos, Math.sin].map(f => v * Math.SQRT2 * f((pan / 100 + 1) * Math.PI / 4));
  const live = new LiveMix(rate), L = new Float32Array(128), R = new Float32Array(128);
  live.take({ rest: { samples: new Int16Array(0), sides: 1, rate }, channel: null, parts: [{ samples: one, rate, offset: 0 }, { samples: two, rate, offset: 0.1 }], levels: [law(1, 0), law(1, 0)], fx: { eq: [], comp: null, reverb: null }, whole: graphic(FLAT).bands, lift: 1 });
  live.take({ at: 0.5, time: 0 });
  for (let now = 0; !live.catchUp(now, L, R); now += 128 / rate);
  for (let b = 0; b < 20; b++) live.fill(L, R);
  live.take({ levels: [law(0.5, -60), law(1.2, 40)] });
  for (let b = 0; b < 60; b++) live.fill(L, R);
  const from = Math.round(live.at * rate), want = stereoMix([{ samples: one, sampleRate: rate, offset: 0, volume: 0.5, pan: -60 }, { samples: two, sampleRate: rate, offset: 0.1, volume: 1.2, pan: 40 }], rate, 2);
  live.fill(L, R);
  for (let i = 0; i < 128; i++) assert(Math.abs(L[i] * 32767 - want[2 * (from + i)]) < 6 && Math.abs(R[i] * 32767 - want[2 * (from + i) + 1]) < 6, `${i} ${L[i] * 32767} ${want[2 * (from + i)]}`);
});

test('a loop that is recorded over is cut into takes', async () => {
  const { beatsOf, cutRounds, easeEnds, punchIn, tidyLoop } = await import('../rounds.js'), near = (a, b) => a.forEach((v, i) => assert(Math.abs(v - b[i]) < 1e-9, `${a} ${b}`));
  near(tidyLoop([1.1, 4.9], 20, 0.5), [1, 5]); near(tidyLoop([0, 9.7], 9.7, 0.5), [0, 10]); near(tidyLoop([1.1, 4.9], 20, null), [1.1, 4.9]); near(tidyLoop([2, 2.1], 20, 0.5), [2, 2.5]);
  const beats = beatsOf(1, 2, 0.5), got = Array.from({ length: 6 }, () => beats.next().value);
  near(got.map(b => b[0]), [0, 0.5, 1, 1.5, 2, 2.5]); near(got.map(b => b[1]), [2, 3, 4, 5, 2, 3]);
  assert.deepEqual(cutRounds(1000, 300, 10), { cuts: [[0, 300], [300, 600], [600, 900], [900, 1000]], full: 3 });
  assert.equal(cutRounds(950, 300, 10).cuts.length, 3); assert.deepEqual(cutRounds(100, 300, 10), { cuts: [[0, 100]], full: 0 });
  const old = new Int16Array(1000).fill(100), piece = new Int16Array(200).fill(-500), put = punchIn(old, piece, 300, 1000);
  assert.equal(put.samples.length, 1000); assert.equal(put.samples[299], 100); assert.equal(put.samples[400], -500); assert.equal(put.samples[500], 100); assert.equal(put.before, 0);
  const past = punchIn(old, piece, 900, 1000); assert.equal(past.samples.length, 1100); assert.equal(past.samples[1000], -500);
  const early = punchIn(old, piece, -50, 1000); assert.equal(early.before, 50); assert.equal(early.samples.length, 1050); assert.equal(early.samples[200], 100); assert.equal(early.samples[60], -500);
  assert.equal(easeEnds(piece, 1000)[0], 0); assert.equal(easeEnds(piece, 1000)[100], -500);
});

test('the gain reduction meter shows how far the compressor turns it down', async () => {
  const { CUTS, applyEffects, cutsFor } = await import('../effects.js'), rate = 44100, loud = 16384, samples = Int16Array.from({ length: rate * 2 }, (_, i) => (i < rate ? loud : 30) * Math.sin(i * 0.05)), fx = { comp: { on: true, threshold: -26, ratio: 4, attack: 5, release: 100, makeup: 0 } }, cuts = cutsFor(samples, rate, fx), sound = applyEffects(samples, rate, fx, cuts);
  // 20 dB over at 4 to 1 is 15 dB less.
  assert(Math.abs(cuts[CUTS * 0.8] - 15) < 0.5, String(cuts[CUTS * 0.8])); assert(cuts[CUTS * 1.9] < 0.1);
  const top = Math.max(...sound.slice(rate * 0.7, rate * 0.9)); assert(Math.abs(20 * Math.log10(loud / top) - cuts[CUTS * 0.8]) < 0.3);
  assert.equal(cutsFor(samples, rate, {}), undefined);
});

test('the gain reduction meter reads the same while a dial moves as it does on the finished sound', async () => {
  const { LiveMix } = await import('../live-worklet.js'), { BANDS, CUTS, FLAT, PRESETS, applyEffects, cutsFor, graphic } = await import('../effects.js'), rate = 44100, n = rate * 4;
  // Hits of different strengths.
  const samples = Int16Array.from({ length: n }, (_, i) => { const t = i % (rate / 2); return [30000, 9000, 20000, 4000][Math.floor(i / (rate / 2)) % 4] * Math.exp(-t / 4000) * Math.sin(t * 0.09); }), fx = { comp: { ...PRESETS.comp.Squash, on: true } }, cuts = cutsFor(samples, rate, fx);
  applyEffects(samples, rate, fx, cuts);
  const live = new LiveMix(rate), L = new Float32Array(128), R = new Float32Array(128);
  live.take({ rest: { samples: new Int16Array(n), sides: 1, rate }, channel: { samples, rate, offset: 0, left: 1, right: 1 }, fx: { eq: BANDS.map(b => ({ ...b, gain: 0, q: 1 })), comp: fx.comp, reverb: null }, whole: graphic(FLAT).bands, lift: 1 });
  live.take({ at: 1.2, time: 0 });
  for (let now = 0; !live.catchUp(now, L, R); now += 128 / rate);
  const seen = new Map();
  while (live.at < 3.5) { const slot = Math.floor(live.at * CUTS); live.fill(L, R); if (Math.floor((live.at - 1e-6) * CUTS) === slot) seen.set(slot, Math.max(seen.get(slot) || 0, live.squeeze.cut)); }
  let worst = 0;
  for (const [slot, v] of [...seen].slice(2, -2)) worst = Math.max(worst, v - cuts[slot]);
  assert(worst < 0.3, `live reads ${worst} dB more`);
  assert(Math.abs(Math.max(...seen.values()) - Math.max(...cuts.slice(CUTS * 1.3, CUTS * 3.4))) < 0.6);
});

test('the tape machine sounds as strong in the mixer as on the finished song, and swapping the sounds while it plays does not click', async () => {
  const { LiveMix } = await import('../live-worklet.js'), { FLAT, graphic } = await import('../effects.js'), { finish } = await import('../master.js'), rate = 44100, n = rate * 5;
  const one = Int16Array.from({ length: n }, (_, i) => 7000 * Math.sin(i * 0.02) + 2500 * Math.sin(i * 0.19)), L = new Float32Array(128), R = new Float32Array(128), power = (x, scale = 1) => Math.sqrt(x.reduce((s, v) => s + (v * scale) ** 2, 0) / x.length);
  const sounds = () => ({ rest: { samples: new Int16Array(0), sides: 1, rate }, channel: null, parts: [{ samples: one, rate, offset: 0 }] }), state = { levels: [[1, 1]], fx: { eq: [], comp: null, reverb: null }, whole: graphic(FLAT).bands, lift: 1 };
  for (const kind of ['cassette', 'reel', 'record', 'radio']) {
    const tape = { on: true, kind, amount: 60 }, done = finish(one, rate, { tape }).sound, live = new LiveMix(rate);
    live.take({ ...sounds(), ...state, tape }); live.take({ at: 2, time: 0 });
    for (let now = 0; !live.catchUp(now, L, R); now += 128 / rate);
    const heard = [];
    for (let b = 0; b < 400; b++) { live.fill(L, R); if (b > 100) heard.push(...L); }
    const off = 20 * Math.log10(power(heard) / power([...done.subarray(rate * 3, rate * 4)], 1 / 32768));
    assert(Math.abs(off) < 0.7, `${kind} is ${off} dB out`);
  }
  const live = new LiveMix(rate); live.take({ ...sounds(), ...state, tape: null }); live.take({ at: 1, time: 0 });
  for (let now = 0; !live.catchUp(now, L, R); now += 128 / rate);
  let last = null, jump = 0;
  for (let b = 0; b < 200; b++) { if (b === 100) live.take({ ...sounds(), ...state, tape: null }); live.fill(L, R); for (const v of L) { if (last !== null && b > 20) jump = Math.max(jump, Math.abs(v - last)); last = v; } }
  assert(jump < (7000 * 0.02 + 2500 * 0.19) / 32768 * 1.05, String(jump));
});

test('the fade-out falls away at the end of the song, and is heard the same in the mixer', async () => {
  const { LiveMix } = await import('../live-worklet.js'), { fadeOut } = await import('../music.js'), { FLAT, graphic } = await import('../effects.js'), rate = 44100, n = rate * 4;
  const one = Int16Array.from({ length: n }, (_, i) => 8000 * Math.sin(i * 0.05)), copy = one.slice(), parts = fadeOut(one, 1, rate, 2), want = [...parts[0], ...parts[1]];
  assert.deepEqual(one, copy); assert.equal(want.length, n); assert.equal(parts[0].length, n - 2 * rate); assert.equal(want.at(-1), 0);
  const top = at => Math.max(...want.slice(at * rate, at * rate + 2000)); assert(Math.abs(top(3) - 2000) < 100); assert(top(1.9) > 7900);
  const wide = fadeOut(Int16Array.from({ length: 2000 }, () => 1000), 2, 1000, 5); assert.equal(wide[0].length, 0); assert.equal(wide[1][10], wide[1][11]); assert.equal(wide[1].at(-1), 0);
  const live = new LiveMix(rate), L = new Float32Array(128), R = new Float32Array(128);
  live.take({ rest: { samples: new Int16Array(0), sides: 1, rate }, channel: null, parts: [{ samples: one, rate, offset: 0 }], levels: [[1, 1]], fx: { eq: [], comp: null, reverb: null }, whole: graphic(FLAT).bands, lift: 1, out: { end: 4, seconds: 2 } });
  live.take({ at: 1.5, time: 0 });
  for (let now = 0; !live.catchUp(now, L, R); now += 128 / rate);
  for (let b = 0; b < 820; b++) { const from = Math.round(live.at * rate); live.fill(L, R); if (b > 20) for (let i = 0; i < 128; i++) assert(Math.abs(L[i] * 32768 - (want[from + i] || 0)) < 40, `${b} ${L[i] * 32768} ${want[from + i]}`); }
});
