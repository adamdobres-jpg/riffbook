// Lyrics that keep up with a recording. Timings belong to a take, as [{ text, time, words }], one for each line that is sung, so that
// they still fit after the words around them are changed. words is there when the singing was heard: when each word starts, or null where it was missed. No browser APIs, so Node can test it.
import { parseChord, parseLyrics } from './music.js';
import { placed } from './edit.js';

const plain = text => text.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// The lines with words in them. index: which line of the lyrics it is.
export const sungRows = lyrics => parseLyrics(lyrics || '').map((line, index) => ({ index, text: (line.segments || []).map(s => s.text).join('').replace(/\s+/g, ' ').trim() })).filter(r => r.text);

// The longest run of pairs that are the same in both lists, in order, as [[i, j], …].
function inStep(a, b) {
  const long = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1)), pairs = [];
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) long[i][j] = a[i] === b[j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
  for (let i = 0, j = 0; i < a.length && j < b.length;) if (a[i] === b[j]) pairs.push([i++, j++]); else if (long[i + 1][j] >= long[i][j + 1]) i++; else j++;
  return pairs;
}
// What was saved for each row, or null where nobody has said.
function savedFor(rows, saved) {
  const found = rows.map(() => null), pairs = inStep(rows.map(r => plain(r.text)), (saved || []).map(s => plain(s.text)));
  let i = 0, j = 0;
  for (const [a, b] of [...pairs, [rows.length, (saved || []).length]]) {
    // A line that was reworded is still the same line, if nothing was added or taken out beside it.
    if (a - i === b - j) while (i < a) found[i++] = saved[j++];
    if (a < rows.length) found[a] = saved[b];
    i = a + 1; j = b + 1;
  }
  return found;
}
// When each row starts, or null where nobody has said.
export const timesFor = (rows, saved) => savedFor(rows, saved).map(s => s ? s.time : null);
// When each word of each row starts, or null for a row nobody has timed. Longer words take longer, and words that were heard stay where they
// were heard. The rest is a guess: a slow song gets slow words, going by how far apart its lines usually are.
export function wordsFor(rows, saved) {
  const found = savedFor(rows, saved), starts = found.filter(Boolean).map(s => s.time).sort((a, b) => a - b);
  const split = rows.map(r => r.text.split(' ')), size = words => words.reduce((n, w) => n + w.length + 2, 0), next = s => starts.find(t => t > s.time) ?? Infinity;
  const paces = found.flatMap((s, i) => s && next(s) < Infinity ? [(next(s) - s.time) / size(split[i])] : []).sort((a, b) => a - b);
  const pace = Math.min(0.25, Math.max(0.05, paces.length > 2 ? paces[paces.length >> 1] * 0.85 : 0.1));
  return found.map((s, i) => {
    if (!s) return null;
    const words = split[i], room = (next(s) - s.time) * 0.85, each = Math.min(pace, room / size(words)), at = [], known = s.words?.length === words.length ? s.words : [];
    words.reduce((n, w) => { at.push(s.time + n * each); return n + w.length + 2; }, 0);
    const guess = [...at], sure = [0];
    for (let k = 1; k < words.length; k++) if (known[k] != null && known[k] > at[sure.at(-1)] && known[k] < next(s)) { at[k] = known[k]; sure.push(k); }
    sure.forEach((from, n) => {
      const to = sure[n + 1];
      for (let k = from + 1; k < (to ?? words.length); k++) at[k] = to ? at[from] + (guess[k] - guess[from]) / (guess[to] - guess[from]) * (at[to] - at[from]) : Math.min(at[from] + guess[k] - guess[from], next(s));
    });
    return at;
  });
}
// Which row is being sung, or -1 before the first.
export function rowAt(times, time) { let at = -1; times.forEach((t, i) => { if (t !== null && t <= time && (at < 0 || t >= times[at])) at = i; }); return at; }
// Timings after the recording was cut up. What was cut out goes, and something repeated keeps its first time round.
export const moveTimes = (saved, edit) => (saved || []).flatMap(s => {
  const here = placed(edit).filter(c => s.time >= c.from - 0.001 && s.time < c.to), clip = here.find(c => !c.silent) || here[0];
  const move = t => Math.max(0, clip.start + t - clip.from);
  return clip ? [{ ...s, time: move(s.time), ...(s.words && { words: s.words.map(t => t === null || t >= clip.to ? null : move(t)) }) }] : [];
}).sort((a, b) => a.time - b.time);

// ---- Chords in a line ----

// A line as its words, and its chords with where each goes: { text, chords: [{ at, name }] }.
export function takeApart(raw) {
  let text = '';
  const chords = [];
  for (const part of raw.split(/(\[[^[\]]*\])/)) { const name = /^\[.*\]$/.test(part) ? part.slice(1, -1) : ''; if (parseChord(name)) chords.push({ at: text.length, name }); else text += part; }
  return { text, chords };
}
export function putTogether({ text, chords }) {
  let out = '', from = 0;
  for (const { at, name } of [...chords].sort((a, b) => a.at - b.at)) { out += `${text.slice(from, at)}[${name}]`; from = at; }
  return out + text.slice(from);
}
const wordStarts = text => [...text.matchAll(/\S+/g)].map(m => m.index);
// Changes the nth chord of a line: { name } renames it, { by } moves it along by words, and null takes it out.
export function changeChord(lyrics, index, n, change) {
  const lines = lyrics.split('\n'), line = takeApart(lines[index] ?? ''), chord = line.chords[n];
  if (!chord) return lyrics;
  if (!change) line.chords.splice(n, 1);
  else if (change.name) chord.name = change.name;
  else {
    const taken = new Set(line.chords.map(c => c.at)), free = [...wordStarts(line.text), line.text.length].filter(at => !taken.has(at));
    const to = change.by < 0 ? free.findLast(at => at < chord.at) : free.find(at => at > chord.at);
    if (to !== undefined) chord.at = to;
  }
  lines[index] = putTogether(line);
  return lines.join('\n');
}

// Puts chords that were heard above the words. heard: [{ time, name }] in order. times: when each row starts. Lines nobody has
// timed are left alone. Where a word falls inside its line is a guess: longer words take longer, and a line is over before the next.
const EARLY = 0.35;
export function placeChords(lyrics, rows, times, heard, end) {
  const lines = lyrics.split('\n'), timed = rows.map((r, i) => ({ ...r, time: times[i] })).filter(r => r.time !== null);
  timed.forEach((row, i) => {
    const until = timed[i + 1]?.time ?? Math.max(end, row.time + 1), { text } = takeApart(lines[row.index]), starts = wordStarts(text), words = text.match(/\S+/g) || [];
    const sung = Math.min((until - row.time) * 0.85, words.length * 0.6 + 0.5), total = words.reduce((n, w) => n + w.length + 2, 0), at = [];
    words.reduce((n, w) => { at.push(row.time + n / total * sung); return n + w.length + 2; }, 0);
    const chords = new Map(), now = heard.findLast(c => c.time <= row.time + EARLY);
    if (now) chords.set(starts[0], now.name);
    for (const c of heard) {
      if (c.time <= row.time + EARLY || c.time >= until - EARLY) continue;
      // After the last word is over, it goes at the end of the line.
      let near = 0;
      at.forEach((t, k) => { if (Math.abs(t - c.time) < Math.abs(at[near] - c.time)) near = k; });
      chords.set(c.time > row.time + sung + 0.2 ? text.length : starts[near], c.name);
    }
    let last = null;
    lines[row.index] = putTogether({ text, chords: [...chords].sort((a, b) => a[0] - b[0]).map(([place, name]) => ({ at: place, name })).filter(c => c.name !== last && (last = c.name)) });
  });
  return lines.join('\n');
}

// ---- Words heard while recording ----

// heard: [{ word, time, end }], from a transcribed track, or without an end from the phone's dictation. Broken into lines where the singer
// stopped for breath or a sentence was over. With an end, a word that is held isn't mistaken for a breath.
export function linesOf(heard) {
  const lines = [];
  for (const h of heard) { const line = lines.at(-1); const last = line?.at(-1), breath = last && (last.end === undefined ? h.time - last.time > 1.1 : h.time - last.end > 0.4); if (!line || breath || line.length >= (last.end === undefined ? 12 : 16) || (line.length > 2 && /[.?!]$/.test(last.word))) lines.push([h]); else line.push(h); }
  return lines.map(line => { const text = line.map(h => h.word).join(' ').replace(/[.,;]+$/, ''); return { text: text[0].toUpperCase() + text.slice(1), time: line[0].time, words: line.map(h => h.time) }; });
}
// Finds lyrics that were already written in what was heard. Gives back timings, or null if it doesn't sound like the same song.
export function matchHeard(rows, heard) {
  const said = rows.map(r => r.text.split(' ').map(() => null)), words = rows.flatMap((r, row) => r.text.split(' ').flatMap((raw, k) => plain(raw).split(' ').filter(Boolean).map(word => ({ word, row, k }))).map((w, n) => ({ ...w, n }))), times = rows.map(() => null), hits = rows.map(() => 0), lengths = rows.map(r => plain(r.text).split(' ').length);
  for (const [i, j] of inStep(words.map(w => w.word), heard.map(h => plain(h.word)))) {
    const { row, n, k } = words[i];
    hits[row]++;
    said[row][k] ??= heard[j].time;
    times[row] ??= Math.max(0, heard[j].time - n * 0.3);
  }
  // One stray "the" doesn't make a line.
  const found = rows.map((r, i) => ({ text: r.text, time: times[i], words: said[i], sure: hits[i] >= Math.min(2, lengths[i]) && hits[i] / lengths[i] >= 0.3 })).filter(r => r.sure);
  let last = -1;
  const kept = found.filter(r => r.time > last && (last = r.time, true)).map(({ text, time, words }) => ({ text, time, words }));
  return kept.length && kept.length >= rows.length * 0.3 ? kept : null;
}
