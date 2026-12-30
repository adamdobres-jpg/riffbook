import assert from 'node:assert/strict';
import test from 'node:test';
import * as c from '../core.js';

const today = '2027-01-06'; // a Wednesday
const make = () => {
  const s = c.blank();
  s.students.push({ id: 'a', name: 'Ann Lee', day: 3, time: '16:00', since: '2027-01-01', songs: [], rate: 40 });
  return s;
};
const lesson = (o = {}) => ({ id: 'l', studentId: 'a', date: today, time: '16:00', status: 'taught', covered: '', homework: 'Scales', chords: [], charge: 40, paid: false, ...o });

test('weeks run Monday to Sunday, across years and clock changes', () => {
  assert.deepEqual(c.weekOf('2027-01-03').slice(0, 1), ['2026-12-28']);
  assert.equal(c.weekOf(today)[6], '2027-01-10');
  assert.equal(c.addDays('2027-03-13', 2), '2027-03-15');
});
test('a weekly slot shows until it is written up, and not before the student joined', () => {
  const s = make();
  assert.equal(c.lessonsOn(s, today).length, 1);
  assert.equal(c.lessonsOn(s, '2026-12-30').length, 0);
  s.lessons.push(lesson());
  assert.equal(c.lessonsOn(s, today).length, 1);
  assert.equal(c.lessonsOn(s, today)[0].lesson.id, 'l');
  s.students[0].archived = true;
  assert.equal(c.lessonsOn(s, '2027-01-13').length, 0);
  assert.equal(c.lessonsOn(s, today).length, 1);
});
test('last time skips missed lessons and the one being written', () => {
  const s = make();
  s.lessons.push(lesson({ id: 'old', date: '2026-12-20' }), lesson({ id: 'miss', date: '2026-12-30', status: 'missed' }), lesson());
  assert.equal(c.lastTaught(s, 'a', today, 'l').id, 'old');
});
test('money owed', () => {
  const s = make();
  s.lessons.push(lesson({ charge: 0.1 }), lesson({ id: 'b', charge: 0.2 }), lesson({ id: 'p', paid: true }), lesson({ id: 'z', charge: 0 }));
  assert.equal(c.unpaid(s, 'a').length, 2);
  assert.equal(c.total(c.unpaid(s)), 0.3);
  assert.equal(c.money(s, 12.5), '$12.50');
});
test('chords are named from their shapes, and the common ones are right', () => {
  for (const { name, frets } of c.blank().chords) assert.equal(c.nameChord(frets), name);
  assert.equal(c.nameChord([2, -1, 0, 2, 3, 2]), 'D/F#');
  assert.equal(c.nameChord([-1, -1, -1, -1, -1, -1]), '');
  assert.equal(c.baseFret([-1, 10, 12, 12, 12, 10]), 10);
  assert.equal(c.fretsText([-1, 10, 12, 12, 12, 10]), 'x 10 12 12 12 10');
});
test('homework message', () => {
  const s = make();
  assert.equal(c.homeworkText(s, lesson({ chords: ['common-G', 'gone'] })), "Hi Ann, here's what to practise before next time:\n\nScales\n\nChords (low E to high E, x = don't play):\nG: 320003");
});
test('backups come back whole, and other files are refused', () => {
  const s = c.examples(today);
  assert.deepEqual(c.readBackup(JSON.stringify(s)), s);
  for (const t of ['', '[]', 'null', '{"version":1}', JSON.stringify({ ...s, lessons: [{}] }), JSON.stringify({ ...s, chords: [{ id: '"><b>', name: 'A', frets: [0, 0, 0, 0, 0, 0] }] })]) assert.throws(() => c.readBackup(t), /not a Music Teachers Helper/);
  assert(s.lessons.every(l => l.date < today));
});
