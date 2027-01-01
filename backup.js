// A backup is one file that holds everything: each session, and every sound exactly as it was recorded. No browser APIs beyond Blob,
// so Node can test it. The list of what is inside comes last, so a large library never has to be in memory all at once.
//
// The file: the mark, each sound in turn, the list as JSON, the length of the list, and the closing mark.
import { squeeze, unsqueeze } from './trade.js';

const MARK = 'SONGREELBACKUP1\n', CLOSE = 'SONGREELEND\n', LONGEST = 48000 * 3600 * 3;
const text = value => new TextEncoder().encode(value), read = async blob => new Uint8Array(await blob.arrayBuffer()), words = bytes => new TextDecoder().decode(bytes);
export const isBackup = async file => file.size > MARK.length + CLOSE.length + 4 && words(await read(file.slice(0, MARK.length))) === MARK;

// about: { songs, takes }. ids: every sound they use. soundOf(id) gives its samples. step(done) is told how far along it is.
export async function makeBackup(about, ids, soundOf, step = () => {}) {
  const parts = [text(MARK)], sounds = [];
  let at = MARK.length;
  for (const id of ids) {
    const samples = await soundOf(id), bytes = squeeze(samples);
    sounds.push({ id, length: samples.length, from: at, bytes: bytes.length });
    parts.push(new Blob([bytes]));
    at += bytes.length;
    step(sounds.length);
    // Lets the screen catch up.
    await new Promise(r => setTimeout(r));
  }
  const list = text(JSON.stringify({ ...about, sounds })), size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, list.length);
  return new Blob([...parts, list, size, text(CLOSE)], { type: 'application/octet-stream' });
}

const isId = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v), isObject = v => !!v && typeof v === 'object' && !Array.isArray(v), isNumber = Number.isFinite;
const isSong = s => isObject(s) && isId(s.id) && typeof s.title === 'string' && typeof s.lyrics === 'string' && isNumber(s.created);
const isSound = c => isObject(c) && isId(c.sound || c.id) && isNumber(c.sampleRate) && c.sampleRate >= 8000 && c.sampleRate <= 192000 && isNumber(c.duration);
const isChannel = c => isSound(c) && (c.others === undefined || Array.isArray(c.others) && c.others.every(isSound));
const isTake = t => isChannel(t) && isId(t.id) && typeof t.title === 'string' && isNumber(t.created) && Array.isArray(t.marks) && Array.isArray(t.peaks) && (t.layers === undefined || Array.isArray(t.layers) && t.layers.every(isChannel));
const heldBy = take => [take, ...(take.layers || [])].flatMap(c => [c.sound || c.id, ...(c.others || []).map(o => o.id)]);

// Reads the list, and checks it before anything is touched. Gives back { songs, takes, missing, soundsOf(take), soundOf(id) }, where missing is how
// many takes couldn't be used. Throws if it isn't a whole backup.
export async function openBackup(file) {
  if (!await isBackup(file)) throw new Error('Not a backup');
  const tail = CLOSE.length + 4, end = await read(file.slice(file.size - tail));
  if (words(end.subarray(4)) !== CLOSE) throw new Error('Cut short');
  const long = new DataView(end.buffer).getUint32(0), from = file.size - tail - long;
  if (from < MARK.length) throw new Error('Cut short');
  const about = JSON.parse(words(await read(file.slice(from, from + long)))), sounds = new Map();
  for (const s of Array.isArray(about.sounds) ? about.sounds : []) if (isId(s?.id) && Number.isInteger(s.length) && s.length >= 0 && s.length <= LONGEST && Number.isInteger(s.from) && Number.isInteger(s.bytes) && s.from >= MARK.length && s.bytes >= 0 && s.from + s.bytes <= from) sounds.set(s.id, s);
  const songs = (Array.isArray(about.songs) ? about.songs : []).filter(isSong), known = new Set(songs.map(s => s.id)), all = Array.isArray(about.takes) ? about.takes : [];
  const takes = all.filter(t => isTake(t) && known.has(t.songId) && heldBy(t).every(id => sounds.has(id)));
  return { songs, takes, missing: all.length - takes.length, soundsOf: heldBy, async soundOf(id) { const s = sounds.get(id); return unsqueeze(await read(file.slice(s.from, s.from + s.bytes)), s.length); } };
}
