// Every kind of chord the app knows, and what each is made of. No browser APIs, so Node can test it.
import { noteName, parseChord } from './music.js';

const wrap = n => ((n % 12) + 12) % 12;
// Each is a name and its steps above the root. What is over 11 is meant to be played up high.
export const KINDS = [
  ['Everyday', [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['m7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]], ['5', [0, 7]]]],
  ['Sus and add', [['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['add9', [0, 4, 7, 14]], ['m(add9)', [0, 3, 7, 14]], ['add11', [0, 4, 7, 17]], ['7sus4', [0, 5, 7, 10]], ['9sus4', [0, 5, 7, 10, 14]], ['13sus4', [0, 5, 7, 10, 14, 21]]]],
  ['Sixths', [['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['6/9', [0, 4, 7, 9, 14]], ['m6/9', [0, 3, 7, 9, 14]]]],
  ['Ninths', [['9', [0, 4, 7, 10, 14]], ['maj9', [0, 4, 7, 11, 14]], ['m9', [0, 3, 7, 10, 14]], ['m(maj7)', [0, 3, 7, 11]], ['m(maj9)', [0, 3, 7, 11, 14]]]],
  ['11ths and 13ths', [['11', [0, 7, 10, 14, 17]], ['m11', [0, 3, 7, 10, 14, 17]], ['13', [0, 4, 7, 10, 14, 21]], ['maj13', [0, 4, 7, 11, 14, 21]], ['m13', [0, 3, 7, 10, 14, 21]], ['maj7#11', [0, 4, 7, 11, 18]], ['maj9#11', [0, 4, 7, 11, 14, 18]]]],
  ['Altered', [['7b9', [0, 4, 7, 10, 13]], ['7#9', [0, 4, 7, 10, 15]], ['7b5', [0, 4, 6, 10]], ['7#5', [0, 4, 8, 10]], ['7#11', [0, 4, 7, 10, 18]], ['9#11', [0, 4, 7, 10, 14, 18]], ['7b13', [0, 4, 7, 10, 20]], ['13b9', [0, 4, 7, 10, 13, 21]], ['7alt', [0, 4, 8, 10, 13, 15]]]],
  ['Diminished and augmented', [['dim', [0, 3, 6]], ['dim7', [0, 3, 6, 9]], ['m7b5', [0, 3, 6, 10]], ['aug', [0, 4, 8]], ['maj7#5', [0, 4, 8, 11]]]],
];
const STEPS = new Map(KINDS.flatMap(([, kinds]) => kinds));
// Other ways people write the same thing.
const ALSO = { min: 'm', '-': 'm', min7: 'm7', '-7': 'm7', maj: '', M: '', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', sus: 'sus4', '7sus': '7sus4', '+': 'aug', '7+': '7#5', aug7: '7#5', '°': 'dim', '°7': 'dim7', 'ø': 'm7b5', 'ø7': 'm7b5', madd9: 'm(add9)', '(add9)': 'add9', mmaj7: 'm(maj7)', add2: 'add9', add4: 'add11', M9: 'maj9' };
export const plainKind = kind => ALSO[kind] ?? kind;
export const stepsOf = kind => STEPS.get(plainKind(kind)) || null;
export const chordName = ({ root, kind, bass = null }, flats) => noteName(root, flats) + kind + (bass === null || bass === root ? '' : '/' + noteName(bass, flats));

// The keys to press to hear a chord: its root in the octave below middle C, and a different bass note beneath that. Null if nobody knows it.
export function voicing(name) {
  const c = parseChord(name), steps = c && stepsOf(c.quality);
  return steps && [...(c.bass === null ? [36 + c.root] : [36 + c.bass]), ...steps.map(s => 48 + c.root + s)];
}

// Which kinds are common enough to be somebody's other name for the same notes, the plainest first.
const USUAL = ['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', '6', 'm6', 'add9', 'm7b5', 'dim', 'dim7', 'aug', '9', 'm9', 'maj9', '6/9', '7sus4', '9sus4', 'm11', '11'];
// Other chords that are made of exactly the same notes, such as C6 for Am7. Without its root being known, a chord could be any of these.
export function sameNotes(name, flats) {
  const c = parseChord(name), steps = c && stepsOf(c.quality);
  if (!steps) return [];
  const notes = new Set(steps.map(s => wrap(c.root + s))), key = [...notes].sort((a, b) => a - b).join();
  return USUAL.flatMap(kind => [...notes].filter(root => root !== c.root && [...new Set(STEPS.get(kind).map(s => wrap(root + s)))].sort((a, b) => a - b).join() === key).map(root => chordName({ root, kind }, flats)));
}
