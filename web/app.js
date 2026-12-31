import * as db from './db.js';
import { Recording, openScrub, micProblem, openMic } from './audio.js';
import { FINISHES, key, machine, shareArt, studioMic } from './tape.js';
import { A4_RANGE, Strobe, strobeFace } from './strobe.js';
import { chartPDF, chartText } from './chart.js';
import { listenForLyrics } from './lyrics.js';
import { loudest, renderEdit } from './edit.js';
import { openStudio } from './studio.js';
import { ALL_KEYS, commonChords, keyName, mix, nextTitle, parseLyrics, resample, shiftKey, spans, toInt16, transposeSong, wavHeader, zip } from './music.js';

const SECTIONS = {
  intro: ['Intro', '#8a8172'], verse: ['Verse', '#3d8096'], pre: ['Pre-chorus', '#6b9a69'], chorus: ['Chorus', '#dd8a1c'],
  bridge: ['Bridge', '#8d5b8a'], solo: ['Solo', '#c4503a'], outro: ['Outro', '#9b7b5a'], keeper: ['Keeper', '#64902f'],
};
const app = document.getElementById('app');
const state = { songs: [], takes: [], listening: new Set(), song: null, take: null, tab: 'takes', editing: false, search: '' };
const prefs = { click: false, bpm: 100, beats: 4, bars: 1, keepGoing: false, a4: 440, finish: 'cream', backing: 1.6, natural: true, ...JSON.parse(localStorage.getItem('prefs') || '{}') };
const savePrefs = () => localStorage.setItem('prefs', JSON.stringify(prefs));
const dress = () => { document.documentElement.dataset.finish = prefs.finish; };
dress();
const reels = () => machine(prefs.finish);

// ---- Small helpers ----

// Builds an element. Text always goes in as text, never as HTML.
function h(tag, attributes, ...children) {
  const [name, ...classes] = tag.split('.'), el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attributes || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat(3).filter(c => c != null && c !== false));
  return el;
}
const clock = s => { s = Math.max(0, s); const m = Math.floor(s / 60), r = String(Math.floor(s % 60)).padStart(2, '0'); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${r}` : `${m}:${r}`; };
const precise = s => `${clock(s)}.${Math.floor(Math.max(0, s) * 10) % 10}`;
const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const findSong = id => state.songs.find(s => s.id === id), findTake = id => state.takes.find(t => t.id === id);
const takesIn = id => state.takes.filter(t => (t.songId || null) === (id || null)).sort((a, b) => b.favorite - a.favorite || b.created - a.created);

function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', { role: 'status' }, message);
  document.body.append(el);
  setTimeout(() => el.remove(), Math.max(3000, message.length * 70)); // Longer messages stay for longer.
}
const failed = error => { console.error(error); toast('That couldn’t be saved. Your phone may be out of storage.'); };

// Asks a question. Resolves to the chosen action's value, or null.
function ask(title, { text, field, actions }) {
  return new Promise(resolve => {
    const input = field !== undefined && h('input', { type: 'text', value: field, 'aria-label': title });
    const close = value => { dialog.close(); dialog.remove(); resolve(value); };
    const dialog = h('dialog', { oncancel: e => { e.preventDefault(); close(null); } },
      h('h2', {}, title), text && h('p.soft', {}, text), input,
      h('div.actions', {}, actions.map(([label, value, style]) => h(`button.${style || 'accent'}`, { onclick: () => close(input ? input.value.trim() : value) }, label)),
        h('button', { onclick: () => close(null) }, 'Cancel')));
    document.body.append(dialog);
    dialog.showModal();
  });
}
function sheet(title, build, onClose, leave = 'Done') {
  // The heading takes the focus, so the keyboard doesn't jump up over a sheet that opens with a text box.
  const body = h('div'), dialog = h('dialog', {}, h('h2', { tabIndex: -1, autofocus: true }, title), body, h('div.actions', {}, h('button.primary', { onclick: () => dialog.close() }, leave)));
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  const draw = () => body.replaceChildren(...[build(draw)].flat(3).filter(Boolean));
  document.body.append(dialog);
  draw();
  dialog.showModal();
  return draw;
}

// ---- Changing things ----

const saveSong = song => { song.updated = Date.now(); return db.put('songs', song).catch(failed); };
const saveTake = take => db.put('takes', take).catch(failed);
async function addSong(title) {
  const song = { id: crypto.randomUUID(), title: title || 'Untitled Song', created: Date.now(), lyrics: '', key: null, bpm: null, beats: 4, capo: 0 };
  state.songs.push(song);
  await saveSong(song);
  return song;
}
function moveTake(take, songId) {
  // Numbered names belong where they were made. Names someone chose are kept.
  if (/^(Idea|Take) \d+$/.test(take.title)) take.title = nextTitle(state.takes, songId);
  take.songId = songId;
  const song = findSong(songId);
  if (song && !song.key && take.key) { song.key = take.key; saveSong(song); }
  return saveTake(take);
}
async function removeTake(take) {
  await db.deleteTake(take.id, layersOf(take).map(l => l.id));
  state.takes = state.takes.filter(t => t !== take);
}

const layersOf = take => take.layers || [];
const fullLength = take => Math.max(take.duration, ...layersOf(take).map(l => l.offset + l.duration));
async function int16Of(audioId) {
  const parts = await db.getAudio(audioId), out = new Int16Array(parts.reduce((n, p) => n + p.byteLength / 2, 0));
  let at = 0;
  for (const part of parts) { out.set(new Int16Array(part), at); at += part.byteLength / 2; }
  return out;
}

async function samplesOf(take, limit = Infinity) {
  const parts = (await db.getAudio(take.id)).map(b => new Int16Array(b));
  const total = Math.min(limit, parts.reduce((n, p) => n + p.length, 0)), out = new Float32Array(total);
  let at = 0;
  for (const part of parts) for (let i = 0; i < part.length && at < total; i++) out[at++] = part[i] / 32768;
  return out;
}
// The take as it should sound, with its layers mixed in.
async function wavOf(take) {
  if (layersOf(take).length) {
    const tracks = [{ id: take.id, sampleRate: take.sampleRate, offset: 0, volume: take.volume ?? 1, muted: take.muted }, ...layersOf(take)];
    const heard = await Promise.all(tracks.map(async t => ({ sampleRate: t.sampleRate, offset: t.offset, volume: t.muted ? 0 : t.volume, samples: await int16Of(t.id) })));
    const mixed = mix(heard, take.sampleRate);
    return new Blob([wavHeader(mixed.byteLength, take.sampleRate), mixed], { type: 'audio/wav' });
  }
  const parts = await db.getAudio(take.id);
  return new Blob([wavHeader(parts.reduce((n, p) => n + p.byteLength, 0), take.sampleRate), ...parts], { type: 'audio/wav' });
}
const worker = new Worker('listen-worker.js', { type: 'module' });
worker.onmessage = ({ data }) => {
  state.listening.delete(data.id);
  const take = findTake(data.id);
  if (!take) return;
  take.key ??= data.key;
  take.bpm ??= data.bpm;
  saveTake(take);
  const song = findSong(take.songId);
  if (song && !song.key && take.key) { song.key = take.key; saveSong(song); }
  // Don't redraw underneath someone who is typing.
  if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) render();
};
async function listen(take) {
  state.listening.add(take.id);
  const samples = await samplesOf(take, take.sampleRate * 90);
  worker.postMessage({ samples, sampleRate: take.sampleRate, id: take.id }, [samples.buffer]);
}
// Works out the length and waveform from the sound itself, for imports and recovered takes.
async function measure(take) {
  const samples = await samplesOf(take), step = Math.max(1, Math.floor(take.sampleRate / 20)), peaks = [];
  for (let i = 0; i < samples.length; i += step) { let top = 0; for (let j = i; j < i + step && j < samples.length; j++) top = Math.max(top, Math.abs(samples[j])); peaks.push(top); }
  take.duration = samples.length / take.sampleRate;
  take.peaks = resample(peaks, Math.min(400, peaks.length));
}
const newTake = (songId, extra) => ({ id: crypto.randomUUID(), title: nextTitle(state.takes, songId), created: Date.now(), songId: songId || null, sampleRate: 48000, duration: 0, peaks: [], marks: [], key: null, bpm: null, beats: 4, favorite: false, notes: '', ...extra });

async function importFiles(files, songId) {
  for (const file of files) {
    toast(`Importing ${file.name}…`);
    try {
      const context = new (window.AudioContext || window.webkitAudioContext)(), audio = await context.decodeAudioData(await file.arrayBuffer());
      context.close();
      const take = newTake(songId, { title: file.name.replace(/\.[^.]+$/, ''), sampleRate: audio.sampleRate });
      const left = audio.getChannelData(0), right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;
      for (let at = 0, n = 0; at < left.length; at += audio.sampleRate, n++) {
        const piece = left.slice(at, at + audio.sampleRate);
        for (let i = 0; i < piece.length; i++) piece[i] = (piece[i] + right[at + i]) / 2;
        await db.putAudio(take.id, n, toInt16(piece).buffer);
      }
      await measure(take);
      await db.put('takes', take);
      state.takes.push(take);
      listen(take);
      toast(`Imported ${file.name}`);
    } catch (error) {
      console.error(error);
      toast(`${file.name} couldn’t be imported.`);
    }
  }
  render();
}

const fileName = text => text.replace(/[/\\:*?"<>|]/g, '-').slice(0, 80) || 'Untitled';
async function share(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (error) { if (error.name !== 'AbortError') toast('Sharing didn’t work. Try again.'); }
    return;
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const makeMP3 = (samples, sampleRate) => new Promise((resolve, reject) => {
  const maker = new Worker('mp3-worker.js');
  maker.onmessage = ({ data }) => { maker.terminate(); data.error ? reject(data.error) : resolve(new Blob(data.parts, { type: 'audio/mpeg' })); };
  maker.onerror = error => { maker.terminate(); reject(error.message); };
  // MP3 allows only a few sample rates.
  if (![32000, 44100, 48000].includes(sampleRate)) { samples = mix([{ samples, sampleRate, offset: 0, volume: 1 }], 44100); sampleRate = 44100; }
  maker.postMessage({ samples, sampleRate });
});
const shareButton = onclick => h('button.sharer', { 'aria-label': 'Share', onclick }, shareArt(), 'Share');
// Everything there is to send: the recording, the chord chart and the words.
// Sound files are made first and shared on a second tap, because phones only open the share sheet straight after a tap.
function shareSheet(take, song = findSong(take?.songId)) {
  let mp3 = null, wav = null, busy = '', chords = true;
  const make = async (kind, draw) => {
    busy = kind; draw();
    try {
      wav ??= await wavOf(take);
      if (kind === 'mp3') mp3 = await makeMP3(new Int16Array(await wav.slice(44).arrayBuffer()), take.sampleRate);
    } catch (error) { console.error(error); toast('That file couldn’t be made. Try the other kind.'); }
    busy = ''; draw();
  };
  const size = blob => `${(blob.size / 1e6).toFixed(1)} MB`, name = song && fileName(song.title);
  const choice = (label, about, onclick, ready) => h(`button.choice${ready ? '.ready' : ''}`, { disabled: !!busy, onclick }, h('b', {}, label), h('span.soft', {}, about));
  sheet('Share', draw => [
    take && [h('h2.pictured', {}, shareArt('record'), take.title), h('div.card', {},
      mp3 ? choice('Share the MP3', `Ready, ${size(mp3)}`, () => share(new File([mp3], fileName(take.title) + '.mp3', { type: 'audio/mpeg' })), true)
        : choice('Recording, MP3', busy === 'mp3' ? 'Making it…' : 'Small. Best for texts and email', () => make('mp3', draw)),
      wav && !busy ? choice('Share the WAV', `Ready, ${size(wav)}`, () => share(new File([wav], fileName(take.title) + '.wav', { type: 'audio/wav' })), true)
        : choice('Recording, WAV', busy === 'wav' ? 'Getting it…' : 'Full quality. Best for a studio', () => make('wav', draw)))],
    song?.lyrics.trim() && [h('h2.pictured', {}, shareArt('paper'), 'Lyrics and chords'), h('div.card', {},
      choice('Chord chart, PDF', 'To print, or email to the band', () => {
        try { share(new File([chartPDF(song, { chords })], `${name}.pdf`, { type: 'application/pdf' })); } catch (error) { console.error(error); toast('The PDF couldn’t be made. Try sending the words instead.'); }
      }),
      choice('Words, as a message', 'Goes straight into a text or email', () => shareText(song.title, chartText(song, { chords }))),
      toggle('Include chords', chords, v => { chords = v; }))]]);
}
async function shareText(title, text) {
  if (navigator.share) { try { await navigator.share({ title, text }); } catch (error) { if (error.name !== 'AbortError') toast('Sharing didn’t work. Try again.'); } return; }
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into a message.'); } catch { toast('Sharing isn’t available in this browser.'); }
}
async function makeBackup() {
  const files = [], used = new Set(), text = new TextEncoder();
  const unique = (folder, name, ext) => { let path = `${folder}/${name}.${ext}`; for (let n = 2; used.has(path); n++) path = `${folder}/${name} ${n}.${ext}`; used.add(path); return path; };
  for (const song of state.songs) files.push({ name: unique('Riffbook/Lyrics', fileName(song.title), 'txt'), data: text.encode(`${song.title}\n${song.key ? 'Key ' + keyName(song.key) : ''}\n\n${song.lyrics}`) });
  for (const take of state.takes) {
    const folder = `Riffbook/${take.songId ? fileName(findSong(take.songId)?.title || 'Song') : 'Ideas'}`;
    files.push({ name: unique(folder, fileName(take.title), 'wav'), data: new Uint8Array(await (await wavOf(take)).arrayBuffer()) });
  }
  return new File(zip(files), `Riffbook backup ${new Date().toLocaleDateString('en-CA')}.zip`, { type: 'application/zip' });
}

// ---- One screen ----
// The tape machine stays put. The tabs change what is underneath it, and songs slide in from the left.

let active = false, player = null, writer = null, drawDeck = () => {};
const TABS = { takes: 'Recordings', tracks: 'Layers', practice: 'Practice', lyrics: 'Lyrics', tuner: 'Tuner' };
const TAB_ICONS = {
  // Reels, a stack of sheets, a metronome, a pencil and a tuning fork.
  takes: 'M6.5 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M17.5 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M6.5 16h11', tracks: 'M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5', practice: 'M9 3h6l4 18H5zM6.3 15h11.4M12 15l6-10',
  lyrics: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', tuner: 'M12 21v-7M12 14a5 5 0 0 1-5-5V3M12 14a5 5 0 0 0 5-5V3',
};
const SCISSORS = 'M6 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M6 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M8 7.5L20 18M8 16.5L20 6';
function icon(path) { const el = h('span.icon', { 'aria-hidden': 'true' }); el.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`; return el; }

// Puts a song on the machine (null is Ideas), with one of its takes threaded.
function open(songId, takeId, { tab = state.tab, step = true } = {}) {
  writer?.abandon();
  writer = null;
  songId = findSong(songId) ? songId : null;
  if (step && songId !== state.song) history.pushState({ song: songId }, '');
  Object.assign(state, { song: songId, take: findTake(takeId)?.id ?? takesIn(songId)[0]?.id ?? null, editing: false });
  prefs.last = songId;
  savePrefs();
  showTab(tab);
  scrollTo(0, 0);
}
function showTab(tab) {
  if (tab !== 'lyrics') writer?.stop();
  if (tab !== state.tab) state.editing = false;
  if (tab !== 'tuner') stopTuner();
  state.tab = tab;
  if (tab === 'tuner') { stopScrub(); player?.audio.pause(); startTuner(); }
  render();
}
addEventListener('popstate', event => {
  document.querySelectorAll('dialog').forEach(d => d.close());
  if (!active) open(event.state?.song ?? null, null, { step: false });
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && state.tab === 'tuner') showTab('takes'); });

function render() {
  const song = findSong(state.song), take = findTake(state.take);
  if (player?.take !== take) { player?.close(); player = take ? new Player(take, () => drawDeck()) : null; }
  const tuning = state.tab === 'tuner', click = song?.bpm || prefs.bpm;
  const facts = song ? [song.key ? keyName(song.key) : 'Set key', song.bpm ? `${song.bpm} BPM` : 'Set tempo', song.capo && `Capo ${song.capo}`] : [take?.key && keyName(take.key), take?.bpm && `${take.bpm} BPM`];
  practising = null;
  const deck = tapeDeck(take, tuning);
  app.replaceChildren(
    h('div.top', {}, menuButton(), h('button.songname.serif', { 'aria-label': `${song?.title || 'Ideas'}. Change song`, onclick: menu }, h('span', {}, song?.title || 'Ideas'), h('i', {}, '▾')),
      h('button.accent.plus', { 'aria-label': 'New song', onclick: newSong }, '+')),
    h('div.machine.face', {}, deck.face), h('div.machine.base', {}, deck.keys),
    ...(tuning ? [] : [deck.wave,
      state.tab !== 'practice' && h('div.row.facts', {}, song ? h('button.accent', { onclick: () => songSheet(song) }, facts.filter(Boolean).join('  ·  ') + '  ›') : h('span.soft', {}, facts.filter(Boolean).join('  ·  ')),
        h('button.accent', { onclick: () => clickSheet(song?.id) }, prefs.click ? `Metronome ${click}` : 'Metronome off'))].filter(Boolean)),
    h('main.panel', {}, { takes: takesPanel, tracks: tracksPanel, practice: practicePanel, lyrics: lyricsPanel, tuner: tunerPanel }[state.tab](song, take)),
    h('nav.tabbar', { 'aria-label': 'Sections' }, Object.entries(TABS).map(([id, label]) => h('button', { 'aria-current': state.tab === id ? 'page' : false, onclick: () => { if (state.tab !== id) showTab(id); } }, icon(TAB_ICONS[id]), label))));
  drawDeck();
}

// The side menu: every song and tool, one tap from anywhere.
const menuButton = () => h('button.menu', { 'aria-label': 'Menu', onclick: menu }, h('i'), h('i'), h('i'));
function menu() {
  if (active || document.querySelector('dialog')) return;
  const close = () => drawer.close(), then = act => () => { close(); act(); };
  const link = (label, act, current, extra) => h('button.link', { onclick: then(act), 'aria-current': current ? 'page' : false }, h('span.grow', {}, label), extra && h('span.soft.nums', {}, extra));
  const list = h('nav'), count = id => String(takesIn(id).length || '');
  const draw = () => {
    const q = state.search.trim().toLowerCase(), has = (...t) => t.some(x => x.toLowerCase().includes(q));
    const activity = s => Math.max(s.updated, ...state.takes.filter(t => t.songId === s.id).map(t => t.created));
    const songs = state.songs.filter(s => !q || has(s.title, s.lyrics)).sort((a, b) => activity(b) - activity(a)), takes = q ? state.takes.filter(t => has(t.title, t.notes)) : [];
    list.replaceChildren(...[
      !q && link('Ideas', () => open(null), !state.song, count(null)), !q && link('+ New song', newSong),
      songs.length && h('h2', {}, 'Songs'), songs.map(s => link(s.title, () => open(s.id), state.song === s.id, count(s.id))),
      takes.length && h('h2', {}, 'Takes'), takes.map(t => link(t.title, () => open(t.songId, t.id, { tab: 'takes' }), false, findSong(t.songId)?.title || 'Ideas')),
      q && !songs.length && !takes.length && h('p.soft', { style: 'padding:14px 10px' }, 'Nothing found. Try another word.')].flat().filter(Boolean));
  };
  const drawer = h('dialog.drawer', { 'aria-label': 'Menu' },
    h('div.brand.serif', { tabIndex: -1, autofocus: true }, 'Riffbook'),
    state.songs.length + state.takes.length > 3 && h('input', { type: 'search', placeholder: 'Titles, lyrics and notes', value: state.search, 'aria-label': 'Search', oninput: e => { state.search = e.target.value; draw(); } }),
    list, h('div.tools', {}, link('Import audio', () => pickFiles(state.song)), link('Settings', settings)));
  draw();
  drawer.addEventListener('click', e => { if (e.target === drawer) close(); });
  drawer.addEventListener('close', () => { state.search = ''; drawer.remove(); });
  let from = null;
  drawer.addEventListener('pointerdown', e => { from = e.clientX; });
  drawer.addEventListener('pointermove', e => { if (from !== null && from - e.clientX > 60) { from = null; close(); } });
  document.body.append(drawer);
  drawer.showModal();
}
// Swiping right from near the left edge opens it too. The very edge belongs to the phone's own back swipe.
let swipe = null;
addEventListener('touchstart', e => { const t = e.touches[0]; swipe = e.touches.length === 1 && t.clientX > 22 && t.clientX < 150 && !e.target.closest('canvas, input, textarea, select, dialog, .deck, .chips, .recorder') ? [t.clientX, t.clientY] : null; }, { passive: true });
addEventListener('touchmove', e => {
  if (!swipe) return;
  const t = e.touches[0], dx = t.clientX - swipe[0], dy = Math.abs(t.clientY - swipe[1]);
  if (dy > 30) swipe = null;
  else if (dx > 70) { swipe = null; menu(); }
}, { passive: true });
const pickFiles = songId => { const input = h('input', { type: 'file', accept: 'audio/*,.m4a,.mp3,.wav', multiple: true, onchange: () => importFiles([...input.files], songId) }); input.click(); };

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function installNote() {
  if (installed || !/iPhone|iPad/.test(navigator.userAgent)) return null;
  return h('div.note', {}, h('b', {}, 'Add Riffbook to your Home Screen first'),
    h('p.soft', {}, 'Tap Safari’s Share button, then Add to Home Screen, and open it from there. Recordings made here in Safari stay in Safari, and Safari may clear them.'));
}
async function newSong() {
  const title = await ask('New song', { field: '', actions: [['Create', true]] });
  if (title !== null) open((await addSong(title)).id, null, { tab: 'lyrics' });
}
function settings() {
  let backup = null, busy = false;
  sheet('Settings', draw => [
    h('h2', {}, 'Your recordings'),
    h('p.soft', {}, 'They are kept only on this phone, in this app. Deleting the app deletes them, so save a backup to Files now and then.'),
    backup ? h('button.primary', { onclick: () => share(backup) }, 'Share or save backup')
      : h('button.accent', { disabled: busy || !(state.takes.length + state.songs.length), onclick: async () => { busy = true; draw(); try { backup = await makeBackup(); } catch (e) { console.error(e); toast('The backup was too big to make in one go. Share takes one at a time instead.'); } busy = false; draw(); } }, busy ? 'Preparing…' : 'Prepare a backup'),
    h('br'), h('button.accent', { onclick: () => pickFiles(null) }, 'Import audio'),
    h('h2', {}, 'Tape machine'), h('div.finishes', {}, Object.entries(FINISHES).map(([id, f]) => h('button', { 'aria-pressed': String(prefs.finish === id), onclick: () => { prefs.finish = id; savePrefs(); dress(); draw(); } },
      h('i', { style: `background:linear-gradient(135deg,${f.face})` }), f.label))),
    h('h2', {}, 'Recording'), toggle('Natural dynamics', prefs.natural, v => { prefs.natural = v; savePrefs(); draw(); }),
    h('p.soft', {}, prefs.natural ? 'Quiet stays quiet and loud stays loud. Best for music.' : 'Your phone evens out the volume and cuts noise. Best for speech.'),
    h('h2', {}, 'Tuner'), stepper('A4', prefs.a4, ...A4_RANGE, 1, v => { prefs.a4 = v; savePrefs(); draw(); }, v => `${v} Hz`),
  ], () => render());
}

// ---- Shared controls ----

function stepper(label, value, min, max, step, change, format = String) {
  const set = v => change(Math.min(max, Math.max(min, v)));
  return h('div.row.line', {}, h('span.grow', {}, label), h('span.soft.nums', {}, format(value)),
    h('button.accent', { 'aria-label': `${label} down`, style: 'width:44px;font-size:24px', onclick: () => set(value - step) }, '−'),
    h('button.accent', { 'aria-label': `${label} up`, style: 'width:44px;font-size:24px', onclick: () => set(value + step) }, '+'));
}
let taps = [];
function tempoControls(bpm, change) {
  return [stepper('Tempo', bpm, 40, 240, 1, v => change(Math.round(v)), v => `${v} BPM`),
    h('button.accent', { onclick: e => {
      if (e.timeStamp - (taps.at(-1) || 0) > 2000) taps = [];
      taps = [...taps, e.timeStamp].slice(-8);
      if (taps.length > 2) change(Math.min(240, Math.max(40, Math.round(60000 * (taps.length - 1) / (taps.at(-1) - taps[0])))));
    } }, 'Tap tempo')];
}
const keyPicker = (key, change) => h('label.row.line', {}, 'Key', h('select', { onchange: e => change(e.target.value === '' ? null : ALL_KEYS[e.target.value]) },
  h('option', { value: '' }, 'Not set'), ALL_KEYS.map((k, i) => h('option', { value: i, selected: !!key && k.tonic === key.tonic && k.minor === key.minor }, keyName(k)))));
const toggle = (label, on, change) => h('label.row.line', {}, h('span.grow', {}, label), h('input', { type: 'checkbox', checked: on, onchange: e => change(e.target.checked) }));

function clickSheet(songId) {
  const song = findSong(songId);
  sheet('Metronome', draw => {
    const set = (k, v) => { prefs[k] = v; savePrefs(); draw(); };
    const setSong = (k, v) => { if (song) { song[k] = v; saveSong(song); draw(); } else set(k, v); };
    return [toggle('Count me in before recording', prefs.click, v => set('click', v)),
      prefs.click && [tempoControls(song?.bpm || prefs.bpm, v => setSong('bpm', v)),
        stepper('Beats per bar', song?.beats || prefs.beats, 2, 12, 1, v => setSong('beats', v)),
        stepper('Count-in bars', prefs.bars, 1, 2, 1, v => set('bars', v)),
        toggle('Keep it going while I record', prefs.keepGoing, v => set('keepGoing', v)),
        h('p.soft', {}, 'Only with headphones, or the click ends up in your take.')]];
  }, render);
}

// ---- Song ----

function lyricSheet(source) {
  return h('div.sheet', {}, parseLyrics(source).map(line => {
    if (line.blank) return h('br');
    if (line.heading) return h('h3', {}, line.heading);
    const chords = line.segments.some(s => s.chord);
    return h('p', {}, line.segments.flatMap(({ chord, text }) => (text.match(/\S*\s*/g).filter(Boolean).length ? text.match(/\S*\s*/g).filter(Boolean) : [' '])
      .map((word, i) => h('span.word', {}, chords && h('b', {}, i === 0 && chord ? chord + ' ' : ''), word))));
  }));
}
function lyricsPanel(song, take) {
  if (!song) return h('div.empty', {}, h('b', {}, 'Lyrics belong to a song'), h('p', {}, take ? 'Give this idea a title and start writing.' : 'Start a song to write its words.'), h('br'),
    h('button.primary', { onclick: async () => {
      const title = await ask('New song', { field: '', actions: [['Create', true]] });
      if (title === null) return;
      const made = await addSong(title);
      if (take) await moveTake(take, made.id);
      open(made.id, take?.id, { tab: 'lyrics' });
    } }, take ? 'Make this a song' : 'New song'));
  const flip = h('button.accent', { onclick: () => { state.editing = !state.editing; render(); } }, state.editing ? 'Done' : 'Edit');
  if (!state.editing) return [lyricMic(song), song.lyrics.trim() ? [h('div.row.head', {}, h('h2.grow', {}, 'Lyrics'), shareButton(() => shareSheet(take, song)), flip), lyricSheet(song.lyrics)]
    : h('div.empty', {}, h('b', {}, 'No lyrics yet'), h('p', {}, 'Write words, and drop chords in as you go.'), h('br'), h('button.primary', { onclick: () => { state.editing = true; render(); document.querySelector('textarea.lyrics').focus(); } }, 'Start writing'))];
  let timer;
  const box = h('textarea.lyrics', { value: song.lyrics, placeholder: '[Verse]\n[Am]Words with [F]chords in brackets', 'aria-label': 'Lyrics', autocapitalize: 'sentences',
    oninput: () => { song.lyrics = box.value; clearTimeout(timer); timer = setTimeout(() => saveSong(song), 300); }, onblur: () => saveSong(song) });
  const insert = text => { const at = box.selectionEnd; box.setRangeText(text, box.selectionStart, at, 'end'); box.dispatchEvent(new Event('input')); box.focus(); };
  // Holding on to the focus keeps the keyboard up.
  const chip = (label, text) => h('button', { onpointerdown: e => e.preventDefault(), onclick: () => insert(text) }, label);
  return [h('div.row.head', {}, h('h2', {}, 'Lyrics'), flip),
    h('div.chips.scroll', {}, commonChords(shiftKey(song.key, -song.capo) || { tonic: 0, minor: false }).map(c => chip(c, `[${c}]`)), ['Verse', 'Chorus', 'Bridge'].map(x => chip(x, `\n[${x}]\n`))), box];
}
// Writes down what you sing or say, underneath what is already there.
function lyricMic(song) {
  const partial = h('p.partial.serif', { role: 'status' }), box = h(song.lyrics.trim() ? 'div.air.compact' : 'div.air');
  const mic = studioMic(() => {
    if (writer) return writer.stop();
    if (scrubbing) { stopScrub(); render(); return document.querySelector('.airmic')?.click(); }
    let count = 0;
    mic.set(true);
    partial.textContent = 'Go ahead…';
    writer = listenForLyrics({
      onPartial: text => { if (text || count) partial.textContent = text; },
      onLine: text => {
        count++;
        song.lyrics = song.lyrics.replace(/\s*$/, '') + (song.lyrics.trim() ? '\n' : '') + text[0].toUpperCase() + text.slice(1) + '\n';
        saveSong(song);
        render();
      },
      onEnd: problem => {
        writer = null;
        mic.set(false);
        partial.textContent = '';
        if (problem === 'unavailable') {
          state.editing = true;
          render();
          document.querySelector('textarea.lyrics')?.focus();
          ask('Use the microphone on your keyboard', { text: 'This browser doesn’t let Riffbook write down your singing. Tap the lyrics, then the small microphone on your phone’s keyboard, and sing or speak.', actions: [['OK', true]] });
        } else if (problem === 'blocked') toast('Riffbook isn’t allowed to listen. Allow the microphone and speech recognition for this site in your phone’s Settings.');
        else if (problem === 'offline') toast('Writing down lyrics needs the internet. Try again when you’re connected.');
        else if (problem === 'quiet') toast('Didn’t catch that. Try singing a little clearer, or speak the line.');
        render();
      },
    });
  });
  // The microphone stays put while lines arrive, so one that is listening is reused.
  if (writer && lyricMic.live?.song === song) return lyricMic.live.box;
  box.append(mic, h('p.soft', {}, 'Sing clearly, or just speak. Your browser sends the sound to Apple or Google to be written down.'), partial);
  lyricMic.live = { song, box };
  return box;
}
async function deleteSong(song) {
  const count = takesIn(song.id).length;
  const choice = await ask(`Delete “${song.title}”?`, count
    ? { text: 'The lyrics will be deleted either way.', actions: [['Delete song, keep its takes in Ideas', 'keep'], ['Delete song and its takes', 'all', 'danger']] }
    : { text: 'This can’t be undone.', actions: [['Delete song', 'all', 'danger']] });
  if (!choice) return;
  try {
    for (const take of takesIn(song.id).reverse()) await (choice === 'keep' ? moveTake(take, null) : removeTake(take));
    await db.deleteSong(song.id);
    state.songs = state.songs.filter(s => s !== song);
    open(null, null, { tab: 'takes' });
  } catch (error) { failed(error); }
}
function songSheet(song) {
  sheet('Song details', draw => {
    const set = change => { Object.assign(song, change); saveSong(song); draw(); };
    return [h('input.title', { type: 'text', value: song.title, 'aria-label': 'Song title', onchange: e => { song.title = e.target.value.trim() || 'Untitled Song'; saveSong(song); } }),
      keyPicker(song.key, key => set({ key })),
      stepper('Capo', song.capo, 0, 11, 1, capo => set({ capo }), v => v ? `Fret ${v}` : 'None'),
      song.capo > 0 && song.key && h('p.soft', {}, `Sounds in ${keyName(song.key)}. Play ${keyName(shiftKey(song.key, -song.capo))} shapes.`),
      song.bpm ? [tempoControls(song.bpm, bpm => set({ bpm })), h('button.accent', { style: 'margin-left:20px', onclick: () => set({ bpm: null }) }, 'Clear tempo')] : h('button.accent', { onclick: () => set({ bpm: 100 }) }, 'Set tempo'),
      stepper('Beats per bar', song.beats || 4, 2, 12, 1, beats => set({ beats })),
      h('div.row', {}, h('span.grow', {}, 'Transpose'), h('button.accent', { onclick: () => set(transposeSong(song, -1)) }, 'Down'), h('button.accent', { style: 'padding:0 12px', onclick: () => set(transposeSong(song, 1)) }, 'Up')),
      shareButton(e => { e.target.closest('dialog').close(); shareSheet(findTake(state.take), song); }), h('br'),
      h('button.accent', { onclick: () => pickFiles(song.id) }, 'Import audio into this song'), h('br'),
      h('button.danger', { onclick: e => { e.target.closest('dialog').close(); deleteSong(song); } }, 'Delete song')];
  }, () => { if (findSong(song.id)) render(); });
}

// ---- Take ----

class Player {
  constructor(take, draw) {
    this.take = take; this.draw = draw; this.loop = null; this.speed = 1; this.climb = false; this.semitones = 0; this.levels = []; this.audio = new Audio(); this.audio.preload = 'auto';
    this.audio.preservesPitch = this.audio.webkitPreservesPitch = true;
    this.length = fullLength(take);
    this.load();
    for (const type of ['play', 'pause', 'seeked', 'ended']) this.audio.addEventListener(type, () => { this.tick(); draw(); });
    // A loop that runs to the very end of the tape stops there unless it is sent round again.
    this.audio.addEventListener('ended', () => { if (this.loop && !this.closed) { this.again(); this.audio.play().catch(() => {}); } });
  }
  // Mixes the take again, after a layer changes, and carries on from the same place.
  async load() {
    const turn = this.turn = (this.turn || 0) + 1, blob = await wavOf(this.take);
    if (turn !== this.turn || this.closed) return;
    const at = this.time, playing = this.blob && !this.audio.paused;
    URL.revokeObjectURL(this.url);
    this.blob = blob;
    this.length = fullLength(this.take);
    this.measure(blob);
    // To change the pitch, the sound is labelled as faster or slower than it is, and then played
    // slower or faster to match, with the browser holding on to the new pitch.
    this.bend = 2 ** (this.semitones / 12);
    const heard = this.semitones ? new Blob([wavHeader(blob.size - 44, Math.round(this.take.sampleRate * this.bend)), blob.slice(44)], { type: 'audio/wav' }) : blob;
    this.audio.src = this.url = URL.createObjectURL(heard);
    this.setSpeed(this.speed);
    if (at) this.seek(at);
    if (playing) this.audio.play().catch(() => {});
    this.draw();
  }
  // How loud it is, 25 times a second, for the meter.
  async measure(blob) {
    const samples = new Int16Array(await blob.slice(44).arrayBuffer()), step = Math.round(this.take.sampleRate / 25), levels = new Float32Array(Math.ceil(samples.length / step));
    for (let n = 0; n < levels.length; n++) { let sum = 0; const end = Math.min(samples.length, (n + 1) * step); for (let i = n * step; i < end; i += 4) sum += samples[i] * samples[i]; levels[n] = Math.sqrt(sum / (step / 4)) / 32768; }
    if (blob === this.blob) this.levels = levels;
  }
  get level() { return this.audio.paused ? 0 : this.levels[Math.floor(this.time * 25)] || 0; }
  setSpeed(speed) { this.speed = speed; this.audio.defaultPlaybackRate = this.audio.playbackRate = speed / (this.bend || 1); }
  setPitch(semitones) { this.semitones = semitones; return this.load(); }
  get time() { return (this.audio.currentTime || 0) * (this.bend || 1); }
  tick() {
    cancelAnimationFrame(this.frame);
    if (this.loop && !this.audio.paused && !this.audio.seeking) { if (this.time >= this.loop[1]) this.again(); else if (this.time < this.loop[0] - 0.1) this.seek(this.loop[0]); }
    this.draw();
    // After stopping, keep drawing until the needle has fallen.
    if (!this.audio.paused || this.settling?.()) this.frame = requestAnimationFrame(() => this.tick());
  }
  // Back to the top of the loop, a little faster if that was asked for.
  again() { if (this.climb && this.speed < 1) this.setSpeed(Math.min(1, Math.round(this.speed * 20 + 1) / 20)); this.seek(this.loop[0]); }
  async toggle() {
    if (!this.audio.paused) return this.audio.pause();
    // A loop that ends with the take needs restarting from its top.
    if (this.loop && this.audio.ended) this.seek(this.loop[0]);
    try { await this.audio.play(); } catch (error) { console.error(error); toast('This take couldn’t be played. Tap play again.'); }
  }
  seek(t) { this.audio.currentTime = Math.min(Math.max(0, t), this.length) / (this.bend || 1); }
  setLoop(range) { this.loop = range && range[1] - range[0] >= 0.2 ? range : null; if (this.loop && (this.time < this.loop[0] || this.time > this.loop[1])) this.seek(this.loop[0]); this.draw(); }
  close() { this.closed = true; cancelAnimationFrame(this.frame); this.audio.pause(); URL.revokeObjectURL(this.url); this.draw = () => {}; }
}
function fit(canvas) {
  const scale = devicePixelRatio || 1, w = canvas.clientWidth, hgt = canvas.clientHeight, c = canvas.getContext('2d');
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(hgt * scale)) { canvas.width = Math.round(w * scale); canvas.height = Math.round(hgt * scale); }
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, w, hgt);
  return [c, w, hgt, getComputedStyle(canvas)];
}
// The machine itself: its face, its keys and the sound wave below them, for the take that is threaded.
let loopStart = null, threaded = null, practising = null;
// Turning the reels by hand. While the Scrub button is lit, this holds the sound: { hear, blob }.
let scrubbing = null;
function stopScrub() { const was = scrubbing; scrubbing = null; was?.hear?.close(); }
async function startScrub() {
  const mine = scrubbing = {};
  try {
    const hear = await openScrub();
    if (scrubbing === mine) { mine.hear = hear; await threadScrub(); } else hear.close();
  } catch (error) { console.error(error); } // The reels still turn, only silently.
}
// Gives the scrubber the take as it sounds now. Layers may have changed since it last had it.
async function threadScrub() {
  const mine = scrubbing, blob = player?.blob;
  if (!mine?.hear || !blob || mine.blob === blob) return;
  mine.blob = blob;
  const sound = new Int16Array(await blob.slice(44).arrayBuffer());
  if (scrubbing === mine && mine.blob === blob) mine.hear.load(sound, player.take.sampleRate);
}
function tapeDeck(take, tuning) {
  if (threaded !== take) { threaded = take; loopStart = null; }
  let scrub = null;
  const total = take ? fullLength(take) : 0, off = !take;
  const canvas = h('canvas', { style: 'height:64px', role: 'slider', tabIndex: 0, 'aria-label': 'Playhead', 'aria-valuemin': 0, 'aria-valuemax': Math.round(total) });
  const now = h('span'), hint = h('p.soft'), spools = reels();
  const play = key('play', 'Play', { disabled: off, onclick: () => player.toggle() });
  const stop = key('stop', 'Stop', { disabled: off, onclick: () => player.audio.pause() });
  // Tap for five seconds back, or hold it down to wind the tape.
  let winding = null;
  const rewind = key('rewind', 'Rewind', { disabled: off, onclick: e => { if (!e.detail) player.seek(player.time - 5); } });
  const release = () => { if (!winding) return; clearTimeout(winding.wait); clearInterval(winding.timer); rewind.press(false); if (winding.resume) player.audio.play().catch(() => {}); winding = null; };
  rewind.addEventListener('contextmenu', e => e.preventDefault());
  rewind.addEventListener('pointerdown', e => {
    if (off) return;
    rewind.setPointerCapture(e.pointerId);
    const hold = winding = { resume: false };
    hold.wait = setTimeout(() => {
      hold.wound = true;
      hold.resume = !player.audio.paused;
      player.audio.pause();
      rewind.press(true);
      hold.timer = setInterval(() => { player.seek(player.time - 0.4); draw(); }, 40);
    }, 300);
  });
  rewind.addEventListener('pointerup', () => { if (winding && !winding.wound) player.seek(player.time - 5); release(); });
  rewind.addEventListener('pointercancel', release);
  const loopButton = key('loop', 'Loop', { disabled: off, onclick: () => {
    if (player.loop) player.setLoop(null);
    else if (loopStart === null) loopStart = player.time;
    else { player.setLoop([Math.min(loopStart, player.time), Math.max(loopStart, player.time)]); loopStart = null; }
    draw();
  } });
  const rec = key('record', 'Record', { class: 'rec', onclick: () => record(state.song) });
  function draw() {
    if (!rec.isConnected || active) return;
    if (!take || !player) { spools.show(0, 0); return; }
    const time = scrub ?? player.time, playing = !player.audio.paused;
    play.press(playing);
    play.setAttribute('aria-pressed', playing);
    loopButton.rename(player.loop ? 'Unloop' : loopStart === null ? 'Loop' : 'Set end');
    loopButton.press(!!player.loop || loopStart !== null);
    spools.show(time, time / total, player.level, playing, total);
    practising?.();
    player.settling = spools.settling;
    if (!canvas.isConnected) return;
    const [c, w, hgt, css] = fit(canvas), x = t => t / total * w, parts = spans(take);
    if (player.loop) { c.fillStyle = css.getPropertyValue('color'); c.globalAlpha = 0.12; c.fillRect(x(player.loop[0]), 0, x(player.loop[1]) - x(player.loop[0]), hgt); }
    const bars = resample(take.peaks, Math.max(1, Math.floor(x(take.duration) / 4))), top = Math.max(0.05, ...bars);
    bars.forEach((peak, i) => {
      const t = (i + 0.5) / bars.length * take.duration, part = parts.find(s => t >= s.start && t < s.end), size = Math.max(3, Math.sqrt(peak / top) * hgt * 0.92);
      c.globalAlpha = t <= time ? 1 : 0.42;
      c.fillStyle = part ? SECTIONS[part.kind][1] : css.color;
      c.fillRect(i * 4, (hgt - size) / 2, 2.5, size);
    });
    c.globalAlpha = 1;
    c.fillStyle = css.color;
    c.fillRect(Math.min(x(time), w - 2), 0, 2, hgt);
    now.textContent = precise(time);
    canvas.setAttribute('aria-valuenow', Math.round(time));
    hint.textContent = loopStart === null ? (scrubbing ? 'Spin a reel with your finger to move through the tape.' : '') : `Loop starts at ${precise(loopStart)}. Press “Set end” where it should finish.`;
  }
  const timeAt = e => { const box = canvas.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * total; };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); scrub = timeAt(e); if (scrubbing?.hear) { player.audio.pause(); scrubbing.hear.wake(); threadScrub(); scrubbing.hear.start(scrub); } draw(); });
  canvas.addEventListener('pointermove', e => { if (scrub !== null) { scrub = timeAt(e); scrubbing?.hear?.pull(scrub); draw(); } });
  canvas.addEventListener('pointerup', () => { if (scrub !== null) player.seek(scrub); scrub = null; draw(); });
  canvas.addEventListener('pointercancel', () => { scrub = null; draw(); });
  canvas.addEventListener('keydown', e => { const by = { ArrowRight: 5, ArrowLeft: -5 }[e.key]; if (by) player.seek(player.time + by); });
  // The plate between the reels is the Scrub button. Once it is lit, a finger can turn either reel.
  const scrubKey = h('button.scrub', { disabled: off, 'aria-pressed': String(!!scrubbing), 'aria-label': 'Scrub: turn the reels by hand', onclick: () => {
    if (scrubbing) stopScrub(); else startScrub();
    light();
    draw();
  } }, h('i'), 'Scrub');
  const light = () => { scrubKey.setAttribute('aria-pressed', !!scrubbing); spools.classList.toggle('loose', !!scrubbing); };
  light();
  let grip = null;
  spools.addEventListener('pointerdown', e => {
    if (!scrubbing || off || grip) return;
    const touch = spools.touched(e);
    if (!touch) return;
    spools.setPointerCapture(e.pointerId);
    grip = { ...touch, id: e.pointerId, resume: !player.audio.paused };
    scrub = player.time;
    player.audio.pause();
    scrubbing.hear?.wake();
    threadScrub();
    scrubbing.hear?.start(scrub);
    draw();
  });
  spools.addEventListener('pointermove', e => {
    if (!grip || e.pointerId !== grip.id) return;
    const { angle } = spools.touched(e, grip.reel);
    // The short way round, so passing the nine o'clock point isn't a whole turn. Tape plays as the reels turn anticlockwise.
    const turn = ((angle - grip.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    grip.angle = angle;
    scrub = Math.min(total, Math.max(0, scrub - turn * spools.reach(grip.reel, scrub / total)));
    scrubbing?.hear?.pull(scrub);
    draw();
  });
  const letGo = e => {
    if (!grip || e.pointerId !== grip.id) return;
    player.seek(scrub);
    if (grip.resume) player.audio.play().catch(() => {});
    grip = scrub = null;
    draw();
  };
  spools.addEventListener('pointerup', letGo);
  spools.addEventListener('pointercancel', letGo);
  drawDeck = draw;
  return { face: tuning ? strobing.face : h('div.spools', {}, spools, scrubKey), keys: h('div.deck', {}, rec, rewind, play, stop, loopButton),
    wave: take ? h('div.wave', {}, canvas, h('div.row.soft.nums', {}, now, h('span.grow.name', {}, take.title), precise(total), h('button.deep', { onclick: () => deepEdit(take) }, icon(SCISSORS), 'Deep edit')), hint)
      : h('p.wave.soft', { style: 'text-align:center;padding:14px 0' }, 'Press Record and hum it, strum it or sing it.') };
}

// Opens a take full screen, to zoom in, move markers, cut and crossfade.
async function deepEdit(take) {
  if (active) return;
  active = true;
  stopScrub();
  player?.audio.pause();
  writer?.abandon();
  writer = null;
  let made = null;
  try {
    const samples = new Int16Array(await (await wavOf(take)).slice(44).arrayBuffer());
    if (!samples.length) throw new Error('This take has no sound');
    document.querySelector('.toast')?.remove();
    app.inert = true;
    openStudio({ take, samples, sections: SECTIONS, ui: { h, fit, ask, icon },
      save: async (edit, how) => {
        try {
          if (how === 'marks') { await db.put('takes', { ...take, marks: edit.marks }); take.marks = edit.marks; } else made = await saveEdit(take, edit, how === 'replace');
          return true;
        } catch (error) { failed(error); return false; }
      },
      close: () => {
        active = false;
        app.inert = false;
        if (made) { open(made.songId, made.id); toast(`Saved as “${made.title}”.`); } else render();
      } });
  } catch (error) { console.error(error); active = false; app.inert = false; toast('This take couldn’t be opened for editing.'); }
}
// An edit is always stored as a new take, and the old one goes in the same step, so nothing can be lost halfway.
async function saveEdit(take, edit, replace) {
  const cut = async track => { const samples = await int16Of(track.id); return { id: crypto.randomUUID(), samples: renderEdit(samples, track.sampleRate, edit, track.offset || 0) }; };
  const base = await cut({ id: take.id, sampleRate: take.sampleRate }), layers = [], sounds = [base];
  for (const layer of layersOf(take)) {
    const sound = await cut(layer);
    sounds.push(sound);
    layers.push({ ...layer, id: sound.id, offset: 0, duration: sound.samples.length / layer.sampleRate });
  }
  let title = take.title;
  for (let n = 1; !replace && takesIn(take.songId).some(t => t.title === title); n++) title = `${take.title} edit${n > 1 ? ` ${n}` : ''}`;
  const peaks = [...loudest(base.samples, Math.floor(take.sampleRate / 20))], duration = base.samples.length / take.sampleRate;
  const made = { ...take, id: base.id, title, layers, duration, marks: edit.marks, peaks: resample(peaks, Math.min(400, peaks.length)), ...(replace ? {} : { created: Date.now(), favorite: false }) };
  await db.storeEdit(made, sounds, replace && [take.id, ...layersOf(take).map(l => l.id)]);
  state.takes = [...state.takes.filter(t => !replace || t !== take), made];
  return made;
}

function takesPanel(song, take) {
  const takes = takesIn(song?.id);
  if (!takes.length) return [h('div.empty', {}, h('b', {}, song ? 'No takes yet' : 'Catch the first one'), song ? 'Press Record. Your lyrics stay on screen while you sing.' : 'Your recordings line up here. Sort them into songs later.'), installNote()].filter(Boolean);
  return [h('div.card', {}, takes.map(t => {
    const here = t === take, facts = [when(t.created), state.listening.has(t.id) ? 'Listening…' : [t.key && keyName(t.key), t.bpm && `${t.bpm} BPM`, layersOf(t).length && `${layersOf(t).length + 1} layers`]].flat().filter(Boolean);
    return h(`div.take${here ? '.here' : ''}`, {},
      h('button.item', { 'aria-current': String(here), onclick: () => { if (!here) { state.take = t.id; render(); } } },
        h('span.row', {}, h('b.grow', {}, t.title + (t.favorite ? ' ★' : '')), h('span.soft.nums', {}, clock(fullLength(t)))),
        h('span.soft', {}, facts.join('  ·  ')),
        t.marks.length > 0 && h('span.strip', {}, spans(t).map(s => h('i', { style: `left:${s.start / t.duration * 100}%;width:${(s.end - s.start) / t.duration * 100}%;background:${SECTIONS[s.kind][1]}` })))),
      here && h('div.row.acts', {},
        h('button.accent', { 'aria-label': t.favorite ? 'Remove favourite' : 'Favourite', style: 'font-size:22px;width:44px', onclick: () => { t.favorite = !t.favorite; saveTake(t); render(); } }, t.favorite ? '★' : '☆'),
        shareButton(() => shareSheet(t)), h('button.accent', { onclick: () => takeSheet(t) }, 'Details'),
        h('button.danger', { 'aria-label': 'Delete recording', onclick: () => deleteTake(t) }, 'Delete')),
      here && !t.songId && h('button.primary.file', { onclick: () => fileSheet(t) }, 'Add to a song'));
  })), h('br'), installNote()].filter(Boolean);
}
// Moves an idea into a song, or starts one with it.
function fileSheet(take) {
  if (!state.songs.length) return startSong(take);
  let picked = null;
  sheet('Add to a song', () => h('div.card', {},
    [...state.songs].sort((a, b) => b.updated - a.updated).map(s => h('button.choice', { onclick: e => { picked = s.id; e.target.closest('dialog').close(); } }, h('b', {}, s.title))),
    h('button.choice', { onclick: e => { picked = 'new'; e.target.closest('dialog').close(); } }, h('b.accent', {}, '+ New song'))),
  () => { if (picked === 'new') startSong(take); else if (picked) putInSong(take, picked); }, 'Cancel');
}
async function startSong(take) {
  const title = await ask('Name your song', { field: '', actions: [['Create', true]] });
  if (title !== null) putInSong(take, (await addSong(title)).id);
}
async function putInSong(take, songId) {
  await moveTake(take, songId);
  open(songId, take.id);
  toast(`Added to “${findSong(songId).title}”.`);
}
async function deleteTake(take) {
  if (!await ask(`Delete “${take.title}”?`, { text: 'This can’t be undone.', actions: [['Delete recording', true, 'danger']] })) return;
  try { await removeTake(take); open(state.song); } catch (error) { failed(error); }
}
function takeSheet(take) {
  sheet('Recording details', draw => {
    const move = h('select', { onchange: async e => {
      let to = e.target.value || null;
      if (to === 'new') {
        const title = await ask('Start a song', { field: '', actions: [['Create', true]] });
        if (title === null) return draw();
        to = (await addSong(title)).id;
      }
      await moveTake(take, to);
      open(to, take.id);
      draw();
    } }, h('option', { value: '' }, 'Ideas'), state.songs.map(s => h('option', { value: s.id, selected: s.id === take.songId }, s.title)), h('option', { value: 'new' }, 'New song…'));
    return [h('input.title', { type: 'text', value: take.title, 'aria-label': 'Take title', onchange: e => { take.title = e.target.value.trim() || 'Untitled'; saveTake(take); } }),
      state.listening.has(take.id) ? h('div.row.line.soft', {}, 'Listening for key and tempo…') : [keyPicker(take.key, key => { take.key = key; saveTake(take); }),
        take.bpm ? tempoControls(take.bpm, bpm => { take.bpm = bpm; saveTake(take); draw(); }) : h('button.accent', { onclick: () => { take.bpm = 100; saveTake(take); draw(); } }, 'Set tempo')],
      h('label.row.line', {}, 'Song', move),
      h('textarea', { rows: 3, value: take.notes, placeholder: 'Notes: tuning, voicing, what to fix', 'aria-label': 'Notes', oninput: e => { take.notes = e.target.value; saveTake(take); } })];
  }, () => { if (findTake(take.id)) render(); });
}
const needTake = what => h('div.empty', {}, h('b', {}, 'Record something first'), `Press Record, ${what}.`);
const tracksPanel = (song, take) => take ? layerCard(take) : needTake('then stack harmonies and parts on it');

// For learning a part: choose it, slow it down, and it goes round until you have it.
function practicePanel(song, take) {
  if (!take) return needTake('then come back here to slow it down and play along');
  const whole = () => !player.loop || (player.loop[0] === 0 && player.loop[1] >= player.length - 0.01);
  const parts = h('div.chips'), start = h('button.primary.file'), speeds = h('div.pitches'), marking = h('div');
  // Two verses are Verse 1 and Verse 2. A name that comes once has no number.
  const named = () => { const all = spans(take), seen = {}; return all.map(s => ({ ...s, name: SECTIONS[s.kind][0] + (all.filter(o => o.kind === s.kind).length > 1 ? ` ${seen[s.kind] = (seen[s.kind] || 0) + 1}` : '') })); };
  const is = s => !!player.loop && Math.abs(player.loop[0] - s.start) < 0.01 && Math.abs(player.loop[1] - s.end) < 0.01;
  const choose = range => { loopStart = null; player.setLoop(range); player.seek(range?.[0] ?? 0); };
  function drawParts() {
    const all = named(), own = !whole() && !all.some(is);
    const chip = (name, on, range, color) => h('button', { 'aria-pressed': String(on), style: color && `--c:${color}`, onclick: () => choose(range) }, name);
    parts.replaceChildren(chip('Whole song', whole(), null), ...all.map(s => chip(s.name, !whole() && is(s), [s.start, s.end], SECTIONS[s.kind][1])), ...(own ? [chip('My loop', true, player.loop)] : []));
  }
  function drawMarking() {
    marking.replaceChildren(...named().map(s => h('div.row.line', {}, h('span.dot', { style: `background:${SECTIONS[s.kind][1]}` }), h('span.grow', {}, s.name), h('span.soft.nums', {}, clock(s.start)),
      h('button.soft', { 'aria-label': `Remove ${s.name}`, style: 'width:44px', onclick: () => { take.marks = take.marks.filter(m => m.id !== s.id); saveTake(take); if (is(s)) player.setLoop(null); drawMarking(); drawDeck(); } }, '✕'))),
    h('p.soft', { style: 'margin:10px 0' }, 'Play the song, and tap a name when that part begins.'), sectionChips(kind => {
      take.marks.push({ id: crypto.randomUUID(), kind, time: player.time }); saveTake(take); drawMarking(); drawDeck();
    }));
  }
  const slider = h('input', { type: 'range', min: 0.5, max: 1.5, step: 0.05, 'aria-label': 'Speed', oninput: e => { player.setSpeed(+e.target.value); sync(); } }), percent = h('span.nums.soft', { style: 'width:48px;flex:none;text-align:right' });
  const faster = toggle('Get faster each time round', player.climb, on => { player.climb = on; if (on && player.speed >= 1) player.setSpeed(0.7); sync(); });
  // Called as the tape runs, so it only touches the page when something is different.
  let shown = '';
  const sync = practising = () => {
    const now = JSON.stringify([player.loop, player.speed, player.audio.paused, take.marks]);
    if (now === shown) return;
    shown = now;
    drawParts();
    const part = named().find(s => !whole() && is(s))?.name ?? (whole() ? 'the whole song' : 'my loop');
    start.textContent = player.audio.paused ? `Practice ${part}` : 'Stop';
    speeds.replaceChildren(...[[0.5, 'Slow'], [0.75, 'Easy'], [0.9, 'Nearly'], [1, 'Full speed']].map(([v, name]) => h('button', { 'aria-pressed': String(Math.abs(player.speed - v) < 0.01), onclick: () => { player.setSpeed(v); sync(); } }, h('b', {}, `${v * 100}%`), h('span', {}, name))));
    slider.value = player.speed;
    percent.textContent = `${Math.round(player.speed * 100)}%`;
  };
  start.addEventListener('click', () => {
    if (!player.audio.paused) return player.audio.pause();
    // The whole song goes round too, or there would be no next time to get faster.
    if (!player.loop) player.setLoop([0, player.length]);
    player.seek(player.loop[0]);
    player.toggle();
  });
  const pitch = h('div');
  const drawPitch = n => pitch.replaceChildren(stepper('Change key', n, -12, 12, 1, v => { player.setPitch(v); drawPitch(v); }, v => v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}${take.key ? `, ${keyName(shiftKey(take.key, v))}` : ''}` : 'As recorded'));
  drawPitch(player.semitones);
  drawMarking();
  sync();
  return [h('div.intro', {}, h('b.serif', {}, 'Learn it by playing along'), h('p.soft', {}, 'Pick a part and slow it down. It repeats till you’ve got it.')),
    h('h2', {}, 'Which part?'), parts, h('details.marking', { open: !take.marks.length }, h('summary', {}, take.marks.length ? 'Add or remove parts' : 'Mark the verse and chorus'), h('div.card.pad', {}, marking)),
    h('h2', {}, 'How fast?'), speeds, h('div.card.speed', {}, h('div.row', {}, slider, percent), faster, pitch), start];
}
function layerCard(take) {
  const layers = layersOf(take);
  const changed = () => { saveTake(take); player.load(); };
  // One strip of the desk: a name on masking tape, a mute key and a fader.
  const strip = (track, name, extra) => {
    const mute = h('button.mute', { 'aria-pressed': String(!!track.muted), onclick: () => { track.muted = !track.muted; mute.setAttribute('aria-pressed', track.muted); changed(); } }, 'Mute');
    return h('div.track', {}, h('div.row', {}, name, mute),
      h('label.row', {}, h('span.soft', {}, 'Volume'), h('input.fader', { type: 'range', min: 0, max: 1.5, step: 0.05, value: track.volume ?? 1, onchange: e => { track.volume = +e.target.value; changed(); } })), extra);
  };
  return h('div.desk', {},
    layers.length > 0 && strip(take, h('span.tapename.grow', {}, 'Original')),
    layers.map(layer => {
      const box = h('div.row'), draw = () => box.replaceChildren(h('div.grow', {}, stepper('Timing', Math.round(layer.offset * 1000), -500, 500, 10, v => { layer.offset = v / 1000; draw(); changed(); }, v => `${v} ms`)));
      draw();
      return strip(layer, h('input.tapename.grow', { type: 'text', value: layer.name, 'aria-label': 'Layer name', onchange: e => { layer.name = e.target.value.trim() || 'Layer'; saveTake(take); } }), [box,
        h('button.danger', { 'aria-label': `Delete ${layer.name}`, onclick: async () => {
          if (!await ask(`Delete “${layer.name}”?`, { text: 'The rest of the take is kept.', actions: [['Delete layer', true, 'danger']] })) return;
          take.layers = layersOf(take).filter(l => l !== layer);
          try { await db.put('takes', take); await db.deleteAudio(layer.id); } catch (error) { failed(error); }
          player.load();
          render();
        } }, 'Delete layer')]);
    }),
    h('div.track', {}, h('button.primary', { onclick: () => record(take.songId, take) }, '+ Record a layer on top'),
      h('p.soft', { style: 'margin-top:8px' }, layers.length ? 'If a layer sounds early or late, adjust its timing. Headphones with a wire keep time best.' : 'Sing a harmony or play another part while you hear this one. Put headphones in first.')));
}
const sectionChips = pick => h('div.chips', {}, Object.entries(SECTIONS).map(([kind, [label, color]]) => h('button', { style: `--c:${color}`, 'data-kind': kind, onclick: () => pick(kind) }, label)));

// ---- Recording ----

// Records a new take, or a layer on top of the take given.
async function record(songId, over) {
  if (active) return;
  stopTuner();
  stopScrub();
  if (state.tab === 'tuner') { state.tab = 'takes'; render(); }
  active = true;
  scrollTo(0, 0);
  player?.audio.pause();
  writer?.abandon();
  writer = null;
  const song = findSong(songId);
  const click = prefs.click && !over ? { bpm: song?.bpm || prefs.bpm, beats: song?.beats || prefs.beats, bars: prefs.bars, keepGoing: prefs.keepGoing } : null;
  const take = newTake(songId, click ? { bpm: click.bpm, beats: click.beats } : {});
  const layer = over && { id: take.id, name: `Layer ${layersOf(over).length + 1}`, offset: 0, volume: 1, duration: 0, sampleRate: 48000, recording: true };
  const recording = new Recording(take.id, click, reason => finish(reason), over && player?.blob, { volume: prefs.backing, natural: prefs.natural });
  let lock = null, frame = 0, ending = false;

  const time = h('div.time.nums', {}, '0:00.0'), wave = h('canvas.grow', { style: 'height:56px;width:0' }), warn = h('p.soft.warn', { style: 'text-align:center' });
  const beats = click && h('div.beats', { 'aria-hidden': 'true' }, Array.from({ length: click.beats }, () => h('i')));
  const chips = sectionChips(kind => {
    let at = recording.seconds;
    // "Keeper" is an exact moment. The rest begin on a bar line.
    if (click && kind !== 'keeper') { const bar = 60 / click.bpm * click.beats; at = Math.round(at / bar) * bar; }
    if (take.marks.length && Math.abs(take.marks.at(-1).time - at) < 0.5) take.marks.pop();
    take.marks.push({ id: crypto.randomUUID(), kind, time: at });
    chips.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.kind === kind));
    if (!over) saveTake(take);
  });
  const spools = reels(), lamp = key('record', 'Record', { class: 'rec down', disabled: true, 'aria-hidden': 'true' });
  const stop = key('stop', 'Stop', { 'aria-label': 'Stop and save', disabled: true, onclick: () => finish() });
  const idle = (icon, label) => key(icon, label, { disabled: true, 'aria-hidden': 'true' });
  const backing = over && h('div.card.pad', {}, h('p.phones', {}, h('b', {}, 'Headphones in?'), ' Without them, the first take leaks into this one.'),
    h('label.row', {}, 'Backing volume', h('input', { type: 'range', min: 0, max: 3, step: 0.1, value: prefs.backing, oninput: e => { prefs.backing = +e.target.value; recording.setBacking(prefs.backing); savePrefs(); } })));
  // Laid over the main screen with the machine in exactly the same place, so nothing seems to move.
  const screen = h('div.recorder', { role: 'dialog', 'aria-label': 'Recording' },
    h('div.top', {}, h('button.accent', { onclick: discard }, 'Discard'), h('span.songname.serif', {}, h('span', {}, over ? `Layer on ${over.title}` : song?.title || 'New idea')), h('span', { style: 'width:64px' })),
    h('div.machine.face', {}, spools), h('div.machine.base', {}, h('div.deck', {}, lamp, idle('rewind', 'Rewind'), idle('play', 'Play'), stop, idle('loop', 'Loop'))),
    h('div.row.live', {}, time, wave), beats, warn, over ? backing : [h('p.soft.cue', {}, 'Tap each part as you reach it'), chips], song?.lyrics.trim() ? lyricSheet(song.lyrics) : h('div.gap'));
  document.body.append(screen);

  function draw() {
    const counting = (click || over) && recording.now < recording.downbeat;
    time.textContent = counting ? (over ? 'Get ready' : 'Count-in') : precise(recording.seconds);
    if (beats && recording.downbeat) {
      const beat = Math.floor((recording.now - recording.downbeat) * click.bpm / 60), on = ((beat % click.beats) + click.beats) % click.beats;
      [...beats.children].forEach((dot, i) => { dot.style.background = i === on ? (i ? 'var(--accent)' : 'var(--record)') : ''; });
    }
    // The tape has no set length, so the full reel empties ever more slowly.
    spools.show(recording.seconds, 1 - Math.exp(-recording.seconds / 240), recording.level * 0.6, !counting);
    const [c, w, hgt, css] = fit(wave), shown = recording.peaks.slice(-Math.floor(w / 4)), first = recording.peaks.length - shown.length;
    shown.forEach((peak, i) => {
      const mark = take.marks.findLast(m => m.time * 20 <= first + i), size = Math.max(2, Math.sqrt(peak) * hgt);
      c.fillStyle = mark ? SECTIONS[mark.kind][1] : css.color;
      c.fillRect(w - (shown.length - i) * 4, (hgt - size) / 2, 2.5, size);
    });
    warn.textContent = recording.level > 0.98 ? 'Too loud. Move the phone back a little.' : '';
    frame = requestAnimationFrame(draw);
  }
  function close() {
    active = false;
    cancelAnimationFrame(frame);
    lock?.release().catch(() => {});
    document.removeEventListener('visibilitychange', returned);
    screen.remove();
  }
  // iPhones stop web recordings when the screen locks. Save what there is.
  function returned() {
    if (document.visibilityState === 'hidden') recording.write();
    else if (recording.mic?.context.state !== 'running') finish('Recording stopped when you left Riffbook. Everything up to then is saved.');
  }
  async function discard() {
    if (ending) return;
    if (recording.seconds > 3 && !await ask('Throw this take away?', { actions: [['Discard take', true, 'danger']] })) return;
    if (ending) return;
    ending = true;
    await recording.stop();
    await dropAudio();
    close();
  }
  // Forgets a recording that isn't wanted, leaving the take beneath a layer alone.
  async function dropAudio() {
    try {
      if (!over) return await db.deleteTake(take.id);
      over.layers = layersOf(over).filter(l => l !== layer);
      await db.put('takes', over);
      await db.deleteAudio(layer.id);
    } catch (error) { failed(error); }
  }
  async function finish(reason) {
    if (ending) return;
    ending = true;
    stop.disabled = true;
    document.querySelectorAll('dialog').forEach(d => d.close());
    await recording.stop();
    close();
    if (recording.seconds < 0.1) { await dropAudio(); toast(reason || 'Nothing was recorded.'); return; }
    if (over) {
      layer.duration = recording.seconds;
      delete layer.recording;
      await saveTake(over);
      player?.load();
      showTab('tracks');
      if (reason) toast(reason);
      return;
    }
    Object.assign(take, { duration: recording.seconds, peaks: resample(recording.peaks, Math.min(400, recording.peaks.length)), recording: false });
    take.marks = take.marks.filter(m => m.time < take.duration);
    await saveTake(take);
    state.takes.push(take);
    if (song && !song.bpm && click) { song.bpm = click.bpm; saveSong(song); }
    listen(take);
    open(songId, take.id, { tab: state.tab === 'lyrics' ? 'lyrics' : 'takes' });
    toast(reason || `Got it! Saved as “${take.title}”.`);
    navigator.storage?.persist?.();
  }

  try {
    await recording.start();
    if (ending) { recording.mic?.close(); return; }
    take.sampleRate = recording.sampleRate;
    // Saved now and marked unfinished, so it can be recovered if the app dies.
    if (over) {
      layer.sampleRate = recording.sampleRate;
      over.layers = [...layersOf(over), layer];
      await db.put('takes', over);
    } else await db.put('takes', { ...take, recording: true });
    take.recording = true;
    stop.disabled = false;
    document.addEventListener('visibilitychange', returned);
    draw();
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
  } catch (error) {
    console.error(error);
    ending = true;
    recording.stop();
    close();
    ask('Recording couldn’t start', { text: micProblem(error), actions: [['OK', true]] });
  }
}

// ---- Tuner ----

// The strobe takes the place of the reels while its tab is open.
let strobing = null;
function stopTuner() { strobing?.stop(); strobing = null; }
async function startTuner() {
  stopTuner();
  let mic = null, node = null, closed = false, frame = 0, spoken = '';
  const strobe = new Strobe(prefs.a4), face = strobeFace(prefs.finish), advice = h('p.advice', { role: 'status' }, 'Play one string');
  strobing = { face, advice, strobe, stop() { closed = true; cancelAnimationFrame(frame); node?.disconnect(); mic?.close(); } };
  const draw = () => {
    const reading = strobe.now();
    face.show(reading);
    const off = reading.note && Math.abs(reading.cents);
    const text = !reading.note ? 'Play one string' : off < 2 ? 'In tune' : `${off.toFixed(off < 10 ? 1 : 0)} cents ${reading.cents < 0 ? 'flat, tune up' : 'sharp, tune down'}`;
    if (text !== spoken) { spoken = advice.textContent = text; advice.classList.toggle('intune', text === 'In tune'); }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  try {
    mic = await openMic();
    await mic.context.audioWorklet.addModule('capture-worklet.js');
  } catch (error) {
    mic?.close();
    if (!closed) { cancelAnimationFrame(frame); face.show(strobe.now()); advice.textContent = micProblem(error); }
    return;
  }
  if (closed) return mic.close();
  strobe.sampleRate = mic.context.sampleRate;
  node = new AudioWorkletNode(mic.context, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
  node.port.onmessage = ({ data }) => data.samples && strobe.hear(data.samples, data.frame);
  const silence = mic.context.createGain();
  silence.gain.value = 0;
  mic.source.connect(node).connect(silence).connect(mic.context.destination);
}
function tunerPanel() {
  const pitch = h('div'), setA4 = v => { prefs.a4 = strobing.strobe.a4 = v; savePrefs(); draw(); };
  const draw = () => pitch.replaceChildren(
    h('div.pitches', {}, [[432, ''], [440, 'Standard'], [444, 'C = 528'], [528, '']].map(([v, about]) => h('button', { 'aria-pressed': String(prefs.a4 === v), onclick: () => setA4(v) }, h('b', {}, String(v)), about && h('span', {}, about)))),
    stepper('A is tuned to', prefs.a4, ...A4_RANGE, 1, setA4, v => `${v} Hz`));
  draw();
  return [strobing.advice, pitch];
}

// ---- Start ----

try {
  // The machine is lettered on a canvas, which can't wait for a font by itself.
  await Promise.race([Promise.all(['700 11px Jost', '20px Yellowtail'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
  [state.songs, state.takes] = await Promise.all([db.all('songs'), db.all('takes')]);
  state.song = findSong(prefs.last) ? prefs.last : null;
  state.take = takesIn(state.song)[0]?.id ?? null;
  history.replaceState({ song: state.song }, '');
  render();
  for (const take of state.takes) for (const layer of layersOf(take).filter(l => l.recording)) {
    layer.duration = (await int16Of(layer.id)).length / layer.sampleRate;
    delete layer.recording;
    await saveTake(take);
  }
  for (const take of state.takes.filter(t => t.recording)) {
    await measure(take);
    take.recording = false;
    if (take.duration < 0.5) { await removeTake(take); continue; }
    await saveTake(take);
    state.song = take.songId || null;
    state.take = take.id;
    listen(take);
    toast(`${take.title} was cut off last time. It’s been recovered.`);
  }
  render();
} catch (error) {
  console.error(error);
  app.replaceChildren(h('div.empty', {}, h('b', {}, 'Riffbook can’t open its storage'), 'If you’re in Private Browsing, switch it off and try again.'));
}
navigator.serviceWorker?.register('sw.js').catch(console.error);
