// Sending a session to a friend and adding what comes back. No browser APIs, so Node can test it.
//
// The file: the mark below, the length of the description, the description as JSON, then each sound in turn. It comes from someone
// else's phone, so nothing in it is believed until it has been checked, and it can only ever add to a session, never change it.

import { START } from './effects.js';
import { GROOVES } from './grooves.js';

const MARK = 'SONGREEL1\n', BLOCK = 4096, LONGEST = 48000 * 3600;
export const ENDING = '.songreel';
const FEELS = Object.keys(GROOVES);

// ---- Sound, made smaller without losing anything ----
// Sound moves smoothly, so each value is guessed from the ones before, and only the miss is written down, in as few bits as it needs.
export function squeeze(samples) {
  let out = new Uint8Array(samples.length * 2 + 1024), at = 0, held = 0, bits = 0;
  const write = (value, count) => {
    while (count > 0) {
      const take = Math.min(8 - bits, count);
      held = held << take | (value >>> (count - take) & (1 << take) - 1);
      bits += take; count -= take;
      if (bits === 8) { out[at++] = held; held = bits = 0; }
    }
  };
  const miss = [new Int32Array(BLOCK), new Int32Array(BLOCK), new Int32Array(BLOCK), new Int32Array(BLOCK)];
  let a = 0, b = 0, c = 0;
  for (let from = 0; from < samples.length; from += BLOCK) {
    const n = Math.min(BLOCK, samples.length - from), sums = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const s = samples[from + i], guess = [0, a, 2 * a - b, 3 * a - 3 * b + c];
      for (let o = 0; o < 4; o++) sums[o] += Math.abs(miss[o][i] = s - guess[o]);
      c = b; b = a; a = s;
    }
    const order = sums.indexOf(Math.min(...sums)), k = Math.max(0, Math.min(17, Math.floor(Math.log2(2 * sums[order] / n + 1)))), list = miss[order];
    if (at + n * 6 + 16 > out.length) { const more = new Uint8Array(out.length * 2 + n * 6); more.set(out); out = more; }
    write(order, 2); write(k, 5);
    for (let i = 0; i < n; i++) {
      const v = list[i] << 1 ^ list[i] >> 31, high = v >>> k;
      if (high < 20) { write((1 << high) - 1, high); write(0, 1); write(v, k); } else { write((1 << 20) - 1, 20); write(v, 20); }
    }
  }
  if (bits) out[at++] = held << (8 - bits);
  return out.slice(0, at);
}
export function unsqueeze(bytes, length) {
  const out = new Int16Array(length);
  let at = 0, left = 0, held = 0;
  const bit = () => { if (!left) { if (at >= bytes.length) throw new Error('The sound is cut short'); held = bytes[at++]; left = 8; } return held >> --left & 1; };
  const read = count => { let v = 0; while (count > 0) { if (!left) { if (at >= bytes.length) throw new Error('The sound is cut short'); held = bytes[at++]; left = 8; } const take = Math.min(left, count); v = v << take | held >> (left - take) & (1 << take) - 1; left -= take; count -= take; } return v; };
  let a = 0, b = 0, c = 0;
  for (let from = 0; from < length; from += BLOCK) {
    const n = Math.min(BLOCK, length - from), order = read(2), k = read(5);
    for (let i = 0; i < n; i++) {
      let high = 0;
      while (high < 20 && bit()) high++;
      const v = high < 20 ? high << k | read(k) : read(20), s = (v >>> 1 ^ -(v & 1)) + (order === 0 ? 0 : order === 1 ? a : order === 2 ? 2 * a - b : 3 * a - 3 * b + c);
      out[from + i] = s;
      c = b; b = a; a = s;
    }
  }
  return out;
}

// ---- The file ----

// sounds: [{ id, samples }]. Gives back the pieces for a File.
export function pack(about, sounds) {
  const packed = sounds.map(s => squeeze(s.samples));
  const text = new TextEncoder().encode(JSON.stringify({ ...about, sounds: sounds.map((s, i) => ({ id: s.id, length: s.samples.length, bytes: packed[i].length })) }));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, text.length);
  return [new TextEncoder().encode(MARK), size, text, ...packed];
}
export const isSession = bytes => bytes.length > 14 && new TextDecoder().decode(bytes.subarray(0, MARK.length)) === MARK;

const words = (v, most, usual = '') => typeof v === 'string' ? v.slice(0, most) : usual;
const number = (v, low, high, usual) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : usual;
const isId = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
// The same settings as the app's own: whatever is missing or of the wrong kind keeps its usual value.
const like = (usual, v) => Array.isArray(usual) ? usual.map((u, i) => like(u, v?.[i])) : usual && typeof usual === 'object' ? Object.fromEntries(Object.entries(usual).map(([k, u]) => [k, like(u, v?.[k])])) : typeof v === typeof usual && (typeof v !== 'number' || Number.isFinite(v)) && (typeof v !== 'string' || v === usual) ? v : usual;
const key = k => k && Number.isInteger(k.tonic) && k.tonic >= 0 && k.tonic < 12 ? { tonic: k.tonic, minor: !!k.minor } : null;
function channel(c, sounds) {
  const sound = sounds.get(c?.sound);
  if (!sound) throw new Error('A track has no sound');
  const sampleRate = number(c.sampleRate, 8000, 96000, 48000);
  return { id: c.sound, kin: [...new Set([c.sound, ...(Array.isArray(c.kin) ? c.kin : []).filter(isId).slice(0, 200)])], name: words(c.name, 60), by: words(c.by, 30), called: words(c.called, 30),
    track: Number.isInteger(c.track) && c.track >= 1 && c.track <= 24 ? c.track : 0, number: number(c.number, 1, 999, 1), sampleRate, duration: sound.samples.length / sampleRate,
    offset: number(c.offset, -60, 3600, 0), volume: number(c.volume, 0, 4, 1), pan: number(c.pan, -1, 1, 0), muted: !!c.muted, raised: number(c.raised, 0, 60, 0), made: number(c.made, 0, 1e14, 0),
    peaks: (Array.isArray(c.peaks) ? c.peaks : []).slice(0, 400).map(v => number(v, 0, 1, 0)), ...(c.fx && typeof c.fx === 'object' && { fx: like(START, c.fx) }),
    ...(typeof c.drums === 'string' && FEELS.includes(c.drums) && { drums: c.drums, ...(c.beat?.sound === c.sound && Number.isFinite(c.beat.bpm) && { beat: { sound: c.sound, bpm: number(c.beat.bpm, 40, 240, 100) } }) }) };
}
// Reads a file someone sent. Throws if it isn't one, or if any of it is missing.
export function unpack(bytes, kinds) {
  if (!isSession(bytes)) throw new Error('Not a session');
  const view = new DataView(bytes.buffer, bytes.byteOffset), long = view.getUint32(MARK.length), from = MARK.length + 4;
  if (from + long > bytes.length) throw new Error('Cut short');
  const about = JSON.parse(new TextDecoder().decode(bytes.subarray(from, from + long))), sounds = new Map();
  let at = from + long;
  if (!Array.isArray(about.sounds) || about.sounds.length > 24) throw new Error('No sounds');
  for (const s of about.sounds) {
    if (!isId(s.id) || !Number.isInteger(s.length) || s.length < 1 || s.length > LONGEST || !Number.isInteger(s.bytes) || s.bytes < 1 || at + s.bytes > bytes.length) throw new Error('Cut short');
    sounds.set(s.id, { id: s.id, samples: unsqueeze(bytes.subarray(at, at + s.bytes), s.length) });
    at += s.bytes;
  }
  const song = about.song || {}, take = about.take;
  if (!isId(about.trade)) throw new Error('No session');
  const beats = Math.round(number(song.beats, 2, 12, 4)), bpm = v => v ? number(v, 40, 240, null) : null;
  return { trade: about.trade, from: words(about.from, 30).trim(), message: words(about.message, 500).trim(), sounds,
    song: { title: words(song.title, 120).trim() || 'Session', lyrics: words(song.lyrics, 50000), key: key(song.key), bpm: bpm(song.bpm), beats, capo: Math.round(number(song.capo, 0, 11, 0)) },
    take: take && isId(take.id) ? { id: take.id, title: words(take.title, 120) || 'Take 1', key: key(take.key), bpm: bpm(take.bpm), beats, master: number(take.master, 0, 4, 1),
      marks: (Array.isArray(take.marks) ? take.marks : []).slice(0, 200).filter(m => kinds.includes(m?.kind) && Number.isFinite(m.time) && m.time >= 0).map(m => ({ id: isId(m.id) ? m.id : crypto.randomUUID(), kind: m.kind, time: m.time })),
      times: (Array.isArray(take.times) ? take.times : []).slice(0, 1000).filter(t => t && typeof t.text === 'string' && Number.isFinite(t.time) && t.time >= 0).map(t => ({ text: words(t.text, 500), time: t.time, ...(Array.isArray(t.words) && { words: t.words.slice(0, 250).map(w => Number.isFinite(w) && w >= 0 ? w : null) }) })),
      channels: (Array.isArray(take.channels) ? take.channels : []).slice(0, 24).map(c => channel(c, sounds)) } : null };
}

// Works out what is new in the tracks a friend sent. Nothing that is here already is touched.
// mine: [{ track, ids, highest }], each track here with every take on it. known: sounds that went out or came in before.
// Gives back { layers: for empty tracks, takes: [{ track, channel }] for ones in use, gone: how many were left out because they were deleted here }.
export function news(mine, theirs, known, again = false) {
  const here = new Set(mine.flatMap(m => m.ids)), used = new Set(mine.map(m => m.track)), layers = [], takes = [], highest = new Map(mine.map(m => [m.track, m.highest]));
  let gone = 0;
  for (const c of theirs) {
    if (here.has(c.id)) continue;
    if (known.has(c.id) && !again) { gone++; continue; }
    here.add(c.id);
    const same = mine.find(m => m.ids.some(id => c.kin.includes(id)));
    if (same) { const next = highest.get(same.track) + 1; highest.set(same.track, next); takes.push({ track: same.track, channel: { ...c, number: next } }); continue; }
    // The drummer's place is track 0. If there is one here already, the other's drums are a track like any other.
    const drums = c.drums && !used.has(0);
    let track = drums ? 0 : c.track;
    if (!drums && (track < 1 || used.has(track))) { track = 1; while (used.has(track)) track++; }
    used.add(track);
    layers.push({ ...c, ...(!drums && c.drums && { drums: undefined, beat: undefined }), track, number: 1, name: /^Track \d+$/.test(c.name) || !c.name ? `Track ${track}` : c.name });
  }
  return { layers, takes, gone };
}
