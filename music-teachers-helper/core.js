// The rules of the app, with no page and no storage, so they can be tested on their own.
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SONG_STEPS = ['Next up', 'Learning', 'Can play'];

const pad = n => String(n).padStart(2, '0');
export const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (key, n) => { const d = fromKey(key); d.setDate(d.getDate() + n); return dateKey(d); };
export const weekOf = key => { const back = (fromKey(key).getDay() + 6) % 7; return Array.from({ length: 7 }, (_, i) => addDays(key, i - back)); };

// Frets run from the low E string to the high one. -1 is muted, 0 is open.
const COMMON = {
  A: 'x02220', Am: 'x02210', A7: 'x02020', B7: 'x21202', Bm: 'x24432', C: 'x32010', Cadd9: 'x32030', D: 'xx0232', Dm: 'xx0231', D7: 'xx0212',
  E: '022100', Em: '022000', E7: '020100', F: '133211', Fmaj7: 'xx3210', 'F#m': '244222', G: '320003', G7: '320001'
};
export const toFrets = text => [...text].map(c => c === 'x' ? -1 : Number(c));
export const fretsText = frets => frets.map(f => f < 0 ? 'x' : f).join(frets.some(f => f > 9) ? ' ' : '');
export const baseFret = frets => {
  const held = frets.filter(f => f > 0);
  return !held.length || Math.max(...held) <= 5 ? 1 : Math.min(...held);
};
export const blank = () => ({
  version: 1, currency: '$', example: false, students: [], lessons: [],
  chords: Object.entries(COMMON).map(([name, text]) => ({ id: 'common-' + name, name, frets: toFrets(text) }))
});

const OPEN = [4, 9, 2, 7, 11, 4], NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const SHAPES = { '0,4,7': '', '0,3,7': 'm', '0,7': '5', '0,4,7,10': '7', '0,3,7,10': 'm7', '0,4,7,11': 'maj7', '0,2,7': 'sus2', '0,5,7': 'sus4', '0,2,4,7': 'add9', '0,3,6': 'dim', '0,3,6,10': 'm7b5', '0,3,6,9': 'dim7', '0,4,8': 'aug', '0,4,7,9': '6', '0,3,7,9': 'm6', '0,4,10': '7', '0,2,4,7,10': '9' };
// The lowest note is tried as the root first, then the others as slash chords.
export function nameChord(frets) {
  const notes = frets.flatMap((f, i) => f < 0 ? [] : [(OPEN[i] + f) % 12]);
  for (const root of new Set(notes)) {
    const shape = SHAPES[[...new Set(notes.map(n => (n - root + 12) % 12))].sort((a, b) => a - b)];
    if (shape !== undefined) return NOTES[root] + shape + (root === notes[0] ? '' : '/' + NOTES[notes[0]]);
  }
  return '';
}

export const student = (state, id) => state.students.find(s => s.id === id);
const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99') || a.student.name.localeCompare(b.student.name);

// Everything on a day: lessons already written up, and weekly slots still waiting.
export function lessonsOn(state, date) {
  const logged = state.lessons.filter(l => l.date === date);
  const waiting = state.students.filter(s => !s.archived && s.day === fromKey(date).getDay() && s.since <= date && !logged.some(l => l.studentId === s.id));
  return [...logged.map(lesson => ({ student: student(state, lesson.studentId), lesson, time: lesson.time })),
    ...waiting.map(s => ({ student: s, time: s.time }))].filter(x => x.student).sort(byTime);
}
export const history = (state, id) => state.lessons.filter(l => l.studentId === id).sort((a, b) => b.date.localeCompare(a.date));
export const lastTaught = (state, id, before = '9999', not) => history(state, id).find(l => l.status === 'taught' && l.date < before && l.id !== not);
export function nextDate(s, today) {
  if (s.day == null || s.archived) return null;
  return addDays(today, (s.day - fromKey(today).getDay() + 7) % 7);
}
export const unpaid = (state, id) => state.lessons.filter(l => !l.paid && l.charge > 0 && (!id || l.studentId === id)).sort((a, b) => a.date.localeCompare(b.date));
export const total = lessons => Math.round(lessons.reduce((sum, l) => sum + l.charge * 100, 0)) / 100;
export const money = (state, n) => state.currency + (Number.isInteger(n) ? n : n.toFixed(2));

export function homeworkText(state, lesson) {
  const s = student(state, lesson.studentId);
  const chords = (lesson.chords || []).map(id => state.chords.find(c => c.id === id)).filter(Boolean);
  return [`Hi ${s.name.split(' ')[0]}, here's what to practise before next time:`, lesson.homework.trim(),
    chords.length && 'Chords (low E to high E, x = don\'t play):\n' + chords.map(c => `${c.name}: ${fretsText(c.frets)}`).join('\n')].filter(Boolean).join('\n\n');
}

// Checks a backup before it replaces anything.
export function readBackup(text) {
  const bad = new Error('That file is not a Music Teachers Helper backup.');
  let d;
  try { d = JSON.parse(text); } catch { throw bad; }
  const id = v => /^[\w#-]+$/.test(v), str = (...v) => v.every(x => typeof x === 'string'), day = /^\d{4}-\d\d-\d\d$/;
  const ok = d && d.version === 1 && str(d.currency) && [d.students, d.lessons, d.chords].every(Array.isArray)
    && d.students.every(s => s && str(s.id, s.name) && day.test(s.since) && id(s.id) && Array.isArray(s.songs) && s.songs.every(x => x && id(x.id) && str(x.title) && x.step in SONG_STEPS))
    && d.lessons.every(l => l && str(l.id, l.studentId, l.homework, l.covered) && day.test(l.date) && id(l.id) && Array.isArray(l.chords) && ['taught', 'missed', 'cancelled'].includes(l.status) && Number.isFinite(l.charge))
    && d.chords.every(c => c && str(c.id, c.name) && id(c.id) && Array.isArray(c.frets) && c.frets.length === 6 && c.frets.every(Number.isInteger));
  if (!ok) throw bad;
  return d;
}

export function examples(today) {
  const state = { ...blank(), example: true }, dow = fromKey(today).getDay(), since = addDays(today, -60);
  const add = (id, name, offset, time, mins, rate, level, goals, songs) => state.students.push({ id, name, day: (dow + offset) % 7, time, mins, rate, level, goals, contact: '', since, songs: songs.map(([title, step], i) => ({ id: id + i, title, step })) });
  add('ex-maya', 'Maya Torres', 0, '16:00', 30, 35, 'Beginner', 'Play and sing at the school show in spring', [['Riptide', 1], ['Three Little Birds', 2], ['Zombie', 0]]);
  add('ex-dev', 'Dev Shah', 0, '17:00', 60, 60, 'Intermediate', 'Improvise over a 12-bar blues', [['The Thrill Is Gone', 1], ['Pride and Joy', 0]]);
  add('ex-ruth', 'Ruth Albright', 1, '10:30', 45, 45, 'Beginner', 'Fingerpicking for fun, no exams', [['Dust in the Wind', 1], ['Blackbird', 0]]);
  add('ex-leo', 'Leo Brandt', 3, '15:30', 30, 35, 'Beginner', 'Keep it fun, he is new to this', [['Seven Nation Army', 2], ['Smoke on the Water', 1]]);
  const log = (id, back, covered, homework, chords, paid) => { const s = student(state, id); state.lessons.push({ id: id + back, studentId: id, date: addDays(today, s.day === dow ? -back : ((s.day - dow + 7) % 7) - back), time: s.time, status: 'taught', covered, homework, chords: chords.map(c => 'common-' + c), charge: s.rate, paid }); };
  log('ex-maya', 14, 'Down-up strumming with a muted hand. Am to G still slow.', 'Am to G changes, one minute a day. Count how many.', ['Am', 'G'], true);
  log('ex-maya', 7, 'Changes are up to 28 a minute. Started the Riptide verse.', 'Riptide verse at 70 bpm.\nOne-minute changes: G to C.', ['Am', 'G', 'C'], false);
  log('ex-dev', 14, 'Minor pentatonic, first two positions.', 'Join positions 1 and 2 on the top three strings.', [], false);
  log('ex-dev', 7, 'Bends: checked the pitch against the fretted note.', 'Whole-step bends on the B string, 7th fret.\nOne chorus of improvising a day.', ['Bm', 'F#m'], false);
  log('ex-ruth', 7, 'Travis picking pattern on C, thumb alone first.', 'Thumb pattern on C and Am with a metronome at 60.', ['C', 'Am'], true);
  log('ex-leo', 7, 'Power chords. Seven Nation Army start to finish!', 'Show someone at home the riff.', [], true);
  return state;
}
