import * as c from './core.js';

const KEY = 'music-teachers-helper', DRAFT = KEY + '-draft';
const $ = s => document.querySelector(s), view = $('#view'), sheet = $('#sheet');
const esc = v => String(v ?? '').replace(/[&<>"']/g, x => `&#${x.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => c.dateKey(new Date());
const nice = (key, o = { weekday: 'short', day: 'numeric', month: 'short' }) => c.fromKey(key).toLocaleDateString([], o);
const clock = t => t ? new Date(`2000-01-01T${t}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

// --- Saving: everything is one record in this browser.
let state = c.blank(), picked = today(), search = '', toastTimer, undoTo;
function load() {
  let raw;
  try { raw = localStorage.getItem(KEY); } catch { return; }
  if (!raw) return;
  try { state = c.readBackup(raw); } catch { try { localStorage.setItem(KEY + '-damaged', raw); } catch {} toast('Saved data could not be read. A copy has been kept.'); }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { toast('This browser is not saving. Changes will be lost when you close the page.'); return false; }
}
function change(fn, message) {
  const before = JSON.stringify(state);
  fn();
  const saved = save();
  draw();
  // Undo goes back to one moment, so it goes away once anything else changes.
  if (saved) message ? toast(message, before) : $('#toast').classList.remove('on');
}
function toast(text, undo) {
  undoTo = undo;
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button data-act="undo">Undo</button>' : ''}`;
  // An open sheet covers the page, so the message has to sit inside it.
  (sheet.open ? sheet : document.body).append(el);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 6000);
}
const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT)); } catch { return null; } };
const writeDraft = d => { try { d ? localStorage.setItem(DRAFT, JSON.stringify(d)) : localStorage.removeItem(DRAFT); } catch {} };

// --- Chord pictures. With `live`, every fret can be tapped.
function diagram({ name, frets }, live, base = c.baseFret(frets)) {
  const x = i => 24 + i * 18, y = f => 34 + f * 21;
  let s = '';
  for (let f = 0; f <= 5; f++) s += `<line x1="24" x2="114" y1="${y(f)}" y2="${y(f)}" stroke="currentColor" stroke-width="${f || base > 1 ? 1 : 5}"/>`;
  for (let i = 0; i < 6; i++) s += `<line x1="${x(i)}" x2="${x(i)}" y1="${y(0)}" y2="${y(5)}" stroke="currentColor" stroke-width="${1.8 - i * .2}"/>`;
  if (base > 1) s += `<text x="18" y="${y(0) + 15}" text-anchor="end" font-size="12" fill="currentColor">${base}</text>`;
  frets.forEach((f, i) => {
    if (f <= 0) s += `<text x="${x(i)}" y="24" text-anchor="middle" font-size="14" fill="currentColor">${f ? '×' : '○'}</text>`;
    else if (f >= base && f < base + 5) s += `<circle cx="${x(i)}" cy="${y(f - base) + 10.5}" r="7.5" fill="var(--red)"/>`;
  });
  if (live) for (let i = 0; i < 6; i++) for (let f = -1; f < 5; f++)
    s += `<rect data-act="fret" data-s="${i}" data-f="${f < 0 ? 0 : f + base}" x="${x(i) - 9}" y="${f < 0 ? 8 : y(f)}" width="18" height="${f < 0 ? 25 : 21}" fill="transparent" role="button" tabindex="0" aria-label="String ${6 - i}, ${f < 0 ? 'open or muted' : 'fret ' + (f + base)}"/>`;
  return `<svg viewBox="0 0 132 146" ${live ? '' : `role="img" aria-label="${esc(name)}, ${c.fretsText(frets)}"`}>${s}</svg>`;
}

// --- Screens
const sampleBar = () => state.example ? '<div class="example"><span>These are example students.</span><button class="link" data-act="clear">Clear them</button></div>' : '';
const welcome = `<div class="empty"><h2>Your teaching week, on one neck</h2><p style="margin-top:12px">Add your students and their weekly times. Each lesson shows as an inlay above, and turns red once you've written it up.</p><div class="row"><button class="main" data-act="edit-student">Add a student</button><button data-act="examples">Look around with examples</button></div></div>`;
const status = x => x.lesson ? { taught: x.lesson.paid || !x.lesson.charge ? 'Done' : 'Not paid', missed: 'Missed', cancelled: 'Cancelled' }[x.lesson.status] : x.date < today() ? 'Write up' : '';

function weekScreen() {
  const days = c.weekOf(picked), list = c.lessonsOn(state, picked).map(x => ({ ...x, date: picked }));
  const neck = days.map(d => {
    const on = c.lessonsOn(state, d), done = on.filter(x => x.lesson).length;
    return `<button data-act="day" data-id="${d}" aria-pressed="${d === picked}" aria-label="${nice(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${on.length} lesson${on.length === 1 ? '' : 's'}, ${done} written up"><span class="dots">${on.slice(0, 8).map(x => `<i class="${x.lesson ? 'done' : ''}"></i>`).join('')}</span><span class="day">${nice(d, { weekday: 'short' })}<b>${c.fromKey(d).getDate()}</b></span></button>`;
  }).join('');
  return `<div class="neck">${neck}</div>${sampleBar()}
    <div class="top"><h2>${picked === today() ? 'Today' : nice(picked, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
    <div class="row"><button data-act="shift" data-id="-7" aria-label="Previous week">←</button>${picked === today() ? '' : '<button data-act="now">Today</button>'}<button data-act="shift" data-id="7" aria-label="Next week">→</button></div></div>
    ${!state.students.length ? welcome : list.length ? `<ul>${list.map(x => {
      const last = c.lastTaught(state, x.student.id, picked, x.lesson?.id), s = status(x);
      return `<li><button class="item" data-act="lesson" data-id="${x.student.id}" data-date="${picked}" data-lesson="${x.lesson?.id || ''}"><time>${clock(x.time)}</time><span><b>${esc(x.student.name)}</b><small>${last?.homework ? 'Homework: ' + esc(last.homework.split('\n')[0]) : 'No homework set last time'}</small></span><span class="tag ${/Not|Write/.test(s) ? 'due' : ''}">${s}</span></button></li>`;
    }).join('')}</ul>` : '<p class="empty soft">No lessons this day. To write up an extra one, open the student and choose Write up a lesson.</p>'}`;
}

function studentsScreen() {
  return `${sampleBar()}<div class="top"><h2>Students</h2><button class="main" data-act="edit-student">Add a student</button></div>
    <input id="search" type="search" placeholder="Find a student or song" aria-label="Find a student or song" value="${esc(search)}"><div id="found">${studentList()}</div>`;
}
function studentList() {
  const q = search.trim().toLowerCase();
  const list = state.students.filter(s => [s.name, ...s.songs.map(x => x.title)].some(t => t.toLowerCase().includes(q))).sort((a, b) => !!a.archived - !!b.archived || a.name.localeCompare(b.name));
  return list.length ? `<ul>${list.map(s => {
    const owed = c.total(c.unpaid(state, s.id));
    return `<li><button class="item" data-act="open" data-id="${s.id}"><span><b>${esc(s.name)}</b><small>${s.archived ? 'Stopped lessons' : esc([s.level, s.day == null ? 'No weekly time' : `${c.DAYS[s.day]}s ${clock(s.time)}`].filter(Boolean).join(', '))}</small></span>${owed ? `<span class="tag due">Owes ${esc(c.money(state, owed))}</span>` : ''}</button></li>`;
  }).join('')}</ul>` : `<p class="empty soft">${q ? 'Nobody matches that.' : 'No students yet.'}</p>`;
}

function studentScreen(s) {
  const last = c.lastTaught(state, s.id), owed = c.total(c.unpaid(state, s.id)), next = c.nextDate(s, today()), past = c.history(state, s.id);
  return `<div class="top"><button class="link" data-act="go" data-id="students">← Students</button><button data-act="edit-student" data-id="${s.id}">Edit</button></div>
    <h2>${esc(s.name)}</h2><p class="soft">${esc([s.level, s.archived ? 'Stopped lessons' : next && `${nice(next)}, ${clock(s.time)}, ${s.mins} minutes`, s.contact].filter(Boolean).join(' · '))}</p>
    ${s.goals ? `<p>${esc(s.goals)}</p>` : ''}
    <div class="row"><button class="main" data-act="lesson" data-id="${s.id}" data-date="${today()}" data-lesson="${past.find(l => l.date === today())?.id || ''}">Write up a lesson</button>${owed ? `<button data-act="pay" data-id="${s.id}">Mark ${esc(c.money(state, owed))} paid</button>` : ''}</div>
    ${last?.homework ? `<div class="note"><h3>Homework from ${nice(last.date)}</h3>${esc(last.homework)}<br><button class="link" data-act="send" data-id="${last.id}">Send to ${esc(s.name.split(' ')[0])}</button></div>` : ''}
    <h3>Songs</h3>${s.songs.map(x => `<div class="song"><span>${esc(x.title)}</span><button class="step" data-act="step" data-id="${s.id}" data-song="${esc(x.id)}" data-step="${Number(x.step)}" aria-label="${esc(x.title)}: ${c.SONG_STEPS[x.step]}. Change">${c.SONG_STEPS[x.step]}</button><button data-act="drop-song" data-id="${s.id}" data-song="${esc(x.id)}" aria-label="Remove ${esc(x.title)}">×</button></div>`).join('')}
    <form id="song-form" data-id="${s.id}" class="row" style="flex-wrap:nowrap"><input id="song-title" name="title" placeholder="Add a song" aria-label="Song title" required><button style="margin-top:4px">Add</button></form>
    <h3>Past lessons</h3>${past.length ? `<ul>${past.map(l => `<li><button class="item" data-act="lesson" data-id="${s.id}" data-date="${l.date}" data-lesson="${esc(l.id)}"><span><b>${nice(l.date, { day: 'numeric', month: 'short', year: 'numeric' })}</b><small>${esc(l.covered || 'No notes')}</small></span><span class="tag ${!l.paid && l.charge ? 'due' : ''}">${status({ lesson: l })}</span></button></li>`).join('')}</ul>` : '<p class="soft">None yet.</p>'}`;
}

const chordsScreen = () => `<div class="top"><h2>Chords</h2><button class="main" data-act="chord">Draw a chord</button></div><p class="soft">Attach any of these to a student's homework.</p>
  <div class="chords">${[...state.chords].sort((a, b) => a.name.localeCompare(b.name)).map(x => `<button data-act="chord" data-id="${esc(x.id)}">${esc(x.name)}${diagram(x)}</button>`).join('')}</div>`;

function moneyScreen() {
  const owed = c.unpaid(state), month = today().slice(0, 7), mine = state.lessons.filter(l => l.date.startsWith(month));
  const who = state.students.map(s => ({ s, list: owed.filter(l => l.studentId === s.id) })).filter(x => x.list.length).sort((a, b) => c.total(b.list) - c.total(a.list));
  return `${sampleBar()}<div class="top"><div><h2 class="big">${esc(c.money(state, c.total(owed)))}</h2><span class="soft">still to be paid</span></div></div>
    <p>This month: ${mine.filter(l => l.status === 'taught').length} lessons taught, ${esc(c.money(state, c.total(mine)))} charged, ${esc(c.money(state, c.total(mine.filter(l => l.paid))))} of it paid.</p>
    ${who.length ? `<ul>${who.map(({ s, list }) => `<li class="song"><button class="item link" style="flex:1;text-align:start" data-act="open" data-id="${s.id}"><span><b>${esc(s.name)}</b><small>${list.length} lesson${list.length > 1 ? 's' : ''}: ${list.map(l => nice(l.date, { day: 'numeric', month: 'short' })).join(', ')}</small></span></button><b>${esc(c.money(state, c.total(list)))}</b><button data-act="pay" data-id="${s.id}" aria-label="Mark ${esc(s.name)} as paid">Paid</button></li>`).join('')}</ul>` : '<p class="empty soft">Nobody owes you anything.</p>'}`;
}

function draw() {
  const route = location.hash.slice(1) || 'week', s = route.startsWith('student-') && c.student(state, route.slice(8));
  const tab = s ? 'students' : ['week', 'students', 'chords', 'money'].includes(route) ? route : 'week';
  view.innerHTML = s ? studentScreen(s) : { week: weekScreen, students: studentsScreen, chords: chordsScreen, money: moneyScreen }[tab]();
  document.querySelectorAll('#tabs a').forEach(a => a.hash === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}

// --- Sheets
const bar = title => `<div class="bar"><h2>${esc(title)}</h2><button type="button" data-act="close">Close</button></div>`;
function show(html) { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }

function lessonSheet(s, date, id) {
  const draft = readDraft(), old = state.lessons.find(l => l.id === id), key = id || s.id + date;
  const l = { date, time: s.time, status: 'taught', covered: '', homework: '', chords: [], charge: s.rate, paid: false, ...old, ...(draft?.key === key ? draft.values : {}) };
  const last = c.lastTaught(state, s.id, date, id);
  show(`<form id="lesson-form" data-id="${s.id}" data-lesson="${esc(id || '')}" data-key="${esc(key)}">${bar(s.name)}
    ${last ? `<div class="note"><h3>Last time, ${nice(last.date)}</h3>${esc(last.covered)}${last.homework ? `\n\n<b>Homework</b>\n${esc(last.homework)}` : ''}</div>` : '<p class="soft">First lesson in the book.</p>'}
    <fieldset><legend>How did it go?</legend><div class="pick">${[['taught', 'Taught'], ['missed', 'Missed'], ['cancelled', 'Cancelled']].map(([v, t]) => `<label><input type="radio" name="status" value="${v}" ${l.status === v ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>
    <label>What you covered<textarea id="covered" name="covered">${esc(l.covered)}</textarea></label>
    <label>Homework<textarea id="homework" name="homework">${esc(l.homework)}</textarea></label>
    <fieldset><legend>Chords to practise</legend><div class="pick">${state.chords.map(x => `<label><input type="checkbox" name="chords" value="${esc(x.id)}" ${l.chords.includes(x.id) ? 'checked' : ''}><span>${esc(x.name)}</span></label>`).join('')}</div></fieldset>
    <div class="two"><label>Date<input id="date" type="date" name="date" value="${esc(l.date)}" required></label><label>Time<input id="time" type="time" name="time" value="${esc(l.time)}"></label>
    <label>Charge<input id="charge" name="charge" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(l.charge)}"></label></div>
    <div class="pick" style="margin-top:14px"><label><input type="checkbox" name="paid" ${l.paid ? 'checked' : ''}><span>Paid</span></label></div>
    <div class="foot"><button class="main">Save lesson</button>${old ? `<button type="button" data-act="send" data-id="${esc(id)}">Send homework</button><button type="button" data-act="delete-lesson" data-id="${esc(id)}">Delete</button>` : ''}</div></form>`);
}
function lessonValues(form) {
  const f = new FormData(form);
  return { date: f.get('date'), time: f.get('time'), status: f.get('status'), covered: f.get('covered'), homework: f.get('homework'), chords: f.getAll('chords'), charge: f.get('status') === 'cancelled' ? 0 : Math.max(0, Number(f.get('charge')) || 0), paid: f.has('paid') };
}

function studentSheet(s) {
  const v = s || { name: '', level: '', day: null, time: '16:00', mins: 30, rate: state.students.at(-1)?.rate ?? '', contact: '', goals: '' };
  show(`<form id="student-form" data-id="${s?.id || ''}">${bar(s ? 'Edit student' : 'Add a student')}
    <label>Name<input id="name" name="name" value="${esc(v.name)}" required autocomplete="off"></label>
    <div class="two"><label>Weekly day<select id="day" name="day"><option value="">None</option>${[1, 2, 3, 4, 5, 6, 0].map(d => `<option value="${d}" ${v.day === d ? 'selected' : ''}>${c.DAYS[d]}</option>`).join('')}</select></label>
    <label>Time<input id="slot" name="time" type="time" value="${esc(v.time)}" required></label>
    <label>Minutes<input id="mins" name="mins" type="number" inputmode="numeric" min="5" max="600" value="${esc(v.mins)}" required></label>
    <label>Price per lesson<input id="rate" name="rate" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(v.rate)}"></label></div>
    <label>Level<input id="level" name="level" value="${esc(v.level)}" list="levels"></label><datalist id="levels"><option>Beginner<option>Intermediate<option>Advanced</datalist>
    <label>Phone or email<input id="contact" name="contact" value="${esc(v.contact)}" autocomplete="off"></label>
    <label>Goals and notes<textarea id="goals" name="goals">${esc(v.goals)}</textarea></label>
    <div class="foot"><button class="main">Save</button>${s ? `<button type="button" data-act="archive" data-id="${s.id}">${s.archived ? 'Restart lessons' : 'Stopped lessons'}</button><button type="button" data-act="delete-student" data-id="${s.id}">Delete</button>` : ''}</div></form>`);
}

let drawing;
function chordSheet(old) {
  drawing = old ? { ...old, frets: [...old.frets], typed: true, base: c.baseFret(old.frets) } : { name: '', frets: [0, 0, 0, 0, 0, 0], base: 1 };
  show(`<form id="chord-form">${bar(old ? 'Edit chord' : 'Draw a chord')}<p class="soft">Tap a fret to place a finger. Tap above the neck to switch a string between open and muted.</p>
    <div class="maker" id="maker"></div><div class="row" style="justify-content:center"><button type="button" data-act="neck" data-id="-1" aria-label="Down the neck">−</button><span id="base"></span><button type="button" data-act="neck" data-id="1" aria-label="Up the neck">+</button></div>
    <label>Name<input id="chord-name" name="name" value="${esc(drawing.name)}" required autocomplete="off"></label>
    <div class="foot"><button class="main">Save chord</button>${old ? `<button type="button" data-act="delete-chord" data-id="${esc(old.id)}">Delete</button>` : ''}</div></form>`);
  drawChord();
}
function drawChord() {
  $('#maker').innerHTML = diagram(drawing, true, drawing.base);
  $('#base').textContent = `From fret ${drawing.base}`;
  if (!drawing.typed) $('#chord-name').value = c.nameChord(drawing.frets);
}

const framed = self !== top;
const settingsSheet = () => show(`<div class="pane">${bar('Settings')}
  <label>Currency sign<input id="currency" value="${esc(state.currency)}" maxlength="4"></label>
  <h3>Backup</h3><p>Your students are kept only on this device, in this browser. Save a backup now and then, and before you change phones.</p>
  <div class="row">${framed ? '' : '<button class="main" data-act="backup">Save a backup</button>'}<button data-act="copy-backup">Copy backup</button></div>
  <label>Restore a backup<input id="restore" type="file" accept=".json,application/json"></label>
  <h3>On an iPhone</h3><p>Open the page in Safari, tap Share, then Add to Home Screen. It then works without a connection.</p></div>`);

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch { show(`<div class="pane">${bar('Copy this')}<textarea id="copy-text" rows="12" readonly>${esc(text)}</textarea></div>`); $('#copy-text').select(); }
}
async function backup() {
  const file = new File([JSON.stringify(state)], `music-teachers-helper-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) { try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; } }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// --- What each button does
const acts = {
  day: d => { picked = d.id; draw(); },
  shift: d => { picked = c.addDays(picked, Number(d.id)); draw(); },
  now: () => { picked = today(); draw(); },
  go: d => { location.hash = d.id; },
  open: d => { location.hash = 'student-' + d.id; scrollTo(0, 0); },
  close: () => sheet.close(),
  undo: () => { state = JSON.parse(undoTo); save(); $('#toast').classList.remove('on'); draw(); },
  examples: () => change(() => { state = { ...c.examples(today()), currency: state.currency }; }),
  clear: () => change(() => { state = { ...c.blank(), currency: state.currency, chords: state.chords, students: state.students.filter(s => !s.id.startsWith('ex-')), lessons: state.lessons.filter(l => !l.studentId.startsWith('ex-')) }; }, 'Examples cleared'),
  settings: settingsSheet,
  lesson: d => lessonSheet(c.student(state, d.id), d.date, d.lesson),
  'edit-student': d => studentSheet(c.student(state, d.id)),
  chord: d => chordSheet(state.chords.find(x => x.id === d.id)),
  pay: d => change(() => c.unpaid(state, d.id).forEach(l => { l.paid = true; }), 'Marked as paid'),
  step: d => change(() => { const x = c.student(state, d.id).songs.find(x => x.id === d.song); x.step = (x.step + 1) % 3; }),
  'drop-song': d => change(() => { const s = c.student(state, d.id); s.songs = s.songs.filter(x => x.id !== d.song); }, 'Song removed'),
  archive: d => { sheet.close(); change(() => { const s = c.student(state, d.id); s.archived = !s.archived; }, 'Student updated'); },
  'delete-lesson': d => { sheet.close(); writeDraft(null); change(() => { state.lessons = state.lessons.filter(l => l.id !== d.id); }, 'Lesson deleted'); },
  'delete-student': d => { sheet.close(); location.hash = 'students'; change(() => { state.students = state.students.filter(s => s.id !== d.id); state.lessons = state.lessons.filter(l => l.studentId !== d.id); }, 'Student and lessons deleted'); },
  'delete-chord': d => { sheet.close(); change(() => { state.chords = state.chords.filter(x => x.id !== d.id); }, 'Chord deleted'); },
  fret: d => { const i = +d.s, f = +d.f, now = drawing.frets[i]; drawing.frets[i] = f ? (now === f ? 0 : f) : now === 0 ? -1 : 0; drawChord(); },
  neck: d => { drawing.base = Math.min(15, Math.max(1, drawing.base + Number(d.id))); drawing.frets = drawing.frets.map(f => f > 0 && (f < drawing.base || f > drawing.base + 4) ? 0 : f); drawChord(); },
  backup, 'copy-backup': () => copy(JSON.stringify(state), 'Backup copied'),
  async send(d) {
    // From an open lesson, send what is on the screen rather than the last save.
    const form = $('#lesson-form'), saved = state.lessons.find(l => l.id === d.id);
    const text = c.homeworkText(state, sheet.open && form ? { ...saved, ...lessonValues(form) } : saved);
    if (navigator.share && !framed) { try { return await navigator.share({ text }); } catch (e) { if (e.name === 'AbortError') return; } }
    copy(text, 'Homework copied. Paste it into a message.');
  }
};
addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act](b.dataset); });
addEventListener('keydown', e => {
  if (!e.target.matches?.('rect[data-act]') || !['Enter', ' '].includes(e.key)) return;
  e.preventDefault();
  const { s, f } = e.target.dataset;
  acts.fret({ s, f });
  $(`rect[data-s="${s}"][data-f="${f}"]`).focus();
});

const saves = {
  'lesson-form': form => {
    const { id, lesson } = form.dataset, v = lessonValues(form), old = state.lessons.find(l => l.id === lesson);
    writeDraft(null);
    sheet.close();
    change(() => old ? Object.assign(old, v) : state.lessons.push({ id: uid(), studentId: id, ...v }), 'Lesson saved');
  },
  'student-form': form => {
    const v = Object.fromEntries(new FormData(form)), old = c.student(state, form.dataset.id);
    Object.assign(v, { name: v.name.trim(), day: v.day === '' ? null : Number(v.day), mins: Number(v.mins), rate: Number(v.rate) || 0 });
    if (!v.name) return;
    sheet.close();
    change(() => old ? Object.assign(old, v) : state.students.push({ id: uid(), since: today(), songs: [], ...v }), 'Student saved');
    navigator.storage?.persist?.().catch(() => {});
  },
  'chord-form': form => {
    const name = form.elements.name.value.trim(), { frets } = drawing, old = state.chords.find(x => x.id === drawing.id);
    if (!name) return;
    sheet.close();
    change(() => old ? Object.assign(old, { name, frets }) : state.chords.push({ id: uid(), name, frets }), 'Chord saved');
  },
  'song-form': form => {
    const title = form.elements.title.value.trim();
    if (title) change(() => c.student(state, form.dataset.id).songs.push({ id: uid(), title, step: 0 }));
  }
};
addEventListener('submit', e => { e.preventDefault(); saves[e.target.id]?.(e.target); });
addEventListener('input', e => {
  const form = e.target.closest('#lesson-form');
  if (form) writeDraft({ key: form.dataset.key, values: lessonValues(form) }); // a phone call mid-lesson loses nothing
  if (e.target.id === 'search') { search = e.target.value; $('#found').innerHTML = studentList(); }
  if (e.target.id === 'chord-name') drawing.typed = !!e.target.value;
  if (e.target.id === 'currency') { state.currency = e.target.value; save(); draw(); }
});
addEventListener('change', async e => {
  if (e.target.id !== 'restore' || !e.target.files[0]) return;
  try { const next = c.readBackup(await e.target.files[0].text()); sheet.close(); change(() => { state = next; }, 'Backup restored'); }
  catch (err) { toast(err.message); }
});
sheet.addEventListener('close', () => document.body.append($('#toast')));
addEventListener('hashchange', draw);
// Another tab saved something: show it here rather than overwrite it later.
addEventListener('storage', e => { if (e.key === KEY) { load(); draw(); } });
let opened = today();
document.addEventListener('visibilitychange', () => { if (!document.hidden && today() !== opened) { if (picked === opened) picked = today(); opened = today(); draw(); } });

load();
draw();
if (!framed) navigator.serviceWorker?.register('sw.js').catch(() => {});
