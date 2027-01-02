import * as db from './db.js';
import { logo } from './logo.js';
import { Recording, isWanted, micName, micProblem, micsSeen, openMic, openPlayer, useMic } from './audio.js';
import { FINISHES, goldRecord, drumArt, key, machine, metronomeArt, shareArt, wave } from './tape.js';
import { Instrument, KEY_SIZES, SOUNDS, keybed, strike, PULLED, drawbars } from './keys.js';
import { ENDING, isSession, news, pack, unpack } from './trade.js';
import { A4_RANGE, IN_TUNE, SIGNS, TUNINGS, Tuner, tunerFace } from './tuner.js';
import { chartPDF, chartText, facts } from './chart.js';
import { canListen, listenForLyrics } from './lyrics.js';
import { rhymer, wordAt } from './rhymes.js';
import { isBackup, makeBackup, openBackup } from './backup.js';
import { chordName, KINDS, plainKind, sameNotes, voicing } from './harmony.js';
import { changeChord, linesOf, matchHeard, moveTimes, placeChords, rowAt, sungRows, takeApart, timesFor, wordsFor } from './follow.js';
import { loudest, renderEdit } from './edit.js';
import { CUTS, FLAT, START, applyEffects, cutsFor, graphic, working } from './effects.js';
import { Live } from './live.js';
import { cutRounds, easeEnds, punchIn, tidyLoop } from './rounds.js';
import { fader, graphicEQ, meter, rack } from './rack.js';
import { equalized, finish, finishing, levelFor, polished } from './master.js';
import { finishUnits } from './finish.js';
import { lineUp } from './lineup.js';
import { RATE as HEARD_RATE } from './transcribe.js';
import { RATE as CHORD_RATE } from './ears.js';
import { Drummer, EDITION, GROOVES, barsIn, drumTrack, loadKit, loudAt } from './drums.js';
import { LOOKS, canMakeVideo, openVideo, sungLines } from './video.js';
import { openStudio } from './studio.js';
import { fadeOut, ALL_KEYS, commonChords, keyName, louder, mix, nextTitle, noteName, parseChord, parseLyrics, prefersFlats, resample, shiftKey, spans, stereoMix, toInt16, toMono, transposeSong, unweave, wavHeader, zip } from './music.js';

const SECTIONS = {
  intro: ['Intro', '#8a8172'], verse: ['Verse', '#3d8096'], pre: ['Pre', '#6b9a69'], chorus: ['Chorus', '#dd8a1c'],
  bridge: ['Bridge', '#8d5b8a'], solo: ['Solo', '#c4503a'], outro: ['Outro', '#9b7b5a'], keeper: ['Keeper', '#64902f'],
};
const app = document.getElementById('app');
const state = { songs: [], takes: [], listening: new Set(), song: null, take: null, tab: 'record', editing: false, search: '' };
const prefs = { click: false, drummer: false, tube: 0, tremolo: 35, tune: 0, keysHeard: 100, bpm: 100, beats: 4, bars: 1, keepGoing: true, a4: 440, finish: 'cream', backing: 1.6, natural: true, plus: false, keyWidth: 'medium', ...JSON.parse(localStorage.getItem('prefs') || '{}') };
// Pro is a gift to everyone while Songreel is being finished. It is switched on once, so turning it off in Settings still holds.
if (!prefs.gift) { prefs.gift = prefs.plus = true; localStorage.setItem('prefs', JSON.stringify(prefs)); }
// The tuner once had buttons for other pitches. Anyone left on one starts again from 440.
if (!prefs.standardPitch) { prefs.a4 = 440; prefs.standardPitch = true; }
if (!KEY_SIZES[prefs.keyWidth]) prefs.keyWidth = 'medium';
useMic(prefs.mic);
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
  setTimeout(() => el.remove(), 6000);
  return el;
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
function sheet(title, build, onClose, leave) {
  const body = h('div'), dialog = h('dialog', {}, h('h2', {}, title), body, h('div.actions', {}, h(`button.${leave ? 'accent' : 'primary'}`, { onclick: () => dialog.close() }, leave || 'Done')));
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
// On screen a song is called a session: one place for its takes, lyrics and key.
const UNTITLED = /^(Untitled Song( \d+)?|Session \d+)$/;
function blankSong(title) {
  if (!title) title = `Session ${Math.max(0, ...state.songs.map(s => +/^Session (\d+)$/.exec(s.title)?.[1] || 0)) + 1}`;
  return { id: crypto.randomUUID(), title, created: Date.now(), lyrics: '', key: null, bpm: null, beats: 4, capo: 0 };
}
async function addSong(title) {
  const song = blankSong(title);
  state.songs.push(song);
  await saveSong(song);
  return song;
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// A session that was opened and never used is tidied away.
let importing = 0;
function tidySessions() {
  if (importing) return;
  const unused = state.songs.filter(s => UNTITLED.test(s.title) && !s.lyrics.trim() && !s.key && !s.bpm && !s.capo && !takesIn(s.id).length);
  state.songs = state.songs.filter(s => !unused.includes(s));
  for (const s of unused) db.deleteSong(s.id).catch(console.error);
}
// Takes once could be loose, outside any song. They are gathered into a session of their own.
async function gatherLooseTakes() {
  const loose = takesIn(null), id = 'earlier-ideas';
  if (!loose.length) return;
  if (!findSong(id)) {
    const song = { ...blankSong('Earlier ideas'), id, updated: Math.max(...loose.map(t => t.created)) };
    await db.put('songs', song);
    state.songs.push(song);
  }
  for (const take of loose) { take.songId = id; await saveTake(take); }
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
  await db.deleteTake(take.id, soundsOf(take));
  steps = steps.filter(s => s.take !== take.id && s.added !== take); undone = [];
  state.takes = state.takes.filter(t => t !== take);
}

const layersOf = take => take.layers || [];
// A channel is the take itself, or one of its layers. Each can have been played several times over: the one in use is
// kept on the channel, and the rest wait in channel.others. take.sound is where the take's own sound is, once it has changed.
const soundId = channel => channel.sound || channel.id;
const soundsOf = take => [take, ...layersOf(take)].flatMap(c => [soundId(c), ...(c.others || []).map(o => o.id)]);
const takeName = t => t.called || `Take ${t.number || 1}`;
const channelTakes = channel => [{ ...soundOf(channel), chosen: true }, ...(channel.others || [])].sort((a, b) => a.number - b.number);
const soundOf = c => ({ id: soundId(c), number: c.number || 1, offset: c.offset || 0, duration: c.duration, sampleRate: c.sampleRate, made: c.made || c.created, late: c.late, raised: c.raised, called: c.called || '', by: c.by || '', ...(c.peaks && { peaks: c.peaks }) });
function chooseTake(take, channel, id) {
  const next = channel.others?.find(o => o.id === id);
  if (!next) return;
  channel.others = [...channel.others.filter(o => o !== next), soundOf(channel)];
  const { id: sound, ...rest } = next;
  Object.assign(channel, { called: '', by: '' }, rest, channel === take ? { sound } : { id: sound });
}
const fullLength = take => Math.max((take.offset || 0) + take.duration, ...layersOf(take).map(l => l.offset + l.duration));
async function int16Of(audioId) {
  const parts = await db.getAudio(audioId), out = new Int16Array(parts.reduce((n, p) => n + p.byteLength / 2, 0));
  let at = 0;
  for (const part of parts) { out.set(new Int16Array(part), at); at += part.byteLength / 2; }
  return out;
}

async function samplesOf(take, limit = Infinity) {
  const parts = (await db.getAudio(soundId(take))).map(b => new Int16Array(b));
  const total = Math.min(limit, parts.reduce((n, p) => n + p.length, 0)), out = new Float32Array(total);
  let at = 0;
  for (const part of parts) for (let i = 0; i < part.length && at < total; i++) out[at++] = part[i] / 32768;
  return out;
}
// Runs a track through its effects, or the whole mix through its finishing (last), out of the way of the screen.
let effectsWorker = null, jobs = 0;
const waiting = new Map();
function inWorker(job) {
  if (!effectsWorker) {
    effectsWorker = new Worker('effects-worker.js', { type: 'module' });
    effectsWorker.onmessage = ({ data }) => { const job = waiting.get(data.job); waiting.delete(data.job); if (data.sound || data.gain) job?.resolve(data); else job?.reject(new Error(data.error)); };
    effectsWorker.onerror = () => { for (const job of waiting.values()) job.reject(new Error('The effects could not start')); waiting.clear(); effectsWorker = null; };
  }
  return new Promise((resolve, reject) => { waiting.set(++jobs, { resolve, reject }); effectsWorker.postMessage({ ...job, job: jobs }); });
}
const withEffects = (samples, rate, fx) => inWorker({ samples, rate, fx }).catch(error => { console.error(error); const cuts = cutsFor(samples, rate, fx); return { sound: applyEffects(samples, rate, fx, cuts), cuts }; }).then(({ sound, cuts }) => Object.assign(sound, { cuts }));
const withFinish = (samples, rate, last, sides) => inWorker({ samples, rate, last, sides }).catch(error => { console.error(error); return finish(samples, rate, last, sides); });
// Microphones are quiet with the phone's own processing off, so a recording is brought up once it is made. It is plain volume:
// quiet parts stay quieter than loud ones. channel: a channel of take. Gives back how far it went, in dB.
async function raise(take, channel) {
  const id = soundId(channel), rate = channel.sampleRate, aim = channel === take ? -16 : -19, samples = await int16Of(id);
  const gain = await inWorker({ samples, rate, aim }).then(made => made.gain, error => { console.error(error); return levelFor(samples, rate, aim); });
  if (gain < 1.12) return 0;
  const parts = [];
  for (let at = 0; at < samples.length; at += rate) parts.push(Int16Array.from(samples.subarray(at, at + rate), v => Math.round(louder(v / 32768, gain) * 32767)));
  const before = { raised: channel.raised, peaks: channel.peaks }, up = Math.round(20 * Math.log10(gain));
  channel.raised = (channel.raised || 0) + up;
  if (channel.peaks) channel.peaks = channel.peaks.map(v => louder(v, gain));
  try { await db.putLevel(take, id, parts); } catch (error) { Object.assign(channel, before); throw error; }
  return up;
}
// The take as it should sound: each channel through its effects, then mixed together.
// kept: a Map that holds on to finished channels, so that only the one that changed is worked out again.
// solo: a Set of the only channels to hear, which are heard as they are, without the finishing. without: a list of channels to leave out.
// flat: in mono, whatever the pans say. The blob's `sides` is 2 if it is in stereo, which it is once anything is panned.
// open: without the fade-out at the end, for playing along to. It is also left off where channels are left out, or in mono.
// onReport: told what the mastering found and did. levels: a Map to fill with how loud each channel is.
const keptName = c => `${soundId(c)} ${c.duration} ${c.raised || ''} ${working(c.fx) ? JSON.stringify(c.fx) : ''}`;
async function wavOf(take, { kept = new Map(), solo, without, levels, flat, open, onReport } = {}) {
  const layers = layersOf(take), volume = take.volume ?? 1, master = take.master ?? 1, finished = !without && !solo?.size && finishing(take.finish), fade = !without && !flat && !open && take.fade;
  const wide = !flat && [take, ...layers].some(c => c.pan), sides = wide ? 2 : 1;
  if (layers.length || finished || wide || working(take.fx) || volume !== 1 || master !== 1 || take.muted || take.offset || levels || without || fade) {
    const channels = [take, ...layers], used = new Set(), heard = [], recipe = [];
    for (const c of channels) {
      const id = soundId(c), loud = (c.volume ?? 1) * master;
      if (without?.includes(c) || !loud || (solo?.size ? !solo.has(c) : c.muted)) continue;
      const on = working(c.fx), name = keptName(c);
      let samples = kept.get(name);
      if (!samples) {
        samples = await int16Of(id);
        if (on) samples = await withEffects(samples, c.sampleRate, c.fx);
        // Long recordings with no effects are quicker to read again than they are worth holding on to.
        if (on || c.duration < 180) kept.set(name, samples);
      }
      used.add(name);
      recipe.push([name, c.offset || 0, loud, wide && c.pan || 0]);
      heard.push({ sampleRate: c.sampleRate, offset: c.offset || 0, volume: loud, pan: c.pan, samples });
      levels?.set(c, { from: c.offset || 0, loud: c.volume ?? 1, list: loudness(samples, c.sampleRate) });
    }
    const whole = finished && JSON.stringify(['finished', sides, recipe, fullLength(take), take.finish]);
    used.add(whole);
    for (const name of kept.keys()) if (!used.has(name)) kept.delete(name);
    const wav = sound => Object.assign(new Blob([wavHeader(sound.byteLength, take.sampleRate, sides), ...fade ? fadeOut(sound, sides, take.sampleRate, fade) : [sound]], { type: 'audio/wav' }), { sides });
    if (kept.has(whole)) { onReport?.(kept.get(whole).report); return wav(kept.get(whole).sound); }
    // Silence of the full length, so that muting a channel never makes the song shorter.
    heard.push({ sampleRate: take.sampleRate, offset: 0, volume: 1, samples: new Int16Array(Math.ceil(fullLength(take) * take.sampleRate)) });
    const mixed = (wide ? stereoMix : mix)(heard, take.sampleRate, fullLength(take));
    if (!finished) { onReport?.(null); return wav(mixed); }
    const made = await withFinish(mixed, take.sampleRate, take.finish, sides);
    kept.set(whole, made);
    onReport?.(made.report);
    return wav(made.sound);
  }
  const parts = await db.getAudio(soundId(take));
  return new Blob([wavHeader(parts.reduce((n, p) => n + p.byteLength, 0), take.sampleRate), ...parts], { type: 'audio/wav' });
}
// How loud a sound is, 25 times a second, for the meters.
function loudness(samples, rate) {
  const step = Math.round(rate / 25), levels = new Float32Array(Math.ceil(samples.length / step));
  for (let n = 0; n < levels.length; n++) { let sum = 0; const end = Math.min(samples.length, (n + 1) * step); for (let i = n * step; i < end; i += 4) sum += samples[i] * samples[i]; levels[n] = Math.sqrt(sum / (step / 4)) / 32768; }
  return levels;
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
  // Don't redraw underneath someone who is typing or sliding a row.
  if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && !document.querySelector('.swipe.open, .dragging')) render();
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

// Without a session to go into, the files start a new one, named after the first.
async function importFiles(files, songId) {
  let last = null;
  importing++;
  for (const file of files) {
    toast(`Importing ${file.name}…`);
    try {
      if (await isBackup(file)) { importing--; await restore(file); return; }
      if (isSession(new Uint8Array(await file.slice(0, 64).arrayBuffer()))) { importing--; await openSession(file); return; }
      const context = new (window.AudioContext || window.webkitAudioContext)(), audio = await context.decodeAudioData(await file.arrayBuffer());
      context.close();
      songId ??= (await addSong(file.name.replace(/\.[^.]+$/, ''))).id;
      const take = newTake(songId, { title: file.name.replace(/\.[^.]+$/, ''), sampleRate: audio.sampleRate, imported: true });
      const left = audio.getChannelData(0), right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;
      for (let at = 0, n = 0; at < left.length; at += audio.sampleRate, n++) {
        const piece = left.slice(at, at + audio.sampleRate);
        for (let i = 0; i < piece.length; i++) piece[i] = (piece[i] + right[at + i]) / 2;
        await db.putAudio(take.id, n, toInt16(piece).buffer);
      }
      await measure(take);
      await db.put('takes', take);
      state.takes.push(take);
      last = take;
      listen(take);
      toast(`Imported ${file.name}`);
    } catch (error) {
      console.error(error);
      toast(`${file.name} couldn’t be imported.`);
    }
  }
  importing--;
  // Nothing on screen may change underneath a recording.
  if (active) return;
  if (last) open(songId, last.id, { tab: 'record' }); else render();
}

// Everything, exactly as it is, in one file.
async function backUp(step) {
  const takes = state.takes.filter(t => !t.recording), ids = [...new Set(takes.flatMap(soundsOf))];
  const blob = await makeBackup({ made: Date.now(), songs: state.songs, takes }, ids, int16Of, done => step(Math.round(done / ids.length * 100)));
  return new File([blob], `Songreel backup ${new Date().toLocaleDateString('en-CA')}.songreelbackup`, { type: 'application/octet-stream' });
}
const pickBackup = () => { const input = h('input', { type: 'file', onchange: () => input.files[0] && restore(input.files[0]) }); input.click(); };
// Puts back whatever isn't here. A session or take that is here already stays just as it is.
async function restore(file) {
  if (active) return toast('Finish recording first, then restore.');
  let held;
  try { held = await openBackup(file); } catch (error) { console.error(error); return void ask('That backup can’t be read', { text: 'It isn’t a Songreel backup, or part of it is missing. Nothing here was changed.', actions: [] }); }
  const songs = held.songs.filter(s => !findSong(s.id)), takes = held.takes.filter(t => !findTake(t.id));
  const lost = held.missing ? ` ${plural(held.missing, 'take')} in it couldn’t be read.` : '';
  if (!songs.length && !takes.length) return void ask('Nothing to put back', { text: `Everything in that backup is here already.${lost}`, actions: [] });
  const go = await ask('Restore this backup?', { text: `It adds ${plural(songs.length, 'session')} and ${plural(takes.length, 'take')}. What is here already stays as it is.${lost}`, actions: [['Restore', true, 'primary']] });
  if (!go || active) return;
  document.querySelectorAll('dialog').forEach(d => d.close());
  let back = 0;
  importing++;
  try {
    for (const song of songs) { await db.put('songs', song); state.songs.push(song); }
    for (const take of takes) {
      toast(`Restoring ${++back} of ${takes.length}…`);
      const here = new Set(state.takes.flatMap(soundsOf)), sounds = [];
      for (const id of new Set(held.soundsOf(take))) if (!here.has(id)) sounds.push({ id, samples: await held.soundOf(id) });
      await db.storeEdit(take, sounds);
      state.takes.push(take);
      if (prefs.trash) { prefs.trash = prefs.trash.filter(id => !soundsOf(take).includes(id)); savePrefs(); }
    }
    toast(`Restored ${plural(songs.length, 'session')} and ${plural(takes.length, 'take')}.`);
  } catch (error) { console.error(error); toast(`That stopped after ${plural(back - 1 < 0 ? 0 : back - 1, 'take')}. Your phone may be out of storage. Make some room and restore again to get the rest.`); }
  importing--;
  open(null);
}
// Browsers may clear what a site keeps when a phone fills up, unless they are asked not to.
const keepSafe = () => navigator.storage?.persist?.().catch(() => {});
const backupDue = () => state.takes.length > 2 && Date.now() - (prefs.backedUp || 0) > 14 * 864e5 && state.takes.some(t => t.created > (prefs.backedUp || 0));

const fileName = text => text.replace(/[/\\:*?"<>|]/g, '-').slice(0, 80) || 'Untitled';
async function share(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (error) { if (error.name !== 'AbortError') toast('Sharing didn’t work. Try again.'); }
    return false;
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

// ---- Trading sessions ----
// A session goes to a friend as a file. They add to it and send it back, and whatever is new lands here beside what was there.
// The first time, it is given a name of its own (song.trade) that it keeps on every phone. song.known: every sound that has gone
// out or come in, so that something deleted here isn't brought back by mistake.
const friendOf = channel => channel.by && channel.by !== prefs.name ? channel.by : '';
async function packSession(song, take, message) {
  song.trade ||= crypto.randomUUID();
  const channels = [...tracksOf(take)], sounds = [];
  for (const [, c] of channels) sounds.push({ id: soundId(c), samples: await int16Of(soundId(c)) });
  const file = new File(pack({ trade: song.trade, from: prefs.name, message, song: { title: song.title, lyrics: song.lyrics, key: song.key, bpm: song.bpm, beats: song.beats, capo: song.capo },
    take: take && { id: take.id, title: take.title, key: take.key, bpm: take.bpm, master: take.master, marks: take.marks, times: take.times,
      channels: channels.map(([track, c]) => ({ ...soundOf(c), sound: soundId(c), kin: [...new Set([...channelTakes(c).map(t => t.id), ...(c.kin || [])])], track, name: channelName(take, c), by: c.by || prefs.name, volume: c.volume, pan: c.pan, muted: c.muted, fx: c.fx, drums: c.drums, beat: c.beat })) } }, sounds),
  fileName(`${song.title}, from ${prefs.name}`) + ENDING, { type: 'application/octet-stream' });
  song.known = [...new Set([...(song.known || []), ...sounds.map(s => s.id)])];
  song.agreed = song.lyrics;
  await saveSong(song);
  return file;
}
const HOW = `It's a Songreel session. Save the file, open ${new URL('.', location.href).href} and tap "Open a friend's session". Add a track and send it back to me!`;
function sendSheet(song, take) {
  let file = null, busy = false, message = '';
  player?.audio.pause();
  sheet('Send to a friend', draw => {
    const name = h('input', { type: 'text', value: prefs.name || '', placeholder: 'Your name', maxLength: 30, 'aria-label': 'Your name', oninput: e => { prefs.name = e.target.value.trim(); savePrefs(); if (file) { file = null; draw(); } } });
    const note = h('textarea', { rows: 2, value: message, maxLength: 500, placeholder: 'Could you add a harmony on the chorus?', 'aria-label': 'A note for your friend', oninput: e => { message = e.target.value; if (file) { file = null; draw(); } } });
    const ready = async () => {
      if (!prefs.name) { name.focus(); toast('Add your name, so they know who it’s from.'); return; }
      busy = true; draw();
      try { await new Promise(r => setTimeout(r, 30)); file = await packSession(song, take, message); } catch (error) { console.error(error); toast('That couldn’t be packed up. Try again.'); }
      busy = false; draw();
    };
    return [h('p.soft', {}, 'They add a track and send it back. It lands on your tape beside yours, and nothing you made is changed.'),
      name, note,
      file ? h('button.primary.another', { onclick: () => sendFile(file) }, `Send the session, ${(file.size / 1e6).toFixed(1)} MB`) : h('button.primary.another', { disabled: busy, onclick: ready }, busy ? 'Packing it up…' : 'Pack it up'),
      file && file.size > 95e6 && h('p.soft', {}, 'That is too big for most texts. AirDrop or a shared drive will take it.'),
      h('button.accent', { onclick: () => shareText('Songreel', HOW) }, 'New to Songreel? Send them the link')];
  }, () => { if (!active) render(); });
}
async function sendFile(file) {
  const shares = navigator.canShare?.({ files: [file] });
  await share(file);
  if (!shares) toast('Saved to your downloads. Send that file to your friend.');
}
// Any kind of file can be picked, because a phone greys out the kinds it doesn't know.
const pickSession = () => { const input = h('input', { type: 'file', onchange: () => input.files[0] && openSession(input.files[0]) }); input.click(); };
async function openSession(file) {
  if (await isBackup(file)) return restore(file);
  toast('Opening…');
  let sent;
  try { sent = unpack(new Uint8Array(await file.arrayBuffer()), Object.keys(SECTIONS)); } catch (error) { console.error(error); toast('That isn’t a Songreel session, or part of it is missing. Ask for it again.'); return; }
  if (active) return toast('Finish recording first, then open it again.');
  const friend = sent.from || 'Your friend', audio = c => ({ id: c.id, samples: sent.sounds.get(c.id).samples });
  const bare = ({ kin, ...c }) => ({ ...c, by: c.by || friend });
  let take = sent.take && findTake(sent.take.id), song = (take && findSong(take.songId)) || state.songs.find(s => s.trade === sent.trade), added = [], words = '';
  const fresh = !song;
  try {
    if (!song) { song = { ...blankSong(sent.song.title), ...sent.song, trade: sent.trade, known: [], agreed: sent.song.lyrics }; await db.put('songs', song); state.songs.push(song); }
    const known = new Set(song.known || []);
    if (!take && sent.take?.channels.length) {
      const [first, ...rest] = sent.take.channels, { id: sound, track, name, ...main } = bare(first), { channels, ...about } = sent.take;
      take = { ...newTake(song.id), ...about, ...main, sound, channelName: /^Track \d+$/.test(name) ? '' : name, songId: song.id, kin: first.kin,
        layers: rest.map((c, i) => ({ ...bare(c), kin: c.kin, track: c.track > 1 || c.drums ? c.track : i + 2 })) };
      await db.storeEdit(take, sent.take.channels.map(audio));
      state.takes.push(take);
      added = sent.take.channels.map((c, i) => `${c.drums ? 'Drums' : `Track ${i ? take.layers[i - 1].track : 1}`}${c.by ? `, by ${c.by}` : ''}`);
      open(song.id, take.id, { tab: 'record' });
    } else {
      open(song.id, take?.id, { tab: 'record' });
      if (take) {
        const on = tracksOf(take), mine = [...on].map(([track, c]) => ({ track, ids: [...channelTakes(c).map(t => t.id), ...(c.kin || [])], highest: Math.max(...channelTakes(c).map(t => t.number)) }));
        const held = new Set([...on.values()].flatMap(c => channelTakes(c).map(t => t.id))), look = again => news(mine.map(m => ({ ...m, ids: m.ids.filter(id => held.has(id) || !sent.sounds.has(id)) })), sent.take.channels, known, again);
        let found = look(false);
        if (!found.layers.length && !found.takes.length && found.gone && await ask('Bring back what you deleted?', { text: `${friend} sent tracks that you had here before and deleted.`, actions: [['Bring them back', true]] })) found = look(true);
        if (found.layers.length || found.takes.length) {
          remember(take);
          take.layers = [...layersOf(take), ...found.layers.map(c => ({ ...bare(c), kin: c.kin }))];
          for (const { track, channel } of found.takes) { const c = on.get(track), { id, number, offset, duration, sampleRate, made, raised, called, by, peaks } = bare(channel); c.others = [...(c.others || []), { id, number, offset, duration, sampleRate, made, raised, called, by, peaks }]; }
          settleDrums(take);
          await db.storeEdit(take, [...found.layers, ...found.takes.map(t => t.channel)].map(audio));
          remember(take, `what ${friend} added`);
          added = [...found.layers.map(c => `${c.drums ? 'The drummer' : `Track ${c.track}`} is new${c.by ? `, by ${c.by}` : ''}`), ...found.takes.map(t => `${t.track ? `Track ${t.track}` : 'The drums'} ${t.track ? 'has' : 'have'} a new take${t.channel.by ? `, by ${t.channel.by}` : ''}`)];
          player?.load();
        }
      }
      // Words: whoever changed them since they were last the same on both phones. If both did, it's a question.
      const theirs = sent.song.lyrics;
      if (theirs.trim() && theirs !== song.lyrics && theirs !== song.agreed) {
        const pick = !song.lyrics.trim() || song.lyrics === song.agreed ? 'theirs' : await ask('You both changed the lyrics', { actions: [['Keep mine', 'mine'], [`Use ${friend}’s`, 'theirs'], ['Keep both', 'both']] });
        if (pick === 'theirs') { song.lyrics = theirs; words = 'The lyrics are changed'; } else if (pick === 'both') { song.lyrics += `\n\n${theirs}`; words = 'Their lyrics are under yours'; }
      }
      song.key ||= sent.song.key; song.bpm ||= sent.song.bpm;
    }
    song.trade ||= sent.trade;
    song.known = [...new Set([...(song.known || []), ...sent.sounds.keys()])];
    song.agreed = sent.song.lyrics;
    await saveSong(song);
  } catch (error) { failed(error); return; }
  document.querySelector('.toast')?.remove();
  render();
  const list = [...added, words].filter(Boolean);
  sheet(fresh ? song.title : added.length ? `${friend} added to it` : `From ${friend}`, () => [
    sent.message && h('blockquote.note', {}, sent.message, h('cite', {}, friend)),
    list.length ? h('div.card.arrived', {}, list.map(t => h('div.row', {}, h('i', {}, '✓'), t))) : h('p.soft', {}, 'There is nothing new in it. You have everything already.'),
    fresh && h('p.soft', {}, 'Tap an empty track, press Record and add your part. Then tap the session’s name at the top and send it back.')]);
}
const makeMP3 = (samples, sampleRate, count = 1) => new Promise((resolve, reject) => {
  const maker = new Worker('mp3-worker.js');
  maker.onmessage = ({ data }) => { maker.terminate(); data.error ? reject(data.error) : resolve(new Blob(data.parts, { type: 'audio/mpeg' })); };
  maker.onerror = error => { maker.terminate(); reject(error.message); };
  // MP3 allows only a few sample rates.
  let sides = unweave(samples, count);
  if (![32000, 44100, 48000].includes(sampleRate)) { sides = sides.map(samples => mix([{ samples, sampleRate, offset: 0, volume: 1 }], 44100)); sampleRate = 44100; }
  maker.postMessage({ samples: sides[0], right: sides[1], sampleRate });
});
// Everything there is to send: the recording, the chord chart and the words.
// Sound files are made first and shared on a second tap, because phones only open the share sheet straight after a tap.
function shareSheet(take, song = findSong(take?.songId)) {
  let mp3 = null, wav = null, busy = '', chords = true;
  const make = async (kind, draw) => {
    busy = kind; draw();
    try {
      wav ??= await wavOf(take);
      if (kind === 'mp3') mp3 = await makeMP3(new Int16Array(await wav.slice(44).arrayBuffer()), take.sampleRate, wav.sides);
    } catch (error) { console.error(error); toast('That file couldn’t be made. Try the other kind.'); }
    busy = ''; draw();
  };
  const size = blob => `${(blob.size / 1e6).toFixed(1)} MB`, name = song && fileName(song.title);
  const choice = (label, about, onclick, ready) => h(`button.choice${ready ? '.ready' : ''}`, { disabled: !!busy, onclick }, h('b', {}, label), h('span.soft', {}, about));
  const film = e => {
    e.target.closest('dialog').close();
    player?.audio.pause();
    const named = song && !UNTITLED.test(song.title);
    openVideo({ take, title: named ? song.title : take.title, lines: sungLines(song?.lyrics), wav: async () => wav ?? await wavOf(take), finish: prefs.finish, looks: Object.keys(LOOKS), locked: id => !prefs.plus && id !== 'walnut', unlock: then => proSheet('More video looks', then),
      part: take.marks.find(m => m.kind === 'chorus')?.time || 0, ui: { h, ask, clock, share, fileName } });
  };
  sheet('Share', draw => [
    song && take && h('div.card', {}, choice('Send to a friend', 'They add a track and send it back', e => { e.target.closest('dialog').close(); sendSheet(song, take); })),
    take && [h('h2.pictured', {}, shareArt('record'), take.title), h('div.card', {},
      canMakeVideo() && choice('Video', 'Your tape machine and lyrics, for Instagram or TikTok', film),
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
async function exportAll() {
  const files = [], used = new Set(), text = new TextEncoder();
  const unique = (folder, name, ext) => { let path = `${folder}/${name}.${ext}`; for (let n = 2; used.has(path); n++) path = `${folder}/${name} ${n}.${ext}`; used.add(path); return path; };
  for (const song of state.songs) files.push({ name: unique('Songreel/Lyrics', fileName(song.title), 'txt'), data: text.encode(`${song.title}\n${song.key ? 'Key ' + keyName(song.key) : ''}\n\n${song.lyrics}`) });
  for (const take of state.takes) {
    const folder = `Songreel/${take.songId ? fileName(findSong(take.songId)?.title || 'Session') : 'Ideas'}`;
    files.push({ name: unique(folder, fileName(take.title), 'wav'), data: new Uint8Array(await (await wavOf(take)).arrayBuffer()) });
    // The takes that are not in use are kept too, just as they were played.
    for (const channel of [take, ...layersOf(take)]) for (const other of channel.others || []) {
      const samples = await int16Of(other.id), name = fileName(`${take.title}, ${channelName(take, channel)}, take ${other.number}${other.called ? ` ${other.called}` : ''}`);
      files.push({ name: unique(folder, name, 'wav'), data: new Uint8Array(await new Blob([wavHeader(samples.byteLength, other.sampleRate), samples]).arrayBuffer()) });
    }
  }
  return new File(zip(files), `Songreel audio and words ${new Date().toLocaleDateString('en-CA')}.zip`, { type: 'application/zip' });
}

// ---- Pages ----
// Record is the tape machine and little else. The other tabs have the page to themselves, with a slim player
// on top.
// Takes are in a menu, under the name of the one that is playing. With no session open, the start page shows.

let active = false, player = null, drawDeck = () => {}, drawMeters = () => {}, drawFollow = () => {};
const TABS = { sessions: 'Sessions', record: 'Record', keys: 'Keys', mix: 'Mix', lyrics: 'Chart', tuner: 'Tuner' };
const MIC = 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.2M8.5 21.2h7';
const TAB_ICONS = {
  // A box of reels.
  sessions: 'M2.5 13.5h19v7.5h-19zM5.4 13.5a5.6 5.6 0 1 1 7.2 0M9 7.7a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M13.6 4.1a5.6 5.6 0 0 1 5 9.4M9.5 17.2h5',
  record: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4M12 3.5V10M4.6 16.2l5.7-3.2M19.4 16.2l-5.7-3.2',
  // Piano keys.
  keys: 'M3.5 5h17v14.5h-17zM9.2 13v6.5M14.8 13v6.5M7.4 5h3.4v8H7.4zM13.2 5h3.4v8h-3.4z',
  // Three faders.
  mix: 'M5.5 3.5v17M12 3.5v17M18.5 3.5v17M3 14.5h5v3.4h-5zM9.5 6.2h5v3.4h-5zM16 11.5h5v3.4h-5z',
  lyrics: 'M6 3h9l4 4v14H6zM15 3v4h4M9 11h2M13.5 11h2M9 14h7M9 17.5h5',
  // The tuner's own face: the dial with its needle, and a lamp on each side.
  tuner: 'M4.5 3.5h15a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2M6 10.2a8.6 8.6 0 0 1 12 0M12 15.5L14.6 7.8M6.8 15a1.3 1.3 0 1 0 0 2.6a1.3 1.3 0 1 0 0-2.6M17.2 15a1.3 1.3 0 1 0 0 2.6a1.3 1.3 0 1 0 0-2.6',
};
const SHARE = 'M12 15V3.5M7.8 7.5L12 3.3l4.2 4.2M6.5 11H5v9.5h14V11h-1.5';
const SCISSORS = 'M6 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M6 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M8.1 7.4L20 17M8.1 16.6L20 7';
const PENCIL = 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4';
const AROUND = 'M4.5 12a7.5 7.5 0 1 0 2.6-5.7M7.5 2.5v4.3h4.3';
const FOLDER = 'M3 6.5h6.5l2 2.5H21v10.5H3z';
const BIN = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5';
function icon(path) { const el = h('span.icon', { 'aria-hidden': 'true' }); el.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`; return el; }

// Opens a session, with one of its takes threaded. Null goes to the start page.
function open(songId, takeId, { tab = ['mix', 'tuner', 'keys'].includes(state.tab) ? 'record' : state.tab, step = true } = {}) {
  endTiming();
  songId = findSong(songId) ? songId : null;
  // The pop-up can be closed again, back to where it was opened from.
  if (!songId) state.from = state.song;
  // Undo is for the session on screen.
  if (songId !== state.song) { steps = []; undone = []; }
  if (step && songId !== state.song) history.pushState({ song: songId }, '');
  Object.assign(state, { song: songId, take: findTake(takeId)?.id ?? takesIn(songId)[0]?.id ?? null, editing: false });
  if (!songId) { tidySessions(); state.search = ''; state.allSessions = false; state.folder = ''; }
  showTab(songId ? tab : 'record');
  scrollTo(0, 0);
}
function showTab(tab) {
  stopPreview();
  if (tab !== 'lyrics') endTiming();
  if (tab !== state.tab) { state.editing = false; scrollTo(0, 0); }
  if (tab !== 'tuner') stopTuner();
  const before = state.tab;
  state.tab = tab;
  state.channel = null;
  // Solo lasts while you go between the tracks and the mixer. The channels' own levels are only worked out there.
  if (tab === 'mix' && before !== 'mix') player?.load();
  else if (!['mix', 'record'].includes(tab) && player?.solo.size) { player.solo.clear(); player.load(); }
  if (tab === 'tuner') { player?.audio.pause(); startTuner(); }
  if (tab === 'keys') openKeys();
  render();
}
addEventListener('popstate', event => {
  document.querySelectorAll('dialog').forEach(d => d.close());
  if (!active) open(event.state?.song ?? null, null, { step: false });
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') player?.hush(true); else if (player?.live) player.begin().catch(console.error); if (document.visibilityState === 'hidden' && state.tab === 'tuner') showTab('record'); });

function render() {
  const song = findSong(state.song), take = findTake(state.take);
  // On a phone held sideways, the mixer has the whole screen to itself.
  app.classList.toggle('mixdesk', !!song && !!take && state.tab === 'mix' && !state.channel);
  app.classList.toggle('onebar', app.classList.contains('mixdesk') || !!song && state.tab === 'keys');
  // And on the Record page the machine stands to the left of the tracks.
  app.classList.toggle('recdesk', !!song && state.tab === 'record');
  if (player?.take !== take) { player?.close(); player = take ? new Player(take, () => { drawDeck(); drawMeters(); drawFollow(); }) : null; }
  if (keys && !active && (!song || state.tab !== 'keys')) closeKeys();
  keys?.refresh();
  if (!song) { drawDeck = () => {}; app.replaceChildren(...startPage()); drawDeck(); return; }
  drawMeters = drawFollow = () => {};
  if (state.tab !== 'mix' || state.channel === 'master') player?.endLive();
  const tab = state.tab, deck = tab === 'tuner' ? null : tapeDeck(take, tab !== 'record');
  if (!deck) drawDeck = () => {};
  app.replaceChildren(...[
    h('div.top', {}, (take || song.lyrics.trim()) && h('button.topshare', { 'aria-label': 'Share', onclick: () => shareSheet(take, song) }, icon(SHARE)), h('div.named', {}, h('button.songname.serif', { 'aria-label': `${song.title}. Session details`, onclick: () => songSheet(song) }, h('span', {}, song.title), h('i', {}, '▾')), h('button.renamer', { 'aria-label': 'Rename session', onclick: () => nameSession(song) }, icon(PENCIL))), undoKeys()),
    tab === 'record' ? [deck.strip, h('div.rig', {}, h('div.machine.face', {}, deck.face, clickLamp()), h('div.machine.base', {}, deck.keys, clickSwitch(song))), deck.wave, deck.scroller]
      : deck ? deck.slim : h('div.machine.tuners', {}, tuning.face),
    h('main.panel', {}, { record: recordPanel, mix: mixPanel, lyrics: lyricsPanel, tuner: tunerPanel, keys: () => [] }[tab](song, take)),
    h('nav.tabbar', { 'aria-label': 'Sections' }, Object.entries(TABS).map(([id, label]) => h('button', { 'aria-current': tab === id ? 'page' : false, onclick: () => { if (id === 'sessions') open(null); else if (state.tab !== id) showTab(id); } }, icon(TAB_ICONS[id]), label)))].flat().filter(Boolean));
  drawDeck();
  if (tab === 'record') onScroll(); else onScroll = () => {};
  redrawTakes?.();
  if (take && !seen.has(take.id)) remember(take);
  showUndo();
}
const clickTempo = song => song?.bpm || prefs.bpm;
// A light on the machine, only when the click is on.
const clickLamp = () => prefs.click && h('span.lamp', { 'aria-hidden': 'true' }, h('i'), prefs.drummer ? 'DRUMS' : 'CLICK');
// Key, tempo and capo, which open the song's details.
const songFacts = song => song && h('button.accent.facts', { onclick: () => songSheet(song) },
  [song.key ? keyName(song.key) : 'Set key', song.bpm ? `${song.bpm} BPM` : 'Set tempo', song.capo && `Capo ${song.capo}`].filter(Boolean).join('  ·  ') + '  ›');

// The main button is on the sound wave, and the rest are on the machine.
function recordPanel(song, take) {
  if (!take) return [];
  return [!prefs.noteRead && installNote(() => { prefs.noteRead = true; savePrefs(); render(); })].filter(Boolean);
}

// ---- Words written down from a sung track, and chords from a played one ----

// The words belong to one sound, so channel.words names it: { sound, list: [{ word, time, end }] }, timed from where that sound begins.
const wordsOn = channel => channel?.words?.sound === soundId(channel) && channel.words.list.length ? channel.words.list : null;
// Chords are kept the same way, in channel.heard, along with how they were spelled: another capo needs them heard again.
const spelled = song => `${song.capo || 0} ${spelling(song)}`;
const chordsOn = (song, channel) => channel?.heard?.sound === soundId(channel) && channel.heard.as === spelled(song) && channel.heard.list.length ? channel.heard.list : null;
const SUNG = /\b(vocals?|voice|vox|sing(ing|er)?|harmon(y|ies)|choir|lead)\b/i, STRUMMED = /\b(guitar|piano|organ|keys|keyboard|strings?|synth|ukulele|uke|banjo|mandolin)\b/i, NEITHER = /\b(bass|drums?|beat|click)\b/i;
// Right under the track that is picked. Its name says whether somebody sings or plays on it, and without one it could be either.
let showTranscriber = () => {};
function transcriber(song, take) {
  const button = h('button.option'), chords = h('button.option'), tools = h('div.chips.followtools.attached', {}, button, chords);
  showTranscriber = () => {
    const channel = tracksOf(take).get(state.track), name = channel && channelName(take, channel);
    button.hidden = !channel || NEITHER.test(name) || (STRUMMED.test(name) && !SUNG.test(name));
    chords.hidden = !channel || NEITHER.test(name) || SUNG.test(name);
    tools.hidden = button.hidden && chords.hidden;
    if (!channel) return;
    chords.textContent = chordsOn(song, channel) ? 'See the chords' : 'Smart Chords';
    chords.onclick = () => chordsOn(song, channel) ? wordSheet(song, take, channel, true) : hearTrack(song, take, channel);
    button.textContent = wordsOn(channel) ? 'See the words' : 'Transcribe vocals';
    button.onclick = () => wordsOn(channel) ? wordSheet(song, take, channel) : transcribe(song, take, channel);
  };
  showTranscriber();
  return tools;
}
// ---- The chart: what was heard on the tracks, as words with chords above them ----

const chartOf = (song, take) => ({ lyrics: song.lyrics, maybe: song.maybe, rooted: song.rooted, times: take.times });
// Until there are words, the chords stand on their own, four to a line.
const onlyChords = (song, channel) => chordsOn(song, channel).reduce((text, c, i) => `${text}[${c.word}]${i % 4 === 3 ? '\n' : '        '}`, '').trimEnd() + '\n';
const heardAs = (song, channel) => `${channel.heard.sound} ${channel.heard.as}`;
const heardTracks = take => { const on = tracksOf(take); on.delete(0); return [...on.values()]; };
const withWords = song => sungRows(song.lyrics).length > 0;
function putWords(song, take, channel) {
  const lines = linesOf(wordsIn(channel).flatMap(w => w.word.split(/\s+/).map(word => ({ ...w, word }))));
  song.lyrics = lines.map(l => l.text).join('\n') + '\n';
  take.times = lines;
  take.charted = { words: channel.words.sound };
}
const wordsIn = channel => wordsOn(channel).map(w => ({ word: w.word, time: Math.max(0, w.time + (channel.offset || 0)), end: w.end + (channel.offset || 0) }));
function putChords(song, take, channel) {
  const { chords, maybe, rooted } = keptChords(song, channel);
  Object.assign(song, { lyrics: withChords(song, take, channel, chords), maybe, rooted });
  take.charted = { ...take.charted, chords: heardAs(song, channel) };
}
// Fills in whatever has been heard and isn't on the chart yet. Each is only put in once, so that what was taken out stays out. True if something changed.
function fillChart(song, take) {
  if (!take || active || tapping || state.editing) return false;
  const was = song.lyrics, tracks = heardTracks(take), sung = tracks.find(wordsOn), played = tracks.find(c => chordsOn(song, c)), done = take.charted || {};
  const bare = !was.trim() || played && was === onlyChords(song, played);
  if (sung && bare && done.words !== sung.words.sound) putWords(song, take, sung);
  if (played && take.charted?.chords !== heardAs(song, played)) {
    if (isTimed(song, take) && !hasChords(song)) putChords(song, take, played);
    else if (!song.lyrics.trim() && done.bare !== heardAs(song, played)) { song.lyrics = onlyChords(song, played); Object.assign(song, { maybe: played.heard.maybe, rooted: played.heard.rooted }); take.charted = { ...take.charted, bare: heardAs(song, played) }; }
  }
  if (song.lyrics === was) return false;
  saveTake(take); saveLyrics(song);
  return true;
}
function showChart(song, take, message, was) {
  saveTake(take); saveLyrics(song);
  state.editing = false;
  showTab('lyrics');
  if (message) undoBar(message, () => { const { times, ...rest } = was; Object.assign(song, rest); take.times = times; saveTake(take); saveLyrics(song); render(); });
}
const READY = 'Your chart is ready. Press play to follow along, or tap a chord to change it.';
// A track has just been transcribed.
async function chartWords(song, take, channel) {
  const was = chartOf(song, take), swap = () => { song.lyrics = ''; putWords(song, take, channel); fillChart(song, take); showChart(song, take, hasChords(song) ? READY : 'Your words are on the chart. Smart Chords adds the chords.', was); };
  if (!withWords(song)) return swap();
  const rows = sungRows(song.lyrics), times = matchHeard(rows, wordsIn(channel));
  const how = await ask('Your chart already has words', { text: times ? `Keep them, and light them up as you sang them? ${times.length} of ${rows.length} lines were found.` : 'They don’t match what was heard on this track.', actions: [times && ['Keep my words', 'keep', 'primary'], ['Use the new ones', 'swap', 'danger']].filter(Boolean) });
  if (how === 'swap') swap();
  else if (how) { take.times = times; fillChart(song, take); showChart(song, take, 'Your words now follow your singing.', was); }
}
// A track has just been listened to for chords.
function chartChords(song, take, channel) {
  const was = chartOf(song, take);
  if (!withWords(song)) {
    song.lyrics = onlyChords(song, channel); Object.assign(song, { maybe: channel.heard.maybe, rooted: channel.heard.rooted }); take.charted = { ...take.charted, bare: heardAs(song, channel), chords: undefined };
    fillChart(song, take);
    return showChart(song, take, withWords(song) ? READY : 'Your chords are on the chart. Transcribe your vocals to add the words.', was);
  }
  if (isTimed(song, take)) {
    if (hasChords(song)) { showTab('lyrics'); return placeHeard(song, take, channel, keptChords(song, channel)); }
    putChords(song, take, channel);
    return showChart(song, take, READY, was);
  }
  showChart(song, take);
  timeFirst(song, take);
}
// Typed words have no times yet, so the chords wait for them.
const timeFirst = (song, take) => ask('Time the words first', { text: 'Songreel needs to know when each line starts, so the chords land above the right one. It takes one listen: tap as each line begins, or sing along.', actions: [['Tap along', 'tap', 'primary'], ...(canListen() ? [['Sing along', 'sing']] : [])] }).then(how => { if (how && player) startTapping(song, take, how === 'sing'); });
// The same from the chart, where no track is picked: it asks which one, unless only one fits.
function fromTrack(song, take, kind, label) {
  const sung = kind === 'words', button = h('button.option', { onclick: () => {
    const all = [...tracksOf(take)].filter(([n]) => n), named = all.filter(([, c]) => (sung ? SUNG : STRUMMED).test(channelName(take, c))), act = c => sung ? transcribe(song, take, c) : hearTrack(song, take, c);
    if (!all.length) return toast(sung ? 'Record your singing first.' : 'Record something first. The drums have no chords in them.');
    const only = named.length === 1 ? named[0] : all.length === 1 ? all[0] : null;
    if (only) return act(only[1]);
    dropDown(button, all.map(([n, c], i) => [n, channelName(take, c), i ? '' : sung ? 'Pick the track with the singing' : 'Pick the guitar or piano, without singing if you can']), null, n => act(tracksOf(take).get(n)));
  } }, label);
  return button;
}
const trackTools = (song, take) => take && heardTracks(take).length ? h('div.card.pad.fromtracks', {}, h('b', {}, 'Make a chart from your recording'), h('p.soft', {}, 'Songreel listens to your singing for the words, and to your guitar or piano for the chords. The chart builds itself.'), h('div.chips.followtools', {}, fromTrack(song, take, 'words', 'Transcribe vocals'), fromTrack(song, take, 'chords', 'Smart Chords')))
  : h('div.card.pad.fromtracks', {}, h('b', {}, 'Your chart builds itself'), h('p.soft', { style: 'margin-bottom:0' }, 'Record your singing on one track and a guitar or piano on another. Then come back here, and Songreel writes down the words with the chords above them.'));
async function hearTrack(song, take, channel) {
  const sound = soundId(channel), got = await listenChords(song, take, channel);
  if (!got || soundId(channel) !== sound) return;
  channel.heard = { sound, as: spelled(song), shaky: got.shaky, rooted: got.rooted, maybe: got.maybe, list: got.chords.map((c, i) => ({ word: c.name, time: c.time, end: got.chords[i + 1]?.time ?? channel.duration })) };
  await saveTake(take);
  if (state.song !== song.id || active) return;
  chartChords(song, take, channel);
  if (got.plain) toast('The better chord listener couldn’t be fetched, so these are rougher. Try Listen again when you’re online.');
}
// What was heard on a track, ready to go above the words.
const keptChords = (song, channel) => ({ shaky: channel.heard.shaky, rooted: channel.heard.rooted, maybe: channel.heard.maybe, chords: chordsOn(song, channel).map(c => ({ name: c.word, time: c.time })) });
const isTimed = (song, take) => !!take?.times?.length && timesFor(sungRows(song.lyrics), take.times).some(t => t !== null);
// One track at the rate a recognizer listens at.
async function slowed(samples, from, to) {
  const low = new OfflineAudioContext(1, Math.max(1, Math.ceil(samples.length / from * to)), to), source = low.createBufferSource(), buffer = low.createBuffer(1, samples.length, from);
  buffer.copyToChannel(samples, 0);
  source.buffer = buffer; source.connect(low.destination); source.start();
  return (await low.startRendering()).getChannelData(0);
}
async function transcribe(song, take, channel) {
  if (!prefs.heardBefore && !await ask('Transcribe this track?', { text: 'Songreel listens to the singing and writes the words under it. The first time, it fetches about 80 MB, so use Wi-Fi. After that it works offline, and your singing never leaves your phone. It knows English, and it will get some words wrong.', actions: [['Transcribe', true, 'primary']] })) return;
  player?.audio.pause();
  const status = h('p', { role: 'status' }, 'Getting ready…'), bar = h('progress', { max: 1, 'aria-label': 'Progress' });
  let job, over = false, close;
  sheet('Transcribing', () => [status, bar, h('p.soft', {}, 'This can take a minute or two. Keep Songreel open.')], () => { over = true; job?.terminate(); }, 'Cancel');
  const dialog = status.closest('dialog');
  close = () => dialog.close();
  try {
    const sound = soundId(channel), ready = await slowed(await samplesOf(channel), channel.sampleRate, HEARD_RATE);
    if (over) return;
    const list = await new Promise((resolve, reject) => {
      job = new Worker('transcribe-worker.js', { type: 'module' });
      job.onerror = e => reject(new Error(e.message || 'The transcriber could not start'));
      job.onmessage = ({ data }) => {
        if (data.error) return reject(new Error(data.error));
        if (data.words) return resolve(data.words);
        if (data.fetched) { status.textContent = `Fetching the transcriber, ${Math.round(data.fetched / 1e6)} MB so far…`; bar.removeAttribute('value'); }
        else { prefs.heardBefore = true; savePrefs(); status.textContent = data.of > 1 ? `Listening to part ${data.part + 1} of ${data.of}…` : 'Listening…'; if (data.of > 1) bar.value = data.part / data.of; else bar.removeAttribute('value'); }
      };
      job.postMessage({ samples: ready }, [ready.buffer]);
    });
    if (over) return;
    close();
    if (!list.length) { ask('No words heard', { text: 'Songreel couldn’t make out any singing on that track. It works best on a voice with nothing else on the track, so wear headphones while you sing.', actions: [] }); return; }
    if (!findTake(take.id) || soundId(channel) !== sound) return;
    channel.words = { sound, list };
    await saveTake(take);
    if (state.song !== song.id || active) return;
    chartWords(song, take, channel);
  } catch (error) {
    console.error(error);
    if (over) return;
    close();
    ask('That didn’t work', { text: navigator.onLine ? 'The transcriber couldn’t finish. Your phone may be short of memory. Close other apps and try again.' : 'The transcriber needs the internet the first time. Try again when you’re connected.', actions: [] });
  } finally { job?.terminate(); }
}
// The track's sound, drawn long, with every word under the place it was sung and as wide as it was held. Or every chord, the same way.
const SECOND = 110;
function wordSheet(song, take, channel, chords = false) {
  const list = chords ? chordsOn(song, channel) : wordsOn(channel), thing = chords ? 'chord' : 'word', offset = channel.offset || 0, wide = Math.ceil(channel.duration * SECOND), picture = h('div.sungwave', { 'aria-hidden': 'true' }), head = h('i.playhead'), row = h('div.sungwords');
  const long = h('div.sunglong', { style: `width:${wide}px${chords ? ';height:118px' : ''}` }, picture, row, head), strip = h('div.sungstrip', {}, long), fix = h('input.grow', { type: 'text', 'aria-label': chords ? 'Chord' : 'Word', autocapitalize: 'off', enterKeyHint: 'done' });
  const fixer = h('div.row', { hidden: true }, fix, h('button.danger', { onclick: () => change('') }, 'Remove')), play = h('button.accent', { onclick: () => player?.toggle() });
  let chosen = null, buttons = [], frame, held = 0;
  const words = () => {
    // Words that would run into each other take turns on three lines.
    const ends = [-1, -1, -1];
    buttons = list.map(w => {
      const left = w.time * SECOND, size = Math.max((w.end - w.time) * SECOND - 2, w.word.length * 9 + 10), free = ends.findIndex(end => left >= end), line = free < 0 ? ends.indexOf(Math.min(...ends)) : free;
      ends[line] = left + size;
      return h('button', { 'aria-pressed': String(w === chosen), style: `left:${left}px;top:${line * 40}px;width:${size}px`, onclick: () => { chosen = w; fix.value = w.word; fixer.hidden = false; words(); held = 0; player?.seek(Math.max(0, w.time + offset - 0.1)); } }, w.word);
    });
    row.replaceChildren(...buttons);
  };
  const change = text => { if (!chosen) return; if (chords && text.trim() && !parseChord(text.trim())) { fix.value = chosen.word; toast('That isn’t a chord Songreel knows. Try one like Am7 or G/B.'); return; } if (text.trim()) chosen.word = text.trim(); else { list.splice(list.indexOf(chosen), 1); chosen = null; fixer.hidden = true; } saveTake(take); words(); };
  fix.addEventListener('change', () => change(fix.value));
  fix.addEventListener('keydown', e => { if (e.key === 'Enter') fix.blur(); });
  for (const type of ['touchmove', 'wheel']) strip.addEventListener(type, () => { held = performance.now(); }, { passive: true });
  const use = e => { e.target.closest('dialog').close(); if (chords) chartChords(song, take, channel); else chartWords(song, take, channel); };
  const follow = () => {
    frame = requestAnimationFrame(follow);
    if (!player) return;
    const at = player.time - offset, playing = !player.audio.paused;
    head.style.translate = `${at * SECOND}px`;
    if (play.textContent !== (playing ? 'Pause' : 'Play')) play.textContent = playing ? 'Pause' : 'Play';
    buttons.forEach((b, i) => b.classList.toggle('singing', at >= list[i].time && at < list[i].end));
    if ((playing || chosen) && performance.now() - held > 2500) { const to = at * SECOND - strip.clientWidth / 2; if (Math.abs(strip.scrollLeft - to) > 1) strip.scrollLeft = to; }
  };
  words();
  sheet(chords ? 'Chords on this track' : 'Words on this track', () => [h('p.soft', {}, `Play it and watch the ${thing}s. Tap one to fix it.`), strip, h('div.row', {}, play), fixer, h('button.primary.another', { onclick: use }, 'Put on the chart'),
    h('button.accent', { onclick: e => { e.target.closest('dialog').close(); if (chords) hearTrack(song, take, channel); else transcribe(song, take, channel); } }, chords ? 'Listen again' : 'Transcribe again')], () => { cancelAnimationFrame(frame); player?.audio.pause(); });
  follow();
  int16Of(soundId(channel)).then(samples => {
    const bars = [...loudest(samples, Math.floor(channel.sampleRate / 20))], top = Math.max(0.05, ...resample(bars, Math.min(400, bars.length))), step = SECOND / 20;
    picture.innerHTML = `<svg width="${wide}" height="64"><path d="${bars.map((v, i) => { const tall = Math.max(1, Math.sqrt(v / top) * 29); return `M${(i * step + 1.5).toFixed(1)} ${(32 - tall).toFixed(1)}V${(32 + tall).toFixed(1)}`; }).join('')}"/></svg>`;
  }).catch(console.error);
}

// ---- The start page: a new session, or one of the last few ----

const RECENT = 3;
// A folder is only a name that its sessions carry, so there is never an empty one to clear away.
const folderOf = song => typeof song.folder === 'string' ? song.folder : '';
const folders = () => [...new Set(state.songs.map(folderOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
// Typing a name that is there already, in any case, means that one.
const folderNamed = name => { const plain = name.trim().slice(0, 40); return folders().find(f => f.toLowerCase() === plain.toLowerCase()) || plain; };
// Filing isn't working on a song, so it doesn't bring it to the top of the list.
const fileAway = (song, name) => { song.folder = name; return db.put('songs', song).catch(failed); };
function folderSheet(song, then = render) {
  const now = folderOf(song);
  const pick = (e, name) => { e.target.closest('dialog').close(); if (name !== now) { fileAway(song, name); toast(name ? `“${song.title}” is in ${name}.` : `“${song.title}” is out of its folder.`); then(); } };
  const choice = (name, label) => h(`button.choice${name === now ? '.ready' : ''}`, { 'aria-pressed': String(name === now), onclick: e => pick(e, name) }, h('b', {}, `${label}${name === now ? ' ✓' : ''}`));
  const field = h('input.grow', { type: 'text', maxLength: 40, placeholder: 'New folder', 'aria-label': 'New folder', enterKeyHint: 'done', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); make(e); } } });
  const make = e => { if (field.value.trim()) pick(e, folderNamed(field.value)); else field.focus(); };
  sheet('Folder', () => [now && choice('', 'No folder'), folders().map(f => choice(f, f)), h('div.row.newfolder', {}, field, h('button.accent', { onclick: make }, 'Add'))], null, 'Cancel');
}
async function changeFolder(name) {
  const inside = state.songs.filter(s => folderOf(s) === name);
  const field = h('input', { type: 'text', maxLength: 40, value: name, 'aria-label': 'Folder name' });
  const set = async (e, to) => { e.target.closest('dialog').close(); state.folder = to; for (const s of inside) await fileAway(s, to); render(); };
  sheet('Edit folder', () => [field, h('button.primary.another', { onclick: e => field.value.trim() ? set(e, field.value.trim().toLowerCase() === name.toLowerCase() ? field.value.trim() : folderNamed(field.value)) : field.focus() }, 'Save'),
    h('button.danger', { onclick: e => set(e, '') }, 'Remove folder'), h('p.soft', {}, `${inside.length === 1 ? 'Its session is' : `Its ${inside.length} sessions are`} kept.`)], null, 'Cancel');
}
const newSession = async () => open((await addSong()).id, null, { tab: 'record' });
function startPage() {
  const activity = s => Math.max(s.updated || s.created, ...takesIn(s.id).map(t => t.created));
  const list = h('div');
  const row = s => {
    const takes = takesIn(s.id).length;
    return swipeRow(h('div.take.row', {}, h('button.item.grow', { onclick: () => open(s.id, null, { tab: 'record' }) }, h('b', {}, s.title),
      h('span.soft', { style: 'display:block' }, [when(activity(s)), takes ? plural(takes, 'take') : s.lyrics.trim() ? 'Lyrics' : 'Empty', s.key && keyName(s.key), !state.folder && folderOf(s)].filter(Boolean).join('  ·  '))), h('span.accent.go', { 'aria-hidden': 'true' }, '›')),
    h('button.tofolder', { onclick: () => { closeSwiped(); folderSheet(s); } }, icon(FOLDER), 'Folder'), h('button.bin', { onclick: () => { closeSwiped(); deleteSong(s); } }, icon(BIN), 'Delete'));
  };
  const draw = () => {
    const q = state.search.trim().toLowerCase(), has = (...t) => t.some(x => x.toLowerCase().includes(q)), all = state.allSessions;
    // A search looks everywhere, whichever folder is open.
    if (!folders().includes(state.folder)) state.folder = '';
    const inside = all && !q ? state.folder : '', sessions = state.songs.filter(s => (!q || has(s.title, s.lyrics)) && (!inside || folderOf(s) === inside)).sort((a, b) => activity(b) - activity(a)), shown = all ? sessions : sessions.slice(0, RECENT);
    const takes = q ? state.takes.filter(t => has(t.title, t.notes)) : [];
    list.replaceChildren(...[
      all && !q && folders().length && h('div.chips.scroll.folders', { role: 'group', 'aria-label': 'Folders' }, ['', ...folders()].map(f => h('button', { 'aria-pressed': String(f === state.folder), onclick: () => { state.folder = f; draw(); } }, f || 'All'))),
      shown.length && h('div.card', {}, shown.map(row)),
      takes.length && [h('h2', {}, 'Takes'), h('div.card', {}, takes.map(t => h('button.item', { onclick: () => open(t.songId, t.id, { tab: 'record' }) }, h('b', {}, t.title), h('span.soft', { style: 'display:block' }, findSong(t.songId)?.title))))],
      q && !shown.length && !takes.length && h('p.soft', { style: 'padding:14px 4px' }, 'Nothing found. Try another word.'),
      inside && h('div.row.infolder', {}, h('button.accent', { onclick: async () => { const song = blankSong(); song.folder = inside; state.songs.push(song); await saveSong(song); open(song.id, null, { tab: 'record' }); } }, '+  New session here'), h('button.accent', { onclick: () => changeFolder(inside) }, 'Edit folder')),
      !all && (sessions.length > RECENT || folders().length) && h('button.accent.moresessions', { onclick: () => { state.allSessions = true; render(); scrollTo(0, 0); } }, folders().length ? 'All sessions and folders  ›' : `More sessions (${sessions.length - RECENT})  ›`)].flat().filter(Boolean));
  };
  draw();
  const tools = h('div.tools', {}, [['Import audio', () => pickFiles(null)], ['Settings', settings]].map(([label, act]) => h('button.accent', { onclick: act }, label)));
  if (state.allSessions) return [h('div.top', {}, h('button.accent.back', { onclick: () => { state.allSessions = false; state.search = ''; state.folder = ''; render(); } }, '‹ Back'), h('span.songname.serif', {}, 'All sessions')),
    h('input', { type: 'search', style: 'margin:8px 0 16px', placeholder: 'Titles, lyrics and notes', value: state.search, 'aria-label': 'Search', oninput: e => { state.search = e.target.value; draw(); } }), list];
  // A card over the tape machine, which waits behind it out of focus.
  const deck = tapeDeck(null, false), back = findSong(state.from), close = () => open(back.id);
  return [h('div.behind', { inert: true, 'aria-hidden': 'true' }, h('div.top'), h('div.machine.face', {}, deck.face), h('div.machine.base', {}, deck.keys),
    h('div.tabbar', {}, Object.keys(TABS).map(id => h('button', {}, icon(TAB_ICONS[id]), TABS[id])))),
  h('div.shade', { onclick: e => { if (back && e.target === e.currentTarget) close(); } },
    h(`main.popup${document.querySelector('.popup') ? '' : '.arrive'}`, {}, back && h('button.soft.shut', { 'aria-label': `Back to ${back.title}`, onclick: close }, '✕'),
      brand(), h('button.primary.newsession', { onclick: newSession }, '+  New session'), h('button.accent.friend', { onclick: pickSession }, 'Open a friend’s session'),
      state.songs.length ? h('h2', {}, 'Recent sessions') : h('p.soft.first', {}, 'A session keeps your takes and lyrics for one idea together. Start one, press Record, and name it whenever you like.'),
      list, backupDue() && h('button.soft.micline', { onclick: settings }, h('b', {}, 'Back up your sessions'), ' ›'), tools))];
}
// The logo moves as the app opens. The card can be drawn more than once in that first moment.
let started = 0;
function brand() {
  const el = h('h1.brand', { 'aria-label': 'Songreel' });
  started ||= performance.now();
  el.innerHTML = logo(performance.now() - started < 1000);
  return el;
}
// Swiping right from near the left edge goes back to the sessions. The very edge belongs to the phone's own back swipe.
let swipe = null;
addEventListener('touchstart', e => { const t = e.touches[0]; swipe = e.touches.length === 1 && t.clientX > 22 && t.clientX < 150 && !e.target.closest('canvas, input, textarea, select, dialog, .keys, .deck, .pinned, .slim, .chips, .recorder, .swipe.open, .console, .desk, .lanes24, .glider') ? [t.clientX, t.clientY] : null; }, { passive: true });
addEventListener('touchmove', e => {
  if (!swipe) return;
  const t = e.touches[0], dx = t.clientX - swipe[0], dy = Math.abs(t.clientY - swipe[1]);
  if (dy > 30) swipe = null;
  else if (dx > 70) { swipe = null; if (state.song && !active && !document.querySelector('dialog')) open(null); }
}, { passive: true });
const pickFiles = songId => { const input = h('input', { type: 'file', accept: 'audio/*,.m4a,.mp3,.wav', multiple: true, onchange: () => importFiles([...input.files], songId) }); input.click(); };

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function installNote(dismiss) {
  if (installed || !/iPhone|iPad/.test(navigator.userAgent)) return null;
  return h('div.note', {}, h('b', {}, 'Add Songreel to your Home Screen'),
    h('p.soft', {}, 'Tap Safari’s Share button, then Add to Home Screen, and open it from there. Recordings made here in Safari stay in Safari, and Safari may clear them.'),
    dismiss && h('button.accent', { onclick: dismiss }, 'Got it'));
}
function settings() {
  let backup = null, plainFiles = null, busy = '';
  const make = async (kind, draw) => {
    busy = kind; draw();
    try { if (kind === 'audio') plainFiles = await exportAll(); else backup = await backUp(percent => { const el = document.querySelector('.backingup'); if (el) el.textContent = `Backing up… ${percent}%`; }); } catch (e) { console.error(e); toast('Your phone ran out of room for that. Share takes one at a time instead.'); }
    busy = ''; draw();
  };
  sheet('Settings', draw => [
    h('h2', {}, 'Your recordings'),
    installNote(),
    h('p.soft', {}, `They live only on this phone, and deleting the app deletes them. A backup is one file with every session, track, mix and lyric. Keep it in Files or iCloud.${prefs.backedUp ? ` Last backed up ${when(prefs.backedUp)}.` : ''}`),
    backup ? h('button.primary', { onclick: async () => { if (await share(backup)) { prefs.backedUp = Date.now(); savePrefs(); draw(); } } }, 'Save the backup')
      : h('button.primary.backingup', { disabled: !!busy || !(state.takes.length + state.songs.length), onclick: () => make('backup', draw) }, busy === 'backup' ? 'Backing up…' : 'Back up everything'),
    h('div.stack', {}, h('button.accent', { disabled: !!busy, onclick: pickBackup }, 'Restore a backup'),
    plainFiles ? h('button.accent', { onclick: () => share(plainFiles) }, 'Save the WAV files')
      : h('button.accent', { disabled: !!busy || !state.takes.length, onclick: () => make('audio', draw) }, busy === 'audio' ? 'Preparing…' : 'Export as WAV and text')),
    h('h2', {}, 'Tape machine'), h('div.finishes', {}, Object.entries(FINISHES).map(([id, f]) => h('button', { 'aria-pressed': String(prefs.finish === id), onclick: () => { prefs.finish = id; savePrefs(); dress(); draw(); } },
      h('i', { style: `background:linear-gradient(135deg,${f.face})` }), f.label))),
    h('h2', {}, 'Recording'), toggle('Natural dynamics', prefs.natural, v => { prefs.natural = v; savePrefs(); draw(); }),
    h('p.soft', {}, prefs.natural ? 'Quiet stays quiet and loud stays loud. Best for music.' : 'Your phone evens out the volume and cuts noise. Best for speech.'),
    canListen() && toggle('Write my words while I record', !!prefs.singWrite, v => { prefs.singWrite = v; savePrefs(); draw(); }),
    canListen() && h('p.soft', {}, 'A trial. Not every phone can do both at once, so test it on something short. Your singing goes to Apple or Google to be written down.'),
    h('button.accent', { onclick: e => { e.target.closest('dialog').close(); pickMic(); } }, `Microphone: ${prefs.mic || 'Automatic'}`),
    h('button.accent', { onclick: e => { e.target.closest('dialog').close(); soundCheck(); } }, 'Line up layers with your headphones'),
    h('h2', {}, 'Tuner'), stepper('A4', prefs.a4, ...A4_RANGE, 1, v => { prefs.a4 = v; savePrefs(); draw(); }, v => `${v} Hz`),
    h('h2', {}, 'Songreel Pro'), toggle('Try Pro', prefs.plus, v => { prefs.plus = v; savePrefs(); draw(); }),
    h('p.soft', {}, prefs.plus ? 'Unlocked. The keyboard has an electric piano, a bass and an organ. In Mix, tap Finish on the master for smart mastering and tape sounds. When you share a video, there are three more looks.' : 'Electric piano, bass and organ, smart mastering, tape sounds and more video looks. Free while Songreel is being finished.'),
    h('h2', {}, 'About'), h('button.accent', { onclick: e => { e.target.closest('dialog').close(); credits(); } }, 'Credits'),
  ], () => render());
}
// Who made what Songreel is built on. Some of it may only be used if its maker is named, with a link, so a new sound or tool goes in here too, and in sounds/CREDITS.txt.
const CC = { 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'Public domain': 'https://creativecommons.org/publicdomain/zero/1.0/' };
const CREDITS = [['The sounds', [
  ['Piano', 'Salamander Grand Piano by Alexander Holm, a Yamaha C5', 'https://github.com/sfzinstruments/SalamanderGrandPiano', 'CC BY 3.0'],
  ['Electric piano', 'Based on samples from jRhodes3d by Jeff Learman, a 1977 Rhodes Mark I', 'https://github.com/sfzinstruments/jlearman.jRhodes3d', 'CC BY 4.0'],
  ['Bass', 'Black And Blue Basses by Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.black-and-blue-basses', 'Public domain'],
  ['Drums', 'Virtuosity Drums, played by Austin McMahon', 'https://github.com/sfzinstruments/virtuosity_drums', 'Public domain'],
  ['Brushes', 'Swirly Drums by Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.swirly-drums', 'Public domain'],
  ['Drum grooves', 'Groove MIDI Dataset by Jon Gillick, Adam Roberts, Jesse Engel, Douglas Eck and David Bamman, Google Magenta', 'https://magenta.tensorflow.org/datasets/groove', 'CC BY 4.0']]],
['The tools', [
  ['Writing down the words', 'Whisper by OpenAI, run with Transformers.js by Hugging Face', 'https://github.com/huggingface/transformers.js'],
  ['Hearing the chords', 'ChordMini, run with ONNX Runtime by Microsoft', 'https://huggingface.co/musetric/chordmini-onnx'],
  ['Rhymes', 'The CMU Pronouncing Dictionary by Carnegie Mellon University, with SCOWL by Kevin Atkinson', 'https://github.com/cmusphinx/cmudict'],
  ['MP3 files', 'lamejs, based on LAME', 'https://github.com/zhuker/lamejs']]]];
function credits() {
  const out = (href, ...words) => h('a', { href, target: '_blank', rel: 'noopener' }, ...words);
  sheet('Credits', () => [
    h('p.soft', {}, 'Real players and real instruments are behind the sounds in Songreel. Thank you to everyone here for sharing their work.'),
    ...CREDITS.flatMap(([title, list]) => [h('h2', {}, title), h('div.card.credits', {}, list.map(([what, who, href, terms]) => h('div.line', {}, h('b', {}, what), h('p.soft', {}, out(href, who), terms && [' · ', h('span.terms', {}, out(CC[terms], terms))]))))]),
    h('p.soft', {}, 'The sounds were tuned, trimmed and evened out for Songreel. Anything you record with them is yours.'),
  ]);
}
// What Pro adds. Each one shows greyed out where it is used, and a tap on it comes here. Nothing is sold yet, so Pro can be tried free.
const PRO = [['Electric piano, bass and organ', 'Three more instruments on the keyboard'], ['Smart mastering', 'Your song as loud and even as a release'], ['Tape sounds', 'The warmth of old machines on the whole song'], ['Three more video looks', 'For sharing your song']];
const proTag = () => h('em.pro', {}, 'Pro');
function proSheet(wanted, then) {
  sheet('Songreel Pro', () => [
    h('p.soft', {}, `${wanted} ${/s$/.test(wanted) || / and /.test(wanted) ? 'are' : 'is'} part of Pro. So is the rest of this:`),
    h('div.card', {}, PRO.map(([name, about]) => h('div.row.line.perk', {}, h('span.grow', {}, h('b', {}, name), h('span.soft', {}, about))))),
    h('button.primary.tryit', { onclick: e => { prefs.plus = true; savePrefs(); e.target.closest('dialog').close(); toast('Pro is on. You can turn it off in Settings.'); then ? then() : render(); } }, 'Try Pro free'),
    h('p.soft', {}, 'It is free while Songreel is being finished. Nothing is charged.'),
  ]);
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
    h('button.accent', { onclick: e => tapTempo(e, change) }, 'Tap tempo')];
}
// Works out the tempo from the third tap on. A pause starts it afresh.
function tapTempo(e, change) {
  if (e.timeStamp - (taps.at(-1) || 0) > 2000) taps = [];
  taps = [...taps, e.timeStamp].slice(-8);
  if (taps.length > 2) change(Math.min(240, Math.max(40, Math.round(60000 * (taps.length - 1) / (taps.at(-1) - taps[0])))));
}
const keyPicker = (key, change) => h('label.row.line', {}, 'Key', h('select', { onchange: e => change(e.target.value === '' ? null : ALL_KEYS[e.target.value]) },
  h('option', { value: '' }, 'Not set'), ALL_KEYS.map((k, i) => h('option', { value: i, selected: !!key && k.tonic === key.tonic && k.minor === key.minor }, keyName(k)))));
const toggle = (label, on, change) => h('label.row.line', {}, h('span.grow', {}, label), h('input', { type: 'checkbox', checked: on, onchange: e => change(e.target.checked) }));

function tempoSheet(song) {
  sheet('Tempo', draw => {
    const set = change => { Object.assign(song, change); saveSong(song); draw(); };
    return [tempoControls(clickTempo(song), bpm => set({ bpm })), !(prefs.click && prefs.drummer) && stepper('Beats per bar', song.beats || prefs.beats, 2, 12, 1, beats => set({ beats })),
      prefs.click && stepper('Count-in', prefs.bars, 1, 2, 1, bars => { prefs.bars = bars; savePrefs(); draw(); }, v => v === 1 ? '1 bar' : '2 bars')];
  }, () => { if (findSong(song.id)) render(); });
}
// A small menu that drops down from a button. Picking something, or tapping anywhere else, shuts it.
function dropDown(button, options, now, pick) {
  const menu = h('div', { role: 'menu' }, options.map(([id, label, about]) => h('button', { role: 'menuitemradio', 'aria-checked': String(id === now), onclick: () => { dialog.close(); pick(id); } },
    h('b', {}, label), h('span', {}, about))));
  const dialog = dropFrom(button, menu);
}
function dropFrom(button, menu, onClose) {
  // The keyboard moves the page when a name is being typed. That isn't a reason to shut, and nor is a page that was still coming to rest.
  const dialog = h('dialog.dropdown', { onclick: e => { if (e.target === dialog) dialog.close(); } }, menu), at = scrollY, shut = () => { if (Math.abs(scrollY - at) > 24 && !dialog.querySelector('input')) dialog.close(); };
  dialog.addEventListener('close', () => { onClose?.(); dialog.remove(); removeEventListener('scroll', shut); });
  document.body.append(dialog);
  dialog.showModal();
  const from = button.getBoundingClientRect(), middle = from.left + from.width / 2;
  const left = Math.max(10, Math.min(innerWidth - dialog.offsetWidth - 10, middle - dialog.offsetWidth / 2)), under = from.bottom + 6;
  dialog.style.left = `${left}px`;
  dialog.style.top = `${Math.max(10, Math.min(under, innerHeight - dialog.offsetHeight - 10))}px`;
  dialog.style.setProperty('--point', `${middle - left}px`);
  addEventListener('scroll', shut, { passive: true });
  return dialog;
}
let showClick = () => {};
// What keeps time: nothing, the metronome or the drummer. Each has a sliding switch with its name on, turning one on turns the other off, and a drawer slides
// out beneath: for the metronome, whether it clicks all the way or only counts you in, and for the drummer, what to play. The tempo is set above them, whether either is on or not.
function clickSwitch(song) {
  const keeper = (name, art, drummer) => h('button.keeper', { role: 'switch', 'aria-label': name, onclick: () => pick(!(prefs.click && prefs.drummer === drummer), drummer) }, art, h('b', {}, name), h('span.slider', { 'aria-hidden': 'true' }, h('i')));
  const metronome = keeper('Metronome', metronomeArt(), false), drums = keeper('Drummer', drumArt(), true);
  // Each choice is drawn as its beats: one bar to count you in, then a bar that clicks or stays dark.
  const way = (all, label) => h('button', { onclick: () => pick(true, false, all) }, h('span.beats', { 'aria-hidden': 'true' }, [1, 2].map(bar => h('span', {}, [1, 2, 3, 4].map(() => h(bar === 1 || all ? 'i.lit' : 'i'))))), label);
  const ways = [way(true, 'All the way'), way(false, 'Count-in only')], feels = Object.entries(GROOVES).map(([feel, g]) => h('button', { 'data-feel': feel, onclick: () => pickFeel(feel) }, h('b', {}, g.label), h('small')));
  const clicks = h('div.ways', { role: 'group', 'aria-label': 'When it clicks' }, ways), plays = h('div.ways', { role: 'group', 'aria-label': 'What the drummer plays' }, feels), drawer = h('div.drawer', {}, clicks);
  const tempo = h('button.bpm.nums', { onclick: () => tempoSheet(song) }), tap = h('button.tap', { onpointerdown: e => tapTempo(e, set), onclick: e => { if (!e.detail) tapTempo(e, set); } }, 'Tap');
  let saving;
  const show = showClick = () => {
    for (const [el, on] of [[metronome, prefs.click && !prefs.drummer], [drums, prefs.click && prefs.drummer]]) { el.classList.toggle('swinging', on); el.setAttribute('aria-checked', String(on)); el.style.setProperty('--beat', `${60 / clickTempo(song)}s`); }
    if (prefs.click) drawer.replaceChildren(prefs.drummer ? plays : clicks);
    drawer.classList.toggle('open', prefs.click);
    drawer.inert = !prefs.click;
    ways.forEach((button, i) => button.setAttribute('aria-pressed', String(prefs.keepGoing === !i)));
    for (const button of feels) {
      const { feel } = button.dataset, on = feel === feelOf(song), playing = on && preview?.feel === feel;
      button.setAttribute('aria-pressed', String(on));
      button.lastChild.textContent = playing ? 'Tap to stop' : on ? 'Tap to hear' : GROOVES[feel].about;
    }
    tempo.textContent = `${clickTempo(song)} BPM`;
    tempo.setAttribute('aria-label', `${clickTempo(song)} BPM. Tempo and beats`);
  };
  function set(bpm) {
    song.bpm = Math.min(240, Math.max(40, Math.round(bpm)));
    show();
    clearTimeout(saving);
    saving = setTimeout(() => { if (findSong(song.id)) saveSong(song); if (preview) hearFeel(song, preview.feel); const take = findTake(state.take); if (onlyDrums(take) && state.song === song.id && drumBpm(song, take, take) !== song.bpm) layDrums(song, { bpm: song.bpm }); }, 300);
  }
  // One at a time, or hold it down to run.
  const nudge = (by, label, sign) => {
    let wait, run;
    const stop = () => { clearTimeout(wait); clearInterval(run); }, go = () => set(clickTempo(song) + by);
    return h('button.nudge', { 'aria-label': label, onclick: e => { if (!e.detail) go(); }, oncontextmenu: e => e.preventDefault(),
      onpointerdown: e => { e.target.setPointerCapture(e.pointerId); go(); wait = setTimeout(() => { run = setInterval(go, 70); }, 400); }, onpointerup: stop, onpointercancel: stop }, sign);
  };
  // An arrow folds the switches away. The lamp on the machine still says which one is on.
  const fold = h('button.fold', { onclick: () => { prefs.folded = !prefs.folded; savePrefs(); stopPreview(); folding(); } }, icon('M6 15l6-6 6 6')), body = h('div.timekeeping');
  const folding = () => { body.classList.toggle('folded', !!prefs.folded); body.inert = !!prefs.folded; fold.classList.toggle('folded', !!prefs.folded); fold.setAttribute('aria-expanded', String(!prefs.folded)); fold.setAttribute('aria-label', `${prefs.folded ? 'Show' : 'Hide'} the metronome and drummer`); };
  const strip = h('div.tempo', { role: 'group', 'aria-label': 'Tempo' }, nudge(-1, 'Slower', '−'), tempo, nudge(1, 'Faster', '+'), tap, fold);
  function pick(on, drummer, all = prefs.keepGoing) {
    stopPreview();
    if (on && drummer) { toast('The drummer plays along while you record. Wear headphones.'); loadKit().catch(console.error); }
    else if (on && all && !(prefs.click && !prefs.drummer && prefs.keepGoing)) toast('Clicks all the way through. Wear headphones.');
    Object.assign(prefs, { click: on, drummer, keepGoing: all });
    savePrefs();
    show();
    showDrums();
    document.querySelector('.lamp')?.remove();
    if (prefs.click) document.querySelector('.machine.face').append(clickLamp());
  }
  function pickFeel(feel) {
    if (preview?.feel === feel) return stopPreview();
    const take = findTake(state.take), had = take && drumsOf(take);
    if (!suits(take, feel)) return;
    chooseFeel(song, take, feel);
    hearFeel(song, feel);
    show();
    // Drums that are there already are played again the new way.
    if (had && (had.drums !== feel || isOlder(had))) layDrums(song, { feel, ...(onlyDrums(take) && { bpm: song.bpm }) }); else if (!had) document.querySelector('.lane.drums .kit span')?.firstChild.replaceWith(GROOVES[feel].label);
  }
  show();
  body.append(h('div', {}, h('div.keepers', { role: 'group', 'aria-label': 'Keeping time' }, metronome, drums), drawer));
  folding();
  return [strip, body];
}
function chooseFeel(song, take, feel) {
  const was = GROOVES[feelOf(song)], next = GROOVES[feel];
  // Each comes at the tempo it sounds best at, unless you have set your own or played to it. Yours can't carry over to another count of beats.
  if (!(take?.clicked && !onlyDrums(take)) && (!song.bpm || song.bpm === was.bpm || (song.beats || 4) !== next.beats)) song.bpm = next.bpm;
  Object.assign(song, { groove: feel, beats: next.beats });
  saveSong(song);
}
// What the drummer plays in this session: what was picked, or else the first that fits its beats.
function feelOf(song) {
  const fits = feel => GROOVES[feel]?.beats === (song?.beats || prefs.beats);
  return fits(song?.groove) ? song.groove : Object.keys(GROOVES).find(fits) || 'folk';
}
// Four bars of it, to see whether it suits.
let preview = null;
function stopPreview() { const was = preview; preview = null; was?.stop(); }
async function hearFeel(song, feel) {
  stopPreview();
  player?.audio.pause();
  const context = openPlayer(), beat = 60 / clickTempo(song), { beats } = GROOVES[feel];
  let timer, end;
  const mine = preview = { feel, stop() { clearInterval(timer); clearTimeout(end); context.close().catch(() => {}); showClick(); } };
  try {
    const drummer = new Drummer(context, context.destination, await loadKit());
    if (preview !== mine) return;
    await context.resume();
    if (preview !== mine) return;
    const start = context.currentTime + 0.12, over = 4 * beats * beat, go = () => drummer.play(feel, start, beat, Math.min(context.currentTime + 0.8, start + over - 0.15 * beat));
    go();
    timer = setInterval(go, 100);
    end = setTimeout(() => { if (preview === mine) stopPreview(); }, (over + 0.9) * 1000);
  } catch (error) {
    console.error(error);
    if (preview !== mine) return;
    stopPreview();
    toast('The drums need the internet the first time. Try again when you’re online.');
  }
}
const isDrums = channel => !!channel.drums && Object.hasOwn(GROOVES, channel.drums), drumsOf = take => tracksOf(take).get(0);
const onlyDrums = take => !!take && isDrums(take) && !layersOf(take).length;
// Just as the drummer played them, so they can carry on past the end. Not so once they have been cut or moved.
const asPlayed = channel => channel.beat?.sound === soundId(channel) && !channel.offset;
// Played before the groove was changed for a better one. What is there stays as it was until something is done to it.
const isOlder = channel => channel.beat?.edition !== EDITION;
const drumBpm = (song, take, channel) => channel?.beat?.bpm || take?.clicked && take.bpm || clickTempo(song);
// Everything but the drums, which may run on past the end of it.
const songLength = take => Math.max(0, ...[...tracksOf(take)].filter(([n]) => n).map(([, c]) => (c.offset || 0) + c.duration));
// Plays the drums onto their own track, in place of any that are there.
async function addDrums(take, { feel, bpm }, seconds) {
  const rate = take.sampleRate, samples = toInt16(await drumTrack(feel, bpm, seconds, rate)), id = crypto.randomUUID(), had = drumsOf(take);
  for (let at = 0, n = 0; at < samples.length; at += rate, n++) await db.putAudio(id, n, samples.slice(at, at + rate).buffer);
  const sound = { drums: feel, beat: { sound: id, bpm, edition: EDITION }, offset: 0, duration: samples.length / rate, sampleRate: rate, made: Date.now(), raised: undefined, peaks: peaksOf(samples, rate) };
  if (had) { const old = soundId(had); Object.assign(had, sound, { kin: [...(had.kin || []), old] }, had === take ? { sound: id } : { id }); binned([old]); }
  else take.layers = [...layersOf(take), { id, name: 'Drums', track: 0, volume: 0.8, ...sound }];
}
// Track 1 is the take itself, so when something else is to be there it is moved in, with everything that was set on it.
function moveUp(take, channel) {
  const { name, others = [], volume, pan, fx, muted, cleaned, words, heard, drums, beat, kin } = channel;
  Object.assign(take, soundOf(channel), { id: take.id, sound: soundId(channel), others, volume, pan, fx, muted, cleaned, drums, beat, kin, channelName: /^Track \d+$/.test(name) ? '' : name }, words && { words }, heard && { heard });
  take.layers = layersOf(take).filter(l => l !== channel);
}
// Once something is recorded over drums that were alone, it becomes the take and the drums go beneath it. Gives back whether it did.
function settleDrums(take) {
  const first = isDrums(take) && [...tracksOf(take)].find(([n]) => n)?.[1];
  if (!first) return false;
  const { volume, pan, fx, muted, drums, beat, kin, others = [] } = take, under = { ...soundOf(take), name: 'Drums', track: 0, volume, pan, fx, muted, drums, beat, kin, others };
  moveUp(take, first);
  take.layers = [...take.layers, under];
  return true;
}
// Lays drums down, or plays the ones that are there again. bars: how many, 'song' for as long as what is recorded, or nothing for as many as before.
let laying = false;
async function layDrums(song, { bars, feel, bpm } = {}) {
  if (active || laying) return;
  const before = findTake(state.take), had = before && drumsOf(before), alone = !before || onlyDrums(before);
  feel ||= had?.drums || feelOf(song); bpm ||= drumBpm(song, before, had);
  const bar = GROOVES[feel].beats * 60 / bpm, old = had && { bar: GROOVES[had.drums].beats * 60 / drumBpm(song, before, had) };
  const seconds = bars === 'song' ? songLength(before) : bars ? bars * bar : alone ? Math.round(had.duration / old.bar) * bar : had.duration;
  const slow = setTimeout(() => toast('Getting the drummer…'), 500);
  laying = true;
  try {
    const take = before || newTake(song.id, { channelName: 'Drums', volume: 0.8 });
    if (before) { await loadKit(); if (active || !state.takes.includes(before)) return; await addDrums(take, { feel, bpm }, seconds); }
    else {
      await addDrums(take, { feel, bpm }, seconds);
      moveUp(take, take.layers[0]);
    }
    if (alone) Object.assign(take, { bpm, beats: GROOVES[feel].beats, clicked: true });
    await db.put('takes', take);
    if (before) remember(take, had ? 'the change to the drums' : 'the drums');
    else { state.takes.push(take); steps.push({ added: take, was: state.take, what: 'the drums' }); undone = []; }
    Object.assign(song, { groove: feel, beats: GROOVES[feel].beats }); if (alone) song.bpm = bpm;
    saveSong(song);
    if (state.song !== song.id || active) return;
    if (!before) state.take = take.id; else if (state.take === take.id) player?.load();
    render();
    document.querySelector('.toast')?.remove();
    if (!had && !alone && !before.clicked) toast('The drums can drift from a track that wasn’t played to a beat. Tap Undo to take them off.');
  } catch (error) { console.error(error); toast('The drums need the internet the first time. Try again when you’re online.'); }
  finally { laying = false; clearTimeout(slow); }
}
// Another groove has to count the same as what was played to the last one.
function suits(take, feel) {
  const had = take && drumsOf(take), now = had ? GROOVES[had.drums].beats : take?.clicked && take.beats, next = GROOVES[feel];
  if (!take || onlyDrums(take) || !now || now === next.beats) return true;
  toast(`${next.label} counts in ${next.beats}, and what you’ve recorded counts in ${now}. It wouldn’t fit.`);
  return false;
}
async function dropDrums(take) {
  const had = drumsOf(take);
  if (had === take) return deleteTake(take, 'Drums');
  take.layers = layersOf(take).filter(l => l !== had);
  player?.solo.delete(had);
  binned([had.id, ...(had.others || []).map(o => o.id)]);
  try { await db.put('takes', take); remember(take, 'deleting the drums'); } catch (error) { failed(error); }
  player?.load();
  render();
  undoBar('Deleted the drums.', undo);
}
// The drummer's own track, in gold beneath the rest. It is there while the drummer is on, and for as long as there are drums on it.
let showDrums = () => {};
// The S next to M: only the tracks with theirs lit are heard. The rest of the lanes dim, as they do when muted.
const isHeard = channel => player?.solo.size ? player.solo.has(channel) : !channel.muted;
function showHeard() { for (const b of document.querySelectorAll('.alone')) { b.setAttribute('aria-pressed', String(!!player?.solo.has(b.channel))); b.closest('.lane').classList.toggle('silent', !isHeard(b.channel)); } }
function soloButton(take, channel, name) {
  const el = h('button.hush.alone', { 'aria-label': `Solo ${name}`, 'aria-pressed': String(!!player?.solo.has(channel)), onclick: () => { if (!player.solo.delete(channel)) player.solo.add(channel); showHeard(); player.load(); } }, 'S');
  el.channel = channel;
  return el;
}
function drumLane(song, take, channel, laid) {
  const feel = channel?.drums || feelOf(song), canvas = channel && h('canvas', { 'aria-hidden': 'true' }), count = channel && barsIn(feel, drumBpm(song, take, channel), channel.duration);
  const which = h('button.kit', { 'aria-label': `Drums, ${GROOVES[feel].label}. Change the groove`, 'aria-haspopup': 'menu', onclick: () => dropDown(which, Object.entries(GROOVES).map(([id, g]) => [id, g.label, g.about]), feel, next => {
    if (next === feel && !(channel && isOlder(channel)) || !suits(take, next)) return;
    if (channel) return layDrums(song, { feel: next, ...(onlyDrums(take) && GROOVES[next].beats !== GROOVES[feel].beats && { bpm: GROOVES[next].bpm }) });
    chooseFeel(song, take, next);
    render();
  }) }, drumArt(), h('span', {}, h('b', {}, 'Drums'), h('small', {}, GROOVES[feel].label, h('i', {}, '▾'))));
  const fill = from => dropDown(from, [...(take && songLength(take) ? [['song', 'The whole song', 'As long as what you’ve recorded']] : []), ...[4, 8, 16, 32].map(n => [n, `${n} bars`, precise(n * GROOVES[feel].beats * 60 / drumBpm(song, take, channel)).replace(/\.\d$/, '')])], count, bars => layDrums(song, { bars }));
  const bars = h('button.which.many', { 'aria-label': channel ? `${count} bars. Change` : 'Fill bars', 'aria-haspopup': 'menu', onclick: () => fill(bars) }, h('small', {}, 'Bars'), h('span', {}, channel ? String(count) : '+', channel && h('i', {}, '▾')));
  const mute = channel && h('button.hush', { 'aria-label': 'Mute the drums', 'aria-pressed': String(!!channel.muted), onclick: () => { channel.muted = !channel.muted; mute.setAttribute('aria-pressed', String(channel.muted)); showHeard(); mixChanged(take); } }, 'M');
  const row = h(`div.lane.drums${channel && !isHeard(channel) ? '.silent' : ''}`, { role: 'group', 'aria-label': 'Drums' }, which, bars,
    channel ? h('div.tape', {}, canvas) : h('button.tape.blank', { onclick: () => fill(bars) }, 'Plays along. Tap to fill bars'),
    channel && h('button.cut', { 'aria-label': 'Delete the drums', onclick: () => dropDrums(take) }, icon(BIN)), mute, channel && soloButton(take, channel, 'the drums'));
  row.mark = () => {};
  if (channel) row.paint = laid(canvas, channel, '#ffc44d');
  showDrums = () => { row.hidden = !song || !channel && !(prefs.click && prefs.drummer); };
  showDrums();
  return row;
}
// A small dial. Drag it to turn it, or tap its left or right side for one step. Two quick taps put it back to where it began. Its name gives way to the setting once it is turned, and tapping that puts it back.
// named: its name comes back once it has been let be, and stays lit while it is turned from where it began.
// turn(value) runs as it moves, and settle(value) once it has stopped.
function dial(label, value, { min, max, step, home, format, turn, settle, always, named }) {
  let drag = null, wait, rest, tappedAt = -1e9;
  const knob = h('div.knob', { role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max }, h('i'));
  const back = h('button.reading.nums', { onclick: () => set(home) });
  const show = turning => {
    knob.firstChild.style.rotate = `${((value - min) / (max - min) - 0.5) * 270}deg`;
    knob.setAttribute('aria-valuenow', value);
    knob.setAttribute('aria-valuetext', format(value));
    back.textContent = value === home && !always || named && !turning ? label : format(value);
    back.setAttribute('aria-label', `${label}, ${format(value)}${value === home ? '' : '. Put back to normal'}`);
    back.classList.toggle('on', value !== home);
  };
  const set = to => {
    to = Math.min(max, Math.max(min, +(Math.round(to / step) * step).toFixed(4)));
    if (to === value) return;
    value = to;
    show(true);
    if (named) { clearTimeout(rest); rest = setTimeout(show, 1500); }
    turn?.(value);
    clearTimeout(wait);
    if (settle) wait = setTimeout(() => settle(value), 250);
  };
  knob.addEventListener('pointerdown', e => { knob.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, from: value, moved: false, calm: !justScrolled(), swiped: !!knob.closest('.lanes') }; });
  knob.addEventListener('pointermove', e => {
    if (!drag) return;
    const across = e.clientX - drag.x, up = drag.y - e.clientY, by = drag.swiped ? up : across + up;
    // Among the channels of the mixer, a slide to the side moves along to the next ones.
    if (!drag.moved && Math.hypot(across, up) > 7) { if (drag.swiped && Math.abs(across) > Math.abs(up)) { drag = null; return; } drag.moved = true; drag.shy = by; }
    if (drag.moved) set(drag.from + (by - drag.shy) / 150 * (max - min));
  });
  knob.addEventListener('pointerup', e => {
    if (drag?.moved) tappedAt = -1e9;
    else if (drag?.calm && e.timeStamp - tappedAt < 350) { tappedAt = -1e9; set(home); }
    else if (drag?.calm) tappedAt = e.timeStamp;
    if (drag && !drag.moved && drag.calm && !drag.swiped && tappedAt > 0) { const box = knob.getBoundingClientRect(); set(value + (e.clientX < box.left + box.width / 2 ? -step : step)); }
    drag = null;
  });
  knob.addEventListener('pointercancel', () => { drag = null; });
  knob.addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (by) { e.preventDefault(); set(value + by * step); } });
  show();
  return h('div.dial', {}, knob, back);
}

// ---- Song ----

// onChord(index, n, button) is told which chord of which line was tapped, and onWords(index) which line.
// unsure(name) says whether a chord's root is only a guess, which gives it an arrow.
function lyricSheet(source, { onChord, onWords, unsure } = {}) {
  return h('div.sheet', {}, parseLyrics(source).map((line, index) => {
    let n = -1;
    if (line.blank) return h('br');
    if (line.heading) return h('h3', {}, line.heading);
    const chords = line.segments.some(s => s.chord);
    return h('p', { 'data-line': index, ...(onWords && { onclick: () => onWords(index) }) }, line.segments.flatMap(({ chord, text }) => (text.match(/\S*\s*/g).filter(Boolean).length ? text.match(/\S*\s*/g).filter(Boolean) : [' '])
      .map((word, i) => h('span.word', {}, chords && (i === 0 && chord ? chordMark(chord, index, ++n, onChord, unsure?.(chord)) : h('b')), word))));
  }));
}
const chordMark = (chord, index, n, tap, unsure) => tap ? h('b', { role: 'button', tabIndex: 0, 'aria-label': `${chord}. ${unsure ? 'See what else it could be' : 'Change this chord'}`, onclick: e => { e.stopPropagation(); tap(index, n, e.currentTarget); }, onkeydown: e => { if (e.key === 'Enter') tap(index, n, e.currentTarget); } }, chord, unsure && h('i.maybe', { 'aria-hidden': 'true' }, '▾'), ' ') : h('b', {}, chord + (unsure ? ' ▾ ' : ' '));

// ---- Lyrics that follow the recording ----

// Lights up the line being sung, a word at a time, and keeps it in view. saved may still be growing. now() gives the time, or null while nothing plays. scroller: what scrolls.
let touched = 0;
for (const type of ['touchmove', 'wheel']) addEventListener(type, () => { touched = performance.now(); }, { passive: true });
function follower(sheetEl, lyrics, saved, now) {
  const rows = sungRows(lyrics), els = rows.map(r => sheetEl.querySelector(`[data-line="${r.index}"]`));
  // A chord can split a word in two, and both halves light up together.
  const spoken = els.map(el => { let n = -1, fresh = true; return [...el?.querySelectorAll('.word') || []].map(span => { const text = span.lastChild.textContent; if (text.trim() && fresh) n++; fresh = /\s$/.test(text) || (fresh && !text.trim()); return { span, n }; }); });
  // The chord being played is the last one that was reached. One after the last word waits until that is over.
  const marks = spoken.map(line => line.flatMap(({ span, n }) => { const chord = span.querySelector('b')?.textContent.trim(); return chord ? [{ span, n, late: !span.lastChild.textContent.trim() }] : []; }));
  let sounding = null;
  const paint = (row, word) => spoken[row]?.forEach(({ span, n }) => { span.classList.toggle('sung', n >= 0 && n <= word); span.classList.toggle('singing', n >= 0 && n === word); });
  let lit = -1, said = -1, times, words, known;
  return () => {
    const mark = `${saved.length} ${saved.at(-1)?.time}`;
    if (mark !== known) { known = mark; times = timesFor(rows, saved); words = wordsFor(rows, saved); }
    const time = now(), at = time === null ? -1 : rowAt(times, time), word = at < 0 ? -1 : words[at].findLastIndex(t => t <= time);
    sheetEl.classList.toggle('following', at >= 0);
    const chord = at < 0 ? null : marks[at].findLast(c => c.n <= word && (!c.late || time > words[at][Math.max(0, c.n)] + 0.7))?.span ?? (at === lit ? null : sounding);
    if (chord && chord !== sounding || at < 0) { sounding?.classList.remove('sounding'); (sounding = chord)?.classList.add('sounding'); }
    if (at !== lit || word !== said) { if (at !== lit) paint(lit, -1); paint(at, said = word); }
    if (at === lit) return;
    els[lit]?.classList.remove('now');
    els[lit = at]?.classList.add('now');
    // Someone who is looking elsewhere on the page is left alone for a while.
    if (at >= 0 && performance.now() - touched > 3000) els[at].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
}
// The same for chords that stand on their own.
function chordFollower(sheetEl, times) {
  const marks = [...sheetEl.querySelectorAll('.word')].filter(w => w.querySelector('b')?.textContent.trim());
  let lit = -1;
  return () => {
    // Once some were added or taken out, nobody knows which is which.
    if (marks.length !== times.length || !player) return;
    const at = player.time > 0 || !player.audio.paused ? times.findLastIndex(t => t <= player.time + 0.05) : -1;
    if (at === lit) return;
    marks[lit]?.classList.remove('sounding');
    marks[lit = at]?.classList.add('sounding');
    if (at >= 0 && performance.now() - touched > 3000) marks[at].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
}
// Timing the lines while the recording plays, either by a tap as each one starts, or by singing along and being listened to.
// { take, rows, times, sing }, where sing is what listens, if anything does.
let tapping = null;
const endTiming = () => { tapping?.sing?.abandon(); tapping = null; };
const HAND = 0.12;
function startTapping(song, take, singing = false) {
  const rows = sungRows(song.lyrics);
  document.querySelector('.toast')?.remove();
  tapping = { take, rows, times: [] };
  player.setLoop(null);
  player.seek(0);
  player.audio.play().catch(() => {});
  if (singing) {
    const at = player;
    tapping.sing = writeAlong({ get seconds() { return at.time; } }, text => { const el = document.querySelector('.singing b'); if (el) el.textContent = text; }, problem => {
      if (!tapping?.sing || !['unavailable', 'blocked', 'offline'].includes(problem)) return;
      player?.audio.pause();
      endTiming();
      render();
      tapInstead(song, take, 'Your phone can’t listen right now', problem === 'offline' ? 'It needs the internet to hear words.' : 'It may need permission to use the microphone, or it can’t listen while something plays.');
    });
  }
  render();
}
const tapInstead = (song, take, title, text) => ask(title, { text: `${text} Tapping along always works.`, actions: [['Tap along instead', true, 'primary']] }).then(go => { if (go && player?.take === take) startTapping(song, take); });
// Sing along is over, so what was heard is matched to the words that are there.
async function stopSinging() {
  const { take, rows, sing } = tapping, song = findSong(take.songId);
  player?.audio.pause();
  const big = document.querySelector('.singing b');
  if (big) big.textContent = 'Matching your words…';
  const times = matchHeard(rows, await sing.stop());
  if (tapping?.sing !== sing) return;
  endTiming();
  if (times) {
    take.times = times;
    await saveTake(take);
    player?.seek(0);
    toast(times.length < rows.length ? `Timed ${times.length} of ${rows.length} lines. Press play to check, or tap along to get them all.` : 'Done. Press play, and the words will follow.');
  }
  render();
  if (!times) tapInstead(song, take, 'That didn’t match your words', 'Singing can be hard to make out, especially over a loud recording. Headphones help.');
}
const timingWays = (song, take, button) => canListen() ? dropDown(button, [['tap', 'Tap along', 'Tap as each line starts. The most exact'], ['sing', 'Sing along', 'Hands free. Your phone listens and finds each line. Headphones help. Your voice goes to Apple or Google']], null, how => startTapping(song, take, how === 'sing')) : startTapping(song, take);
async function stopTapping(keep) {
  const { take, rows, times } = tapping;
  endTiming();
  player?.audio.pause();
  if (keep && times.length) {
    take.times = times.map((time, i) => ({ text: rows[i].text, time }));
    await saveTake(take);
    player?.seek(0);
    toast(times.length < rows.length ? `Saved as far as line ${times.length}. Press play to see it.` : 'Done. Press play, and the words will follow.');
  }
  render();
}
function singBar() {
  let over = false;
  const done = () => { if (!over) { over = true; stopSinging(); } };
  drawFollow = () => { if (tapping?.sing && player?.audio.ended) done(); };
  return h('div.tapbar', {}, h('div.tapline.singing', { role: 'status' }, h('span', {}, 'Sing along with your recording'), h('b', {}, 'Listening…')), h('div.row', {}, h('button', { onclick: () => stopTapping(false) }, 'Cancel'), h('button.accent', { onclick: done }, 'Done')));
}
function tapBar() {
  if (tapping.sing) return singBar();
  // The words light up as each line is tapped in, just as they will when it is played back.
  const live = [], sync = () => live.splice(0, live.length, ...tapping.times.map((time, i) => ({ text: tapping.rows[i].text, time })));
  let light = null;
  const next = h('b'), count = h('span'), back = h('button.accent', { onclick: () => {
    const was = tapping.times.pop();
    sync();
    if (was !== undefined) player.seek(was - 3);
    player.audio.play().catch(() => {});
    show();
  } }, 'Back one');
  const show = () => {
    const { rows, times } = tapping;
    next.textContent = rows[times.length].text;
    count.textContent = `Tap when you hear line ${times.length + 1} of ${rows.length}`;
    back.disabled = !times.length;
    // Before the first tap there is nothing to light up, so the first line is only brought into view.
    if (!times.length) document.querySelector(`.sheet [data-line="${rows[0].index}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const mark = () => {
    if (!tapping) return;
    // Paused, so this tap only sets it going again.
    if (player.audio.paused) { player.audio.play().catch(() => {}); return; }
    // A finger lands a moment after the ear.
    tapping.times.push(Math.max(0, player.time - HAND, (tapping.times.at(-1) ?? -1) + 0.05));
    sync();
    navigator.vibrate?.(8);
    if (tapping.times.length === tapping.rows.length) stopTapping(true); else show();
  };
  const big = h('button.primary.tapline', { onpointerdown: e => { e.preventDefault(); mark(); }, onclick: e => { if (!e.detail) mark(); } }, count, next);
  // The recording is over, so there is nothing left to tap to.
  drawFollow = () => {
    if (tapping && player?.audio.ended) return void stopTapping(true);
    const sheetEl = tapping && big.isConnected && document.querySelector('.panel .sheet');
    if (sheetEl) (light ||= follower(sheetEl, findSong(tapping.take.songId).lyrics, live, () => player?.time ?? null))();
  };
  requestAnimationFrame(() => { if (tapping && big.isConnected) show(); });
  return h('div.tapbar', {}, big, h('div.row', {}, h('button', { onclick: () => stopTapping(false) }, 'Cancel'), back, h('button.accent', { onclick: () => stopTapping(true) }, 'Save')));
}

// ---- Chords heard in the recording ----

const spelling = song => { const key = shiftKey(song.key, -(song.capo || 0)); return !!key && prefersFlats(key); };
const spellChords = (chords, song) => {
  const flats = spelling(song), down = n => n === null ? null : n - (song.capo || 0), say = c => chordName({ root: down(c.root), kind: c.kind, bass: down(c.bass) }, flats);
  return chords.map(c => ({ time: c.time, name: say(c), others: c.others.map(say) }));
};
// What each chord might have been instead, as { name: [other, …] }, the likeliest first.
function otherNames(heard, flats) {
  const maybe = {};
  for (const { name } of heard) {
    if (maybe[name]) continue;
    const votes = new Map();
    for (const c of heard) if (c.name === name) c.others.forEach((o, i) => votes.set(o, (votes.get(o) || 0) + 6 - i));
    maybe[name] = [...new Set([...sameNotes(name, flats), ...[...votes].sort((a, b) => b[1] - a[1]).map(([o]) => o)])].filter(o => o !== name).slice(0, 7);
  }
  return maybe;
}
// With the trained recognizer, or if that can't be fetched or won't run, the one that is built in.
async function hearChords(samples, sampleRate, key, bass) {
  try {
    const ready = await slowed(samples, sampleRate, CHORD_RATE), worker = new Worker('chord-worker.js', { type: 'module' });
    try {
      return await new Promise((resolve, reject) => {
        worker.onerror = e => reject(new Error(e.message || 'The chord listener could not start'));
        worker.onmessage = ({ data }) => { if (data.fetching) toast('Getting the chord listener, about 17 MB. This is only the first time…'); else if (data.error) reject(new Error(data.error)); else resolve(data); };
        worker.postMessage({ samples: ready, bass }, [ready.buffer]);
      });
    } finally { worker.terminate(); }
  } catch (error) { console.warn(error); return { ...await hearPlainly(samples, sampleRate, key, bass), plain: true }; }
}
function hearPlainly(samples, sampleRate, key, bass) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('listen-worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => { worker.terminate(); resolve(data); };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message || 'Could not listen')); };
    worker.postMessage({ samples, sampleRate, key, bass, chords: true }, [samples.buffer, ...(bass ? [bass.samples.buffer] : [])]);
  });
}
// A bass says what the root of each chord is, so if there is a track of it, it is listened to as well.
const bassTrack = (take, channel) => [...tracksOf(take).values()].find(c => c !== channel && /\bbass\b/i.test(channelName(take, c)));
// Gives back { chords: [{ time, name }], shaky, maybe, rooted }, timed from where that sound begins, or null after saying what went wrong.
async function listenChords(song, take, channel) {
  player?.audio.pause();
  const bass = bassTrack(take, channel);
  toast(bass ? `Listening for chords, with “${channelName(take, bass)}” for the roots…` : 'Listening for chords…');
  let found;
  try { found = await hearChords(await samplesOf(channel), channel.sampleRate, song.key, bass && { samples: await samplesOf(bass), sampleRate: bass.sampleRate, later: (bass.offset || 0) - (channel.offset || 0) }); } catch (error) { console.error(error); toast('That track couldn’t be listened to. Try again.'); return null; }
  document.querySelector('.toast')?.remove();
  if (!found.chords.length || found.sure < (found.plain ? 0.6 : 0.5)) { ask('No clear chords there', { text: 'Songreel couldn’t pick chords out of that track. It works best on a guitar or piano with no singing on it.', actions: [] }); return null; }
  if (findSong(song.id) !== song || state.song !== song.id || active) return null;
  const chords = spellChords(found.chords, song);
  return { chords: chords.map(({ time, name }) => ({ time, name })), shaky: found.sure < (found.plain ? 0.74 : 0.85), plain: !!found.plain, maybe: otherNames(chords, spelling(song)), rooted: !!bass };
}
const hasChords = song => parseLyrics(song.lyrics).some(l => l.segments?.some(s => s.chord));
function withChords(song, take, channel, chords) {
  const rows = sungRows(song.lyrics);
  return placeChords(song.lyrics, rows, timesFor(rows, take.times), chords.map(c => ({ ...c, time: c.time + (channel.offset || 0) })), fullLength(take));
}
// Shows the chords above the words before they are used.
function placeHeard(song, take, channel, { chords, shaky, maybe, rooted }) {
  const had = hasChords(song), bass = rooted, made = withChords(song, take, channel, chords), unsure = name => !bass && !!maybe[name]?.length;
  const use = e => {
    const was = { lyrics: song.lyrics, maybe: song.maybe, rooted: song.rooted };
    Object.assign(song, { lyrics: made, maybe, rooted: !!bass });
    saveLyrics(song);
    e.target.closest('dialog').close();
    render();
    undoBar(bass ? 'Chords added. Tap one to change it.' : 'Chords added. Tap an arrow to see what else it could be.', () => { Object.assign(song, was); saveLyrics(song); render(); });
  };
  sheet('Smart Chords', () => [h('p.soft', {}, `${had ? 'These would take the place of the chords on your timed lines. ' : ''}${shaky ? 'Some of these are guesses, so give them a listen.' : 'Play along and check them.'} Once they’re in, tap any chord to change it.`),
    h('p.soft', {}, bass ? 'The roots came from your bass track.' : 'An arrow means the root is a best guess: the same notes can be Am7 or C6. To settle it, add a bass track, name it Bass, and run Smart Chords again.'), lyricSheet(made, { unsure }),
    h('button.primary.another', { onclick: use }, 'Use these chords')], null, 'Not now');
}
// The words and chords on one page, ready to print or send. Chords that were found on a track but not used yet go in by themselves.
function leadSheet(song, take) {
  player?.audio.pause();
  const channel = take && !hasChords(song) && isTimed(song, take) && [...tracksOf(take).values()].find(c => chordsOn(song, c));
  if (channel) {
    const { chords, maybe, rooted } = keptChords(song, channel);
    Object.assign(song, { lyrics: withChords(song, take, channel, chords), maybe, rooted });
    saveLyrics(song);
    render();
  }
  sheet('Share your chart', () => [h('div.leadsheet', {}, h('h3.serif', {}, song.title), facts(song) && h('p.soft', {}, facts(song)), lyricSheet(song.lyrics)),
    !hasChords(song) && h('p.soft', {}, 'No chords yet. Pick your guitar or piano track and tap Smart Chords.'),
    h('button.primary.another', { onclick: () => { try { share(new File([chartPDF(song, { chords: true })], `${fileName(song.title)}.pdf`, { type: 'application/pdf' })); } catch (error) { console.error(error); toast('The PDF couldn’t be made. Try sending it as a message.'); } } }, 'Share as a PDF'),
    h('button.accent', { onclick: () => shareText(song.title, chartText(song, { chords: true })) }, 'Send as a message')]);
}
// A message with a way back.
function undoBar(message, back) { toast(message); document.querySelector('.toast').append(h('button', { onclick: () => { document.querySelector('.toast')?.remove(); back(); } }, 'Undo')); }
function chordMenu(song, index, n, button) {
  const now = takeApart(song.lyrics.split('\n')[index]).chords[n]?.name;
  const change = to => { dialog.close(); const was = song.lyrics; song.lyrics = changeChord(was, index, n, to); if (song.lyrics !== was) { saveLyrics(song); render(); } };
  const field = h('input', { type: 'text', value: now, maxLength: 16, 'aria-label': 'Chord', autocapitalize: 'characters', autocomplete: 'off', enterKeyHint: 'done', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); typed(); } } });
  const typed = () => { const name = field.value.trim(); if (!parseChord(name)) { toast('That isn’t a chord. Try Am, G7 or D/F#.'); return; } change({ name }); };
  const root = /^[A-G][#b♯♭]?/.exec(now)?.[0] || 'C', kinds = ['', 'm', '7', 'm7', 'maj7', 'sus4', 'add9', '9'].map(k => root + k), could = couldBe(song, now);
  const common = commonChords(shiftKey(song.key, -(song.capo || 0)) || { tonic: 0, minor: false }), pick = name => h('button', { 'aria-pressed': String(name === now), onclick: () => change({ name }) }, name);
  const dialog = dropFrom(button, h('div.naming.chordmenu', {}, could.length > 0 && [h('p.soft', {}, 'Could also be'), h('div.parts', {}, could.map(pick)), h('p.soft', {}, 'Or change it to')],
    h('div.parts', {}, [...new Set([...kinds, ...common])].filter(name => !could.includes(name)).map(pick)),
    h('button.accent.allchords', { onclick: () => { dialog.close(); allChords(song, now, name => change({ name })); } }, 'All chords…'),
    h('div.row.chordtype', {}, field, h('button.accent', { onclick: typed }, 'Set')),
    h('div.parts', {}, h('button', { onclick: () => change({ by: -1 }) }, '◀ Word before'), h('button', { onclick: () => change({ by: 1 }) }, 'Word after ▶'), h('button.danger', { onclick: () => change(null) }, 'Remove'))));
}
const couldBe = (song, name) => name ? [...new Set([...(song.maybe?.[name] || []), ...sameNotes(name, spelling(song))])].filter(o => o !== name) : [];
// Every chord there is: a root, a kind, and another note in the bass. done(name) is told which was settled on.
let chordSound = null;
function playChord(name, capo) {
  const keys = voicing(name);
  if (!keys) return;
  chordSound ||= { context: openPlayer(), notes: new Map(), now: null };
  const { context, notes } = chordSound, rate = 22050, out = context.createGain(), at = context.currentTime + 0.03;
  context.resume();
  chordSound.now?.gain.setTargetAtTime(0, context.currentTime, 0.03);
  chordSound.now = out;
  out.gain.value = 0.8 / Math.sqrt(keys.length);
  out.connect(context.destination);
  keys.forEach((key, i) => {
    const midi = key + capo;
    if (!notes.has(midi)) { const sound = strike('piano', midi, rate).subarray(0, rate * 3), buffer = context.createBuffer(1, sound.length, rate); buffer.copyToChannel(sound, 0); notes.set(midi, buffer); }
    const source = context.createBufferSource(), fade = context.createGain();
    source.buffer = notes.get(midi);
    fade.gain.setTargetAtTime(0, at + 1.8, 0.35);
    source.connect(fade).connect(out);
    source.start(at + i * 0.025);
  });
}
function allChords(song, name, done) {
  player?.audio.pause();
  const flats = spelling(song), c = parseChord(name || '') || { root: shiftKey(song.key, -(song.capo || 0))?.tonic ?? 0, quality: '', bass: null };
  let root = c.root, kind = plainKind(c.quality), bass = c.bass, could = couldBe(song, name);
  const spelled = () => chordName({ root, kind, bass }, flats), capo = song.capo || 0;
  const choose = (button, on, set, draw) => h('button', { 'aria-pressed': String(on), onclick: () => { set(); draw(); playChord(spelled(), capo); } }, button);
  const all = draw => {
    const notes = [...Array(12).keys()], part = (title, buttons) => [h('h2', {}, title), h('div.parts', {}, buttons)];
    return h('div.allkinds', {},
      could.length > 0 && part('Could also be', [name, ...could].map(o => choose(o, o === spelled(), () => { const p = parseChord(o); root = p.root; kind = plainKind(p.quality); bass = p.bass; }, draw))),
      part('Root', notes.map(n => choose(noteName(n, flats), n === root, () => { root = n; if (bass === n) bass = null; }, draw))),
      KINDS.map(([title, kinds]) => part(title, kinds.map(([k]) => choose(noteName(root, flats) + k, k === kind, () => { kind = k; }, draw)))),
      part('Bass note', [choose('Same as root', bass === null, () => { bass = null; }, draw), ...notes.filter(n => n !== root).map(n => choose('/' + noteName(n, flats), n === bass, () => { bass = n; }, draw))]));
  };
  sheet('All chords', draw => {
    const old = document.querySelector('.allkinds')?.scrollTop || 0, list = all(draw);
    requestAnimationFrame(() => { list.scrollTop = old; });
    return [h('div.row.chosen', {}, h('b.grow', { role: 'status' }, spelled()), h('button.accent', { onclick: () => playChord(spelled(), capo) }, 'Hear it'),
      h('button.primary', { onclick: e => { e.target.closest('dialog').close(); done(spelled()); } }, 'Use')), list];
  }, () => { chordSound?.now?.gain.setTargetAtTime(0, chordSound.context.currentTime, 0.05); }, 'Cancel');
}

// ---- Words written down while recording ----

// Dictation alongside a recording, which not every phone allows, so it is off until someone asks for it.
function writeAlong(recording, show, trouble) {
  const heard = [], wordsOf = text => text.split(/\s+/).filter(Boolean);
  let seen = [], over, problem = '';
  const ended = new Promise(r => { over = r; });
  // Words show up about half a second after they were sung.
  const note = text => { for (let n = wordsOf(text).length; seen.length < n;) seen.push(Math.max(0, recording.seconds - 0.5)); };
  const listening = listenForLyrics({ patient: true,
    onPartial: text => { note(text); if (text) show(text); },
    onLine: text => { note(text); wordsOf(text).forEach((word, i) => heard.push({ word, time: seen[i] })); seen = []; show(text); },
    onEnd: reason => { problem = reason; over(); trouble?.(reason); } });
  return { heard, get problem() { return problem; }, abandon() { listening?.abandon(); },
    async stop() { listening?.stop(); if (listening) await Promise.race([ended, new Promise(r => setTimeout(r, 1500))]); listening?.abandon(); return heard; } };
}
// Puts what was heard to use: as the lyrics if there are none yet, and otherwise as the timings of the ones there are.
function useHeard(song, take, heard) {
  if (!heard.length) return 'No words were heard this time.';
  if (!withWords(song)) {
    const lines = linesOf(heard);
    song.lyrics = lines.map(l => l.text).join('\n') + '\n';
    take.times = lines;
    saveLyrics(song);
    return 'Your words are on the chart. Check them, then press play.';
  }
  if (take.times?.length) return '';
  const times = matchHeard(sungRows(song.lyrics), heard);
  if (!times) return 'What was sung didn’t match your lyrics, so they were left alone.';
  take.times = times;
  return 'Your lyrics will follow this recording.';
}
const DEAF = 'Your phone can’t write words down while it records, so that is switched off again. Recording works as before.';
// Someone may have deleted it while the last words were still being saved.
const saveLyrics = song => { if (findSong(song.id)) saveSong(song); };
async function nameSession(song) {
  const title = await ask('Name this session', { field: UNTITLED.test(song.title) ? '' : song.title, actions: [['Save', true]] });
  if (title && title !== song.title) { song.title = title; saveSong(song); render(); }
}
const nameButton = song => UNTITLED.test(song.title) && h('button.accent', { onclick: () => nameSession(song) }, 'Name this session');
function followTools(song, take) {
  if (tapping) return null;
  const timed = take && isTimed(song, take), words = withWords(song);
  return h('div.chips.followtools', {}, h('button.option.shares', { onclick: () => leadSheet(song, take) }, 'Share chart'), take && !words && fromTrack(song, take, 'words', 'Transcribe vocals'),
    take && (timed || !words ? fromTrack(song, take, 'chords', hasChords(song) ? 'Listen for chords again' : 'Smart Chords') : h('button.option', { onclick: () => timeFirst(song, take) }, 'Smart Chords')),
    take && words && h('button.option', { onclick: e => timingWays(song, take, e.currentTarget) }, timed ? 'Time the words again' : 'Light up the words'));
}
function followSheet(song, take) {
  const rows = sungRows(song.lyrics), times = timesFor(rows, take?.times);
  const el = lyricSheet(song.lyrics, tapping ? {} : { onChord: (index, n, button) => chordMenu(song, index, n, button), unsure: name => !song.rooted && !!song.maybe?.[name]?.length,
    // Tapping a line plays from there.
    onWords: index => { const time = times[rows.findIndex(r => r.index === index)]; if (time != null && player) { touched = 0; player.seek(Math.max(0, time - 0.2)); player.audio.play().catch(() => {}); } } });
  el.classList.toggle('bare', !withWords(song));
  const played = !withWords(song) && take && heardTracks(take).find(c => chordsOn(song, c));
  if (played) drawFollow = chordFollower(el, chordsOn(song, played).map(c => c.time + (played.offset || 0)));
  else if (take?.times?.length && !tapping) drawFollow = follower(el, song.lyrics, take.times, () => player && (player.time > 0 || !player.audio.paused) ? player.time : null);
  return el;
}
// What the page is for, from a button at the top of it.
function chartHelp() {
  const step = (title, text) => h('li', {}, h('b', {}, title), h('span.soft', {}, text));
  sheet('Your chart', () => [h('p', {}, 'Your recording, written down: the words with the chords above them.'),
    h('div.sample', { 'aria-hidden': 'true' }, lyricSheet('[G]Midnight on the [Am7]radio', { unsure: name => name === 'Am7' })),
    h('ol.steps', {},
      step('Transcribe your vocals', 'Sing on a track of its own, then tap Transcribe vocals, here or under the track. The words go straight onto the chart.'),
      step('Tap Smart Chords', 'Songreel listens to your guitar or piano and puts the chords above the words.'),
      step('Press play', 'The words and chords light up and scroll as the song goes by. Tap a line to play from there.'),
      step('Fix anything', 'Tap a chord to hear it or swap it. An arrow ▾ means it’s a best guess. Tap Edit to change the words.'),
      step('Share chart', 'Send it as a PDF or a message.')),
    h('p.soft', {}, 'Typed the words yourself? Tap Light up the words, then tap as each line starts. Got a bass part? Name that track Bass, and the chords get more accurate.')]);
}
// The rhyming words are only fetched once somebody asks for a rhyme.
let rhymeList = null;
const rhymes = () => rhymeList ||= fetch('rhymes.txt').then(r => { if (!r.ok) throw new Error(`Rhymes: ${r.status}`); return r.text(); }).then(rhymer).catch(error => { rhymeList = null; throw error; });
function lyricsPanel(song, take) {
  if (tapping && tapping.take !== take) endTiming();
  const flip = h('button.accent', { onclick: () => { if (state.editing) saveLyrics(song); state.editing = !state.editing; render(); } }, state.editing ? 'Done' : 'Edit');
  fillChart(song, take);
  const write = h('button.accent', { onclick: () => { state.editing = true; render(); document.querySelector('textarea.lyrics').focus(); } }, 'Or type the words yourself');
  if (!state.editing) return [!tapping && h('div.row.roomhead', {}, h('b.grow.serif', {}, 'Your chart'), h('button.accent', { onclick: chartHelp }, 'How it works'), song.lyrics.trim() && flip), h('div.row.loose', {}, songFacts(song), nameButton(song)),
    ...(song.lyrics.trim() ? [followTools(song, take), followSheet(song, take), tapping && tapBar()] : [trackTools(song, take), write])].filter(Boolean);
  let timer;
  const box = h('textarea.lyrics', { value: song.lyrics, placeholder: '[Verse]\n[Am]Words with [F]chords in brackets', 'aria-label': 'Lyrics', autocapitalize: 'sentences',
    oninput: () => { song.lyrics = box.value; clearTimeout(timer); timer = setTimeout(() => saveLyrics(song), 300); }, onblur: () => saveLyrics(song) });
  const insert = text => { const at = box.selectionEnd; box.setRangeText(text, box.selectionStart, at, 'end'); box.dispatchEvent(new Event('input')); box.focus(); };
  // Holding on to the focus keeps the keyboard up.
  const press = (label, act) => h('button', { onpointerdown: e => e.preventDefault(), onclick: act }, label), chip = (label, text) => press(label, () => insert(text));
  const strip = h('div.chips.scroll', {}), usual = [press('Rhymes', () => rhymeWith()), ...commonChords(shiftKey(song.key, -song.capo) || { tonic: 0, minor: false }).map(c => chip(c, `[${c}]`)), h('button', { onclick: () => allChords(song, null, name => insert(`[${name}]`)) }, 'All chords…'), ...['Verse', 'Chorus', 'Bridge'].map(x => chip(x, `\n[${x}]\n`))];
  // Rhymes take the place of the chords for as long as they are wanted. They are for the word at the cursor, and tapping another word changes it.
  const fill = (...inside) => { strip.replaceChildren(...inside); strip.scrollLeft = 0; };
  let rhyming = false, tried = null, finding = 0;
  const shut = () => { rhyming = false; finding++; fill(...usual); };
  async function rhymeWith() {
    const word = wordAt(box.value, box.selectionStart), ask = ++finding;
    rhyming = true; tried = null;
    const shutter = h('button.shutrhymes', { 'aria-label': 'Close rhymes', onpointerdown: e => e.preventDefault(), onclick: shut }, '✕');
    if (!word) return fill(shutter, h('span.soft', {}, 'Write a line first, then rhyme with it.'));
    let find;
    try { find = await rhymes(); } catch (error) { console.error(error); if (ask === finding) { shut(); toast('The rhymes need the internet the first time. Try again when you’re connected.'); } return; }
    if (ask !== finding) return;
    const { exact, near } = find(word), put = w => press(w, () => useRhyme(w));
    fill(shutter, h('span.soft', {}, exact.length ? 'Rhymes with ' : near.length ? 'Nothing quite rhymes with ' : 'No rhymes for ', h('b', {}, word)), ...exact.slice(0, 60).map(put), ...(near.length ? [h('span.soft', {}, 'Nearly'), ...near.slice(0, 30).map(put)] : []));
  }
  // Tapping one after another tries each in the same place.
  function useRhyme(word) {
    if (tried && box.selectionEnd === tried.to && box.value.slice(tried.from, tried.to) === tried.text) box.setSelectionRange(tried.from, tried.to);
    const from = box.selectionStart, before = box.value.slice(0, from), line = before.slice(before.lastIndexOf('\n') + 1);
    const text = tried?.from === from && box.selectionEnd > from ? tried.text.replace(/\S+$/, word) : (line && !/\s$/.test(line) ? ' ' : '') + word;
    insert(text);
    tried = { from, to: from + text.length, text };
  }
  box.addEventListener('pointerup', () => { if (rhyming) setTimeout(rhymeWith, 30); });
  fill(...usual);
  return [h('div.row.head', {}, h('h2', {}, 'Edit the chart'), flip), strip, box];
}
async function deleteSong(song) {
  const count = takesIn(song.id).length;
  const choice = await ask(`Delete “${song.title}”?`, { text: count ? `Its lyrics and ${plural(count, 'take')} will be deleted too. This can’t be undone.` : 'This can’t be undone.', actions: [['Delete session', true, 'danger']] });
  if (!choice) return;
  try {
    for (const take of takesIn(song.id)) await removeTake(take);
    await db.deleteSong(song.id);
    state.songs = state.songs.filter(s => s !== song);
    open(null);
  } catch (error) { failed(error); }
}
function songSheet(song) {
  sheet('Session details', draw => {
    const take = findTake(state.take);
    const set = change => { Object.assign(song, change); saveSong(song); draw(); };
    return [h('input.title', { type: 'text', value: song.title, 'aria-label': 'Session name', onchange: e => { song.title = e.target.value.trim() || song.title; saveSong(song); } }),
      h('p.soft.kept', {}, '✓ Saved on this phone as you go. There’s no save button to remember.'),
      keyPicker(song.key, key => set({ key })),
      stepper('Capo', song.capo, 0, 11, 1, capo => set({ capo }), v => v ? `Fret ${v}` : 'None'),
      song.capo > 0 && song.key && h('p.soft', {}, `Sounds in ${keyName(song.key)}. Play ${keyName(shiftKey(song.key, -song.capo))} shapes.`),
      song.bpm ? [tempoControls(song.bpm, bpm => set({ bpm })), h('button.accent', { style: 'margin-left:20px', onclick: () => set({ bpm: null }) }, 'Clear tempo')] : h('button.accent', { onclick: () => set({ bpm: 100 }) }, 'Set tempo'),
      stepper('Beats per bar', song.beats || 4, 2, 12, 1, beats => set({ beats })),
      h('div.row', {}, h('span.grow', {}, 'Transpose'), h('button.accent', { onclick: () => set(transposeSong(song, -1)) }, 'Down'), h('button.accent', { style: 'padding:0 12px', onclick: () => set(transposeSong(song, 1)) }, 'Up')),
      h('details.extras', {}, h('summary', {}, 'More', h('i', { 'aria-hidden': 'true' }, '▾')),
        take?.songId === song.id && h('button.accent', { onclick: e => { e.target.closest('dialog').close(); takeMenu(take); } }, 'This take: notes, move or delete'),
        h('button.accent', { onclick: () => folderSheet(song, draw) }, folderOf(song) ? `Folder: ${folderOf(song)}` : 'Put in a folder'),
        h('button.accent', { onclick: () => pickFiles(song.id) }, 'Import audio into this session'),
        h('button.danger', { onclick: e => { e.target.closest('dialog').close(); deleteSong(song); } }, 'Delete session'))];
  }, () => { if (findSong(song.id)) render(); });
}

// ---- Take ----

class Player {
  constructor(take, draw) {
    this.take = take; this.draw = draw; this.loop = null; this.speed = 1; this.levels = []; this.kept = new Map(); this.solo = new Set(); this.audio = new Audio(); this.audio.preload = 'auto';
    this.audio.preservesPitch = this.audio.webkitPreservesPitch = true;
    this.length = fullLength(take);
    this.load();
    for (const type of ['play', 'pause', 'seeked', 'ended']) this.audio.addEventListener(type, () => { const over = type === 'pause' ? this.audio.ended : type === 'ended' && !this.rewound; if (type !== 'seeked') { this.rewound = type === 'pause' && over; this.awake(type === 'play'); } if (type === 'play') { this.live?.context.resume(); if (!this.cue()) this.begin(); } else if (type !== 'seeked' && this.stopped) { this.hush(); if (this.leaving) this.shut(); } if (over) this.goBack(); this.tick(); draw(); });
  }
  // The song is over: back to the start, or to the top of the loop, which plays again. It is done as soon as the sound stops, as the word that it
  // has ended never comes when a new mix is put in right then.
  goBack() { const again = this.loop && this.loop[1] > this.length - 0.3; this.toStart(); if (again) this.audio.play().catch(() => {}); }
  toStart() { this.seek(this.loop?.[0] || 0); }
  // Mixes the take again, after a layer changes, and carries on from the same place.
  // Asking again while it is busy makes it start over once, when it is done.
  // While the mixer plays, the change is already heard, so the finished sound can wait until it stops. Putting a new one in would be heard.
  load() {
    this.loose = false;
    this.tidySolo();
    if (this.alive) { this.dirty = true; this.length = fullLength(this.take); return this.refresh().catch(console.error); }
    this.stale = true;
    this.dirty = false;
    return this.loading ||= (async () => {
      this.busy?.(true);
      try { while (this.stale && !this.closed) { this.stale = false; await this.make(); } } finally { this.loading = null; this.busy?.(false); }
    })();
  }
  // What was soloed may be gone, and then nothing would be heard.
  tidySolo() { for (const c of this.solo) if (c !== this.take && !layersOf(this.take).includes(c)) this.solo.delete(c); }
  // The mixer's own player is carrying the song.
  get alive() { return !!this.live?.on && !this.leaving && !this.stopped && !this.closed; }
  // The finished sound with everything in it, however lately it was changed.
  async fresh() { while (this.dirty || this.loading) await (this.loading || this.load()); return this.blob; }
  async make() {
    const { take } = this, sig = JSON.stringify([[take, ...layersOf(take)].map(c => [soundId(c), c.duration, c.raised, c.offset, c.volume, c.pan, c.muted, c.fx, this.solo.has(c)]), take.master, take.finish, take.fade, fullLength(take)]);
    const blob = await wavOf(this.take, { kept: this.kept, solo: this.solo, levels: state.tab === 'mix' ? (this.channels = new Map()) : undefined, onReport: report => { this.report = report; } }), master = this.take.master ?? 1;
    if (this.stale || this.closed) return;
    if (this.alive) { this.dirty = true; return; }
    // Going to the mixer changes nothing, and the sound that is playing is left alone.
    if (sig === this.sig && this.url) { this.mixed?.(); this.draw(); return; }
    this.sig = sig;
    const playing = this.blob && !this.stopped, at = this.time, find = () => { const to = this.live?.on ? this.live.time : at; if (to && Math.abs(this.audio.currentTime - to) > 0.1) this.audio.currentTime = Math.min(to, this.length); };
    this.swapping = playing;
    URL.revokeObjectURL(this.url);
    this.blob = blob;
    this.masterWas = master;
    this.length = fullLength(this.take);
    this.measure(blob);
    this.audio.src = this.url = URL.createObjectURL(blob);
    this.setSpeed(this.speed);
    // Some phones only take in where to go once the sound is open.
    this.audio.addEventListener('loadedmetadata', () => { if (this.blob === blob) find(); }, { once: true });
    find();
    if (playing) this.audio.play().catch(() => {}).finally(() => { if (this.blob === blob) this.swapping = false; });
    this.mixed?.();
    this.draw();
    if (this.live?.on) this.handBack(); else if (this.live) this.prepare().catch(console.error);
  }
  async measure(blob) {
    const levels = loudness(toMono(new Int16Array(await blob.slice(44).arrayBuffer()), blob.sides || 1), this.take.sampleRate);
    if (blob === this.blob) this.levels = levels;
  }
  levelOf(channel) {
    if (this.live?.on && this.edited === 'mixer') return (this.live.place.parts?.[[this.take, ...layersOf(this.take)].indexOf(channel)] || 0) * (this.moving?.channel === channel && this.moving.volume || (channel.volume ?? 1));
    const c = this.channels?.get(channel); return this.audio.paused || !c ? 0 : (c.list[Math.floor((this.time - c.from) * 25)] || 0) * c.loud;
  }
  // How far the compressor is turning a channel down at this moment, in decibels.
  cutOf(channel) { if (this.stopped) return 0; if (this.live?.on) return this.edited === channel && this.live.place.cut || 0; return this.kept.get(keptName(channel))?.cuts?.[Math.floor((this.time - (channel.offset || 0)) * CUTS)] || 0; }
  // What is sounding on a channel, with its effects, for its RTA. A long one with no effects isn't held on to, so it is fetched.
  hearOf(channel) {
    if (this.audio.paused) return null;
    if (this.live?.on) return this.edited === channel ? this.live.heard(true) : null;
    const name = keptName(channel);
    if (!this.kept.has(name) && this.fetched?.name !== name && !working(channel.fx)) { const mine = this.fetched = { name }; int16Of(soundId(channel)).then(samples => { mine.samples = samples; }).catch(console.error); }
    const samples = this.kept.get(name) || this.fetched?.name === name && this.fetched.samples;
    return samples ? { samples, rate: channel.sampleRate, at: this.time - (channel.offset || 0) } : null;
  }
  get level() { return this.audio.paused ? 0 : this.live?.on ? this.live.place.level || 0 : this.levels[Math.floor(this.time * 25)] || 0; }
  get time() { return this.live?.on ? Math.min(this.length, this.live.time) : this.audio.currentTime || 0; }
  tick() {
    cancelAnimationFrame(this.frame);
    if (this.loop && !this.audio.paused && (this.time >= this.loop[1] || this.time < this.loop[0] - 0.1)) this.seek(this.loop[0]);
    this.draw();
    // After stopping, keep drawing until the needle has fallen.
    if (!this.audio.paused || this.settling?.()) this.frame = requestAnimationFrame(() => this.tick());
  }
  // Nobody touches the phone while reading along, and it would go dark.
  async awake(on) {
    if (!on) { this.lock?.release().catch(() => {}); this.lock = null; return; }
    if (state.tab !== 'lyrics' || this.lock || !navigator.wakeLock) return;
    const lock = await navigator.wakeLock.request('screen').catch(() => null);
    if (this.audio.paused) lock?.release().catch(() => {}); else this.lock = lock;
  }
  async toggle() {
    if (!this.stopped) { this.swapping = false; return this.audio.pause(); }
    this.live?.context.resume();
    // A loop that ends with the take needs restarting from its top.
    if (this.loop && this.audio.ended) this.seek(this.loop[0]);
    this.cue();
    try { await this.audio.play(); } catch (error) { console.error(error); this.hush(); this.audio.muted = false; toast('This take couldn’t be played. Tap play again.'); }
  }
  // Slower or back to normal, at the same pitch.
  setSpeed(speed) { if (speed !== 1) this.hush(true); this.speed = speed; this.audio.defaultPlaybackRate = this.audio.playbackRate = speed; }
  seek(t) { t = Math.min(Math.max(0, t), this.length); this.audio.currentTime = t; if (this.live?.on) this.live.start(t); }
  // Gets ready to let changes to a channel be heard as they are made, to the whole mix if channel is null, or to the faders and pans
  // if it is 'mixer'. Call from a tap.
  edit(channel) {
    this.leaving = false;
    this.edited = channel;
    if (active || !window.AudioWorkletNode) return;
    if (!this.live) try { this.live = new Live(openPlayer(this.take.sampleRate)); this.live.onStart = () => { this.audio.muted = true; }; if (this.stopped) this.live.context.suspend(); } catch (error) { console.error(error); this.live = null; return; }
    // Every channel at once is a lot to hold, so in the mixer that waits until something is moved.
    (this.live.on ? this.refresh() : this.begin()).catch(console.error);
  }
  // In the mixer, its own player has the song from the first note. The other one runs along silently and keeps the time. True if it could.
  cue() {
    const { live, audio } = this;
    if (live?.on) return true;
    if (!live?.key || live.making || live.key !== this.keyNow() || this.leaving || this.speed !== 1) return false;
    audio.muted = true;
    live.send(this.stateNow(this.loose ? this.latest : undefined));
    live.start(audio.ended || audio.currentTime > this.length - 0.05 ? 0 : audio.currentTime, 0.1);
    // Should the phone refuse it, the other one is heard after all.
    clearTimeout(this.doubt);
    this.doubt = setTimeout(() => { if (this.live === live && live.on && !live.sounding && !this.stopped) { console.warn('The live sound did not start'); this.hush(true); } }, 1500);
    return true;
  }
  // The same, once the mixer is opened with the song already playing.
  async begin() {
    const { live } = this, waiting = () => live && live === this.live && !live.on && !this.leaving && !this.closed;
    await this.loading;
    if (!waiting() || !await this.prepare()) return;
    for (let n = 0; this.swapping && n < 40; n++) await new Promise(r => setTimeout(r, 50));
    if (!waiting() || this.stopped || this.speed !== 1 || live.context.state !== 'running') return;
    live.send(this.stateNow(this.loose ? this.latest : undefined));
    live.start(this.audio.currentTime);
  }
  // Something else was changed while the live sound plays, such as an undo or a take.
  async refresh() {
    const { live } = this;
    if (!live || this.loose) return;
    const ready = await this.prepare();
    if (live !== this.live || !live.on || this.loose) return;
    if (ready) live.send(this.stateNow()); else if (ready === null) this.endLive();
  }
  // What the live player has to have been sent, to be up to date.
  keyNow() {
    const { take, edited, solo } = this, channels = [take, ...layersOf(take)];
    if (edited === 'mixer') return JSON.stringify(['mixer', channels.map(c => [soundId(c), c.duration, c.raised, c.offset, c.fx]), fullLength(take)]);
    return JSON.stringify([channels.map(c => [soundId(c), c.duration, c.raised, c.offset, c.volume, c.pan, c.muted, solo.has(c), c !== edited && c.fx]), edited && soundId(edited), take.master, take.volume, fullLength(take)]);
  }
  // Sends over the sound of the channel without its effects, and of all the others together.
  async prepare() {
    const { take, live, edited, solo } = this;
    if (!live || this.closed) return false;
    if (edited === 'mixer') return this.prepareMixer();
    const key = this.keyNow();
    if (live.key === key) return true;
    if (live.making === key) return live.made;
    live.making = key;
    return live.made = (async () => {
      await live.ready();
      const blob = await wavOf(take, { kept: new Map(this.kept), solo, without: edited ? [edited] : [] }), rest = new Int16Array(await blob.slice(44).arrayBuffer()), samples = edited && await int16Of(soundId(edited));
      if (live !== this.live || live.making !== key) return false;
      const loud = !edited || (solo.size ? !solo.has(edited) : edited.muted) ? 0 : (edited.volume ?? 1) * (take.master ?? 1), turn = ((edited?.pan || 0) / 100 + 1) * Math.PI / 4, side = f => blob.sides === 2 ? loud * Math.SQRT2 * Math.max(0, f(turn)) : loud;
      live.send({ rest: { samples: rest, sides: blob.sides || 1, rate: take.sampleRate }, channel: samples && { samples, rate: edited.sampleRate, offset: edited.offset || 0, left: side(Math.cos), right: side(Math.sin) }, ...this.stateNow(this.loose ? this.latest : undefined) });
      live.key = key;
      return true;
    })().finally(() => { if (live.making === key) live.making = null; });
  }
  async prepareMixer() {
    const { take, live } = this, channels = [take, ...layersOf(take)], key = this.keyNow();
    if (live.key === key) return true;
    if (live.making === key) return live.made;
    // More than a phone can be trusted to hold twice. It is heard on letting go instead, which null says.
    if (channels.reduce((sum, c) => sum + c.duration * c.sampleRate * (working(c.fx) ? 4 : 2), 0) > 2e8) return null;
    live.making = key;
    return live.made = (async () => {
      await live.ready();
      const parts = [];
      for (const c of channels) {
        const on = working(c.fx);
        let samples = this.kept.get(keptName(c))?.slice();
        if (!samples) { samples = await int16Of(soundId(c)); if (on) samples = await withEffects(samples, c.sampleRate, c.fx); }
        parts.push({ samples, rate: c.sampleRate, offset: c.offset || 0 });
      }
      if (live !== this.live || live.making !== key) return false;
      live.send({ rest: { samples: new Int16Array(0), sides: 1, rate: take.sampleRate }, channel: null, parts, ...this.stateNow(this.loose ? this.latest : undefined) });
      live.key = key;
      return true;
    })().finally(() => { if (live.making === key) live.making = null; });
  }
  // How loud each channel is on each side. moving: what is being moved, as { channel, pan, volume } or { master }.
  levelsNow(moving = {}) {
    const { take, solo } = this, mastered = !solo.size && take.finish?.master?.on && this.report;
    // Mastering sets the loudness, whatever the master fader says.
    const master = mastered ? this.masterWas : moving.master ?? take.master ?? 1;
    return [take, ...layersOf(take)].map(c => {
      const mine = moving.channel === c ? moving : {}, volume = mine.volume ?? c.volume ?? 1, loud = (solo.size ? !solo.has(c) : c.muted) ? 0 : volume * master, turn = ((mine.pan ?? c.pan ?? 0) / 100 + 1) * Math.PI / 4;
      const shown = this.channels?.get(c);
      if (shown) shown.loud = volume;
      return [Math.cos, Math.sin].map(f => loud * Math.SQRT2 * Math.max(0, f(turn)));
    });
  }
  // What the live sound is to be like. fx: what is being moved, as turn takes it, or nothing for what has been set.
  stateNow(fx) {
    const { take, edited } = this, mixer = edited === 'mixer', now = mixer ? {} : fx || (edited ? edited.fx : take.finish?.graphic) || {}, plain = this.solo.size, graph = edited ? take.finish?.graphic : now, done = !plain && take.finish?.master?.on && this.report;
    const whole = graphic(!plain && graph?.on ? graph.gains : (graph?.gains || FLAT).map(() => 0)).bands;
    // Mastering can't be done as it goes, so until it is, it keeps the tone and the loudness that it had.
    if (done) done.tone.forEach((gain, i) => whole.push({ type: ['low', 'peak', 'peak', 'high'][i], pitch: Math.log2([110, 250, 3200, 8000][i]), gain, q: 0.8 }));
    const eq = (now.eq?.bands || START.eq.bands).map(b => edited && now.eq?.on ? b : { ...b, gain: 0 });
    return { ...(mixer && { levels: this.levelsNow(fx) }), fx: { eq, comp: edited && now.comp?.on ? now.comp : null, reverb: edited && now.reverb?.on ? now.reverb : null }, whole, tape: !plain && take.finish?.tape?.on && take.finish.tape.amount ? { ...take.finish.tape } : null, out: take.fade ? { end: fullLength(take), seconds: take.fade } : null, lift: done ? 10 ** ((done.after - done.before) / 20) : 1 };
  }
  // Nothing is playing, unless it is only that the sound is being swapped for a new one.
  get stopped() { return this.audio.paused && !this.swapping; }
  // A control is moving. fx: the channel's effects, the graphic equalizer of the whole mix, or for the mixer what levelsNow takes,
  // as they are at this moment.
  async turn(fx) {
    const { live } = this;
    if (!live || this.stopped || this.speed !== 1) return;
    this.loose = true;
    this.latest = this.edited === 'mixer' ? { ...fx } : structuredClone(fx || {});
    this.moving = this.edited === 'mixer' ? fx : null;
    try { if (!await this.prepare()) return; } catch (error) { console.error(error); return; }
    if (live !== this.live || this.stopped || live.context.state !== 'running') return;
    live.send(this.stateNow(this.latest));
    if (!live.on) live.start(this.audio.currentTime);
  }
  // The live sound carries on until play is stopped, as changing over is heard. It only goes back to the finished sound by itself when the
  // mixer is left. There is never a moment with both: one stops before the other starts.
  handBack() {
    clearTimeout(this.quiet);
    if (!this.live?.on || !this.leaving) return;
    this.quiet = setTimeout(async () => {
      const { live, audio } = this, still = () => this.live === live && live.on && !this.stopped, settled = () => this.leaving;
      if (!still()) return;
      for (let n = 0, ahead = 0.06; n < 6 && still() && !this.loading && settled(); n++) {
        const late = live.time - audio.currentTime;
        if (n && Math.abs(late) < 0.03) return this.changeOver(audio.currentTime);
        if (n) ahead = Math.max(0, Math.min(0.6, ahead + late));
        audio.currentTime = live.time + ahead;
        await this.sought();
        await new Promise(r => setTimeout(r, 120));
      }
      if (still()) this.handBack();
    }, 250);
  }
  // Once the other player has got to where it was sent.
  sought() { return new Promise(done => { const wait = setTimeout(done, 1000); this.audio.addEventListener('seeked', () => { clearTimeout(wait); done(); }, { once: true }); }); }
  changeOver() {
    const { live } = this;
    live.stop();
    setTimeout(() => { if (this.live !== live || live.on) return; this.audio.muted = false; if (this.leaving) this.shut(); }, 40);
  }
  // Goes to the finished sound at once, leaving a gap while it finds its place. stay: whether it is still playing.
  hush(stay) {
    const { live, audio } = this;
    clearTimeout(this.quiet);
    if (!live) return;
    if (live.on) {
      const at = this.time, open = () => { if (!live.on) audio.muted = false; };
      live.stop();
      if (at < this.length - 0.1 && Math.abs(audio.currentTime - at) > 0.02) { audio.currentTime = at; this.sought().then(open); } else setTimeout(open, 40);
    }
    if (!stay) setTimeout(() => { if (this.stopped && live.context.state === 'running') live.context.suspend(); }, 60);
    if (this.dirty && !this.closed) this.load();
  }
  shut() { this.leaving = false; this.live?.close(); this.live = null; this.fetched = null; }
  endLive() {
    if (!this.live) return;
    if (this.live.on && !this.stopped && !this.closed) { if (!this.leaving) { this.leaving = true; if (this.dirty) this.load(); this.handBack(); } }
    else { this.hush(true); this.shut(); this.audio.muted = false; }
  }
  setLoop(range) { this.loop = range && range[1] - range[0] >= 0.2 ? range : null; if (this.loop && (this.time < this.loop[0] || this.time > this.loop[1])) this.seek(this.loop[0]); this.draw(); }
  close() { this.closed = true; this.audio.pause(); this.endLive(); this.kept.clear(); cancelAnimationFrame(this.frame); this.audio.pause(); URL.revokeObjectURL(this.url); this.draw = () => {}; }
}
function fit(canvas) {
  const scale = devicePixelRatio || 1, w = canvas.clientWidth, hgt = canvas.clientHeight, c = canvas.getContext('2d');
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(hgt * scale)) { canvas.width = Math.round(w * scale); canvas.height = Math.round(hgt * scale); }
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, w, hgt);
  return [c, w, hgt, getComputedStyle(canvas)];
}
// The machine itself, for the take that is threaded: its face, its keys and the sound wave below them.
// The slim one is a single strip, for the top of the other pages.
let loopStart = null, threaded = null;
// Slows the tape down to learn a part, without lowering it. Recording is always at full speed.
function speedButton() {
  const name = v => v === 1 ? 'Speed' : `${Math.round(v * 100)}%`;
  const button = h('button.option.sizes.speed', { 'aria-haspopup': 'menu', onclick: () => dropDown(button, [1, 0.9, 0.8, 0.7, 0.6, 0.5].map(v => [v, v === 1 ? 'Full speed' : `${v * 100}%`, v === 1 ? 'Recording always uses this' : v === 0.5 ? 'Half speed, same pitch' : '']), player?.speed || 1, v => { player?.setSpeed(v); show(); }) });
  const show = () => { const v = player?.speed || 1; button.replaceChildren(h('span', {}, name(v)), h('i', {}, '▾')); button.classList.toggle('slowed', v !== 1); button.setAttribute('aria-label', `Speed: ${Math.round(v * 100)}%. Change`); };
  show();
  return button;
}
// An empty machine comes on as its session opens: the lamp warms up and the needle swings once. Each session does it only the first time.
const woken = new Set();
function wakeUp(spools) {
  const id = state.song, began = performance.now();
  if (woken.has(id) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  woken.add(id);
  const step = () => {
    const at = (performance.now() - began) / 1000;
    if (at > 2.2 || active || at > 0.2 && !spools.isConnected) return;
    spools.show(0, 0, at < 0.45 || at > 1.1 ? 0 : 0.28, at > 0.3 && !(at > 0.36 && at < 0.42));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Ways to begin, while nothing is recorded yet.
function sparks() {
  const way = (picture, title, about, go) => h('button', { onclick: go }, h('span.picture', { 'aria-hidden': 'true' }, h('img', { src: `art/${picture}.webp`, alt: '' })), title, h('small', {}, about));
  return h('section.spark', { 'aria-label': 'Ways to begin' }, h('h2.serif', {}, 'What’s in your head?'), h('div.sparks', {},
    way('mic', 'Hum it', 'Starts recording', () => recordHere(null)),
    way('drum', 'Find a groove', 'Meet the drummer', () => {
      // The drummer's drawer opens and plays, to choose from.
      const song = findSong(state.song);
      if (prefs.folded) { prefs.folded = false; savePrefs(); render(); }
      if (!prefs.click || !prefs.drummer) document.querySelector('.keeper[aria-label=Drummer]').click();
      hearFeel(song, feelOf(song));
      showClick();
      document.querySelector('.machine.face').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }),
    way('threekeys', 'Play the keys', 'Piano, bass, organ', () => showTab('keys'))));
}
function tapeDeck(take, slim) {
  if (threaded !== take) { threaded = take; loopStart = null; state.track = 1; }
  let scrub = null;
  const total = take ? fullLength(take) : 0, off = !take;
  const canvas = h('canvas', { role: 'slider', tabIndex: 0, 'aria-label': 'Playhead', 'aria-valuemin': 0, 'aria-valuemax': Math.round(total) });
  const words = h('span.grow.loopwords'), now = h('span'), hint = h('p.soft'), spools = reels();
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
    // Twice in the same place loops the whole song.
    else { const ends = [loopStart, player.time].sort((a, b) => a - b); player.setLoop(ends[1] - ends[0] < 0.5 ? [0, player.length] : ends); loopStart = null; }
    draw();
  } });
  const rec = key('record', 'Record', { class: 'rec', onclick: () => recordHere(take) });
  const lanes = slim ? null : trackLanes(take, total, t => { scrub = t; draw(); }, () => { if (scrub !== null) player?.seek(scrub); scrub = null; draw(); });
  const usual = slim && take ? versions(take) || `Recording on track ${state.track}` : '';
  let said = null;
  const say = text => { if (text !== said) words.replaceChildren((said = text) || usual); };
  function draw() {
    if (!rec.isConnected || active) return;
    if (!take || !player) { spools.show(0, 0, 0, !slim); return; }
    const time = scrub ?? player.time, playing = !player.audio.paused;
    play.press(playing);
    if (slim) { play.picture(playing ? 'pause' : 'play'); play.rename(playing ? 'Pause' : 'Play'); }
    else play.setAttribute('aria-pressed', playing);
    loopButton.rename(player.loop ? 'Unloop' : loopStart === null ? 'Loop' : 'Loop to');
    loopButton.press(!!player.loop || loopStart !== null);
    spools.show(time, time / total, player.level, playing);
    player.settling = spools.settling;
    now.textContent = precise(time);
    if (!slim && deckStrip?.isConnected && !deckStrip.hidden) deckStrip.lastChild.textContent = now.textContent;
    hint.textContent = loopStart === null ? '' : `Loop starts at ${precise(loopStart)}. Press “Loop to” where it should end.`;
    if (!hint.textContent && lanes && loopFor(take, tracksOf(take).get(state.track))) hint.textContent = 'The loop is on, so Record makes a new take each time round.';
    hint.hidden = !hint.textContent;
    if (slim) say(loopStart !== null ? 'Tap at the end' : player.loop ? `Loop ${player.loop.map(t => precise(t).replace(/\.\d$/, '')).join('–')}` : '');
    if (lanes) return lanes.show(time / total, player.loop?.map(t => t / total));
    if (!canvas.isConnected) return;
    const [c, w, hgt, css] = fit(canvas), x = t => t / total * w, parts = spans(take);
    if (player.loop) { c.fillStyle = css.getPropertyValue('color'); c.globalAlpha = 0.12; c.fillRect(x(player.loop[0]), 0, x(player.loop[1]) - x(player.loop[0]), hgt); }
    if (loopStart !== null) { c.fillStyle = '#d9660f'; c.fillRect(Math.min(x(loopStart), w - 3), 0, 3, hgt); }
    const long = x(take.duration), outline = { wide: long, middle: hgt / 2, tall: hgt * 0.9, ink: css.color, inks: parts.map(s => [SECTIONS[s.kind][1], x(s.start), x(s.end)]) }, bars = resample(take.peaks, outlineSize(take.peaks, long));
    for (const [from, to, alpha] of [[0, x(time), 1], [x(time), w, time ? 0.5 : 1]]) { c.save(); c.beginPath(); c.rect(from, 0, to - from, hgt); c.clip(); c.globalAlpha = alpha; wave(c, bars, outline); c.restore(); }
    // A handle on the red line, to show that it can be dragged.
    const at = Math.min(w - 6, Math.max(6, x(time)));
    c.fillStyle = '#ff5a36';
    c.fillRect(at - 1, 0, 2, hgt);
    c.beginPath(); c.roundRect(at - 5, hgt / 2 - 9, 10, 18, 4); c.fill();
    c.fillStyle = '#fff'; c.fillRect(at - 2, hgt / 2 - 4, 1, 8); c.fillRect(at + 1, hgt / 2 - 4, 1, 8);
    canvas.setAttribute('aria-valuenow', Math.round(time));
  }
  // The wave in the slim bar can be taken hold of a little above and below it, with the time shown clear of the finger.
  const strip = h('div.scrub', {}, canvas), bubble = h('div.scrubtime.nums', { 'aria-hidden': 'true' });
  const timeAt = e => { const box = canvas.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * total; };
  const slide = e => {
    scrub = timeAt(e);
    const box = canvas.getBoundingClientRect(), x = Math.min(innerWidth - 44, Math.max(44, box.left + scrub / total * box.width)), above = box.top > 48;
    bubble.textContent = precise(scrub);
    bubble.style.cssText = `left:${x}px;top:${above ? box.top - 50 : box.bottom + 34}px`;
    draw();
  };
  const letGo = seek => { if (scrub !== null && seek) player.seek(scrub); scrub = null; bubble.remove(); strip.classList.remove('held'); draw(); };
  strip.addEventListener('pointerdown', e => { if (off || scrub !== null) return; e.preventDefault(); strip.setPointerCapture(e.pointerId); strip.classList.add('held'); document.body.append(bubble); slide(e); });
  strip.addEventListener('pointermove', e => { if (scrub !== null && strip.hasPointerCapture(e.pointerId)) slide(e); });
  strip.addEventListener('pointerup', e => { if (strip.hasPointerCapture(e.pointerId)) letGo(true); });
  for (const type of ['pointercancel', 'lostpointercapture']) strip.addEventListener(type, () => { if (scrub !== null) letGo(false); });
  canvas.addEventListener('keydown', e => { const by = { ArrowRight: 5, ArrowLeft: -5 }[e.key]; if (by) player.seek(player.time + by); });
  drawDeck = draw;
  if (!take && !slim) wakeUp(spools);
  if (slim) return { slim: h('div.slim', {}, take && key('start', 'To the start', { onclick: () => { player.toStart(); draw(); } }), play, take && loopButton, take ? h('div.grow', {}, strip, h('div.row.soft.nums', {}, words, now)) : h('span.grow.soft', {}, 'No take on the machine'), rec) };
  const pinned = pinnedDeck(h('div.deck', {}, rec, rewind, play, stop, loopButton), () => take ? now.textContent || '0:00.0' : ''), scroller = trackScroller(lanes.el);
  deckStrip = pinned.strip;
  onScroll = () => { if (!pinned.home.isConnected || !pinned.strip.isConnected) return; pinned.follow(); scroller.show(); };
  return { face: spools, keys: pinned.home, strip: pinned.strip, scroller: scroller.el,
    wave: h('div.multi', {}, !take && sparks(), h('div.row.soft.nums', {}, h('span.clock', {}, take ? now : '0:00.0', h('span.total', {}, ` / ${precise(total)}`)), take && versions(take), take && speedButton(), lanes.sizes), lanes.el, hint) };
}

// Opens a take full screen, to zoom in, move markers, cut and crossfade.
// ---- The multitrack ----
// Track 1 is the take itself and the rest are its layers, each on a numbered track. Empty tracks are always there, waiting.
const SIZES = [4, 8, 16, 24], TRACK_INKS = ['#6b4226', '#b5480f', '#2f6b73', '#84568f'], WAVE_INKS = ['#f5aa42', '#ee683a', '#4eb8b2', '#b092e8'];
// As many points as there are sharp pixels to draw them, and never more than were kept.
const outlineSize = (peaks, wide) => Math.max(1, Math.min(peaks.length, Math.floor(wide * 2)));
// The drummer has a place of its own beneath them all, which is track 0 and comes last. With nothing recorded yet, the drums are the take.
function tracksOf(take) {
  const on = new Map(take ? [[isDrums(take) ? 0 : 1, take]] : []), loose = [];
  for (const layer of layersOf(take || {})) {
    const n = isDrums(layer) && !on.has(0) ? 0 : layer.track;
    if (n >= 0 && !on.has(n) && (n || isDrums(layer))) on.set(n, layer); else loose.push(layer);
  }
  for (const layer of loose) on.set(freeTrack(on), layer);
  return new Map([...on].sort((a, b) => (a[0] || 99) - (b[0] || 99)));
}
function freeTrack(on) { let n = 1; while (on.has(n)) n++; return n; }
const machineSize = (song, on) => { const used = Math.max(0, ...on.keys()); return Math.max(used, SIZES.find(n => n >= used && n >= (song?.tracks || prefs.tracks || 4)) || 24); };
const peaksOf = (samples, rate) => { const peaks = [...loudest(samples, Math.floor(rate / 20))]; return resample(peaks, Math.min(400, peaks.length)); };
// Record goes to the track that is picked. On an empty one it makes a layer, and on a full one another take of just that
// track, with the others playing.
function recordHere(take) {
  if (!take) return record(state.song);
  const channel = tracksOf(take).get(state.track);
  return channel ? record(take.songId, take, channel) : record(take.songId, take, null, state.track);
}
// A touch that stops the page from rolling on is not meant for what is under it.
let scrolledAt = -1e9, onScroll = () => {}, deckStrip = null;
const justScrolled = () => performance.now() - scrolledAt < 180;
addEventListener('scroll', e => { scrolledAt = performance.now(); if (e.target === document) onScroll(); }, { passive: true, capture: true });
addEventListener('resize', () => onScroll());
function calmly(el) {
  let calm = true;
  el.addEventListener('pointerdown', () => { calm = !justScrolled(); }, true);
  el.addEventListener('click', e => { if (e.detail && !calm) { e.stopPropagation(); e.preventDefault(); } }, true);
  return el;
}
addEventListener('resize', () => onScroll());
// The keys of the machine, in a strip that stays at the top once the machine has been scrolled away. They are the very same keys,
// carried over and back, so they always agree with it.
function pinnedDeck(keys, clock) {
  const home = h('div.deckhome', {}, keys), time = h('b.nums', { 'aria-hidden': 'true' }), strip = h('div.pinned', { hidden: true }, time);
  return { home, strip, follow() {
    // Beside the tracks, it is never scrolled away.
    const away = !home.closest('.rig')?.offsetWidth && home.getBoundingClientRect().bottom < strip.previousElementSibling.getBoundingClientRect().bottom + 4;
    if (away === strip.hidden) {
      if (away) { home.style.height = `${home.offsetHeight}px`; strip.prepend(keys); } else { home.append(keys); home.style.height = ''; }
      strip.hidden = !away;
    }
    if (away) time.textContent = clock();
  } };
}
// A grip at the edge that scrolls the page past the tracks, when there are more than fit. It says which track it is passing, and looks
// nothing like a fader, as it changes nothing.
function trackScroller(lanes) {
  const says = h('span', {}), cap = h('i', {}, says), el = h('div.glider', { 'aria-hidden': 'true', hidden: true }, cap);
  const arrows = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); arrows.setAttribute('viewBox', '0 0 16 44'); arrows.innerHTML = '<path d="M4.5 12L8 8.5L11.5 12M4.5 32L8 35.5L11.5 32M5.5 19.5h5M5.5 24.5h5"/>'; cap.prepend(arrows);
  let drag = null, top = 0, room = 0;
  const far = () => document.documentElement.scrollHeight - innerHeight;
  const passing = () => {
    const y = cap.getBoundingClientRect().top + 20, row = [...lanes.querySelectorAll('.lane')].find(l => l.getBoundingClientRect().bottom > y) || lanes.querySelector('.lane:last-of-type');
    return [row?.getAttribute('aria-label'), row?.querySelector('.number span')?.textContent].filter(Boolean).join(' · ');
  };
  const show = () => {
    if (!el.isConnected) return;
    const wanted = lanes.querySelectorAll('.lane').length > 5 && far() > 120;
    if (el.hidden === wanted) { el.hidden = !wanted; lanes.parentElement.classList.toggle('gliding', wanted); }
    if (!wanted) return;
    const end = document.querySelector('.tabbar').getBoundingClientRect().top - 8;
    top = Math.min(lanes.getBoundingClientRect().top + scrollY, end - 170); room = end - top - 44;
    el.style.top = `${top}px`; el.style.height = `${room + 44}px`;
    cap.style.transform = `translateY(${Math.min(1, Math.max(0, scrollY / far())) * room}px)`;
    if (drag) says.textContent = passing();
  };
  cap.addEventListener('pointerdown', e => { e.preventDefault(); cap.setPointerCapture(e.pointerId); drag = { y: e.clientY, from: scrollY }; el.classList.add('held'); show(); });
  cap.addEventListener('pointermove', e => { if (drag) scrollTo({ top: drag.from + (e.clientY - drag.y) / room * far(), behavior: 'instant' }); });
  for (const end of ['pointerup', 'pointercancel']) cap.addEventListener(end, () => { drag = null; el.classList.remove('held'); });
  return { el, show };
}
function trackLanes(take, total, scrub, drop) {
  const song = findSong(state.song), on = tracksOf(take), size = machineSize(song, on), rows = [];
  if (!(state.track <= size)) state.track = 1;
  const head = h('i.playhead'), loop = h('i.looped', { hidden: true }), over = h('div.over', { 'aria-hidden': 'true' }, loop, head);
  const tools = song && take && transcriber(song, take), attach = () => { if (tools) rows[state.track - 1]?.after(tools); };
  const pick = n => { state.track = n; for (const row of rows) row.mark(); showTranscriber(); attach(); };
  // Draws a channel's sound along its tape, and lets a finger move the playhead there. Gives back what paints it.
  const laid = (canvas, channel, ink, touched) => {
    const timeAt = e => { const box = canvas.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * total; };
    // Nothing happens until it is plain what the finger is doing: a tap, a slide along the tape, or scrolling the page.
    let held = null;
    canvas.addEventListener('pointerdown', e => { held = { x: e.clientX, y: e.clientY, sliding: false, calm: !justScrolled() }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!held) return;
      const across = Math.abs(e.clientX - held.x), along = Math.abs(e.clientY - held.y);
      if (!held.sliding && across > 8 && across > along) { held.sliding = true; touched?.(); }
      if (held.sliding) scrub(timeAt(e));
    });
    canvas.addEventListener('pointerup', e => {
      const tap = held && !held.sliding && held.calm && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 9;
      if (tap) touched?.();
      if (tap || held?.sliding) { scrub(timeAt(e)); drop(); }
      held = null;
    });
    // The page is being scrolled instead, so the playhead stays where it was.
    canvas.addEventListener('pointercancel', () => { held = null; scrub(null); drop(); });
    const paint = () => {
      if (!canvas.isConnected || !channel.peaks) return;
      const [c, w, hgt] = fit(canvas), from = (channel.offset || 0) / total * w, wide = channel.duration / total * w, parts = channel === take ? spans(take) : [];
      c.fillStyle = ink; c.globalAlpha = 0.45; c.fillRect(0, hgt / 2 - 0.5, w, 1); c.globalAlpha = 1;
      wave(c, resample(channel.peaks, outlineSize(channel.peaks, wide)), { x: from, wide, middle: hgt / 2, tall: hgt * 0.88, ink, inks: parts.map(s => [SECTIONS[s.kind][1], from + s.start / total * w, from + s.end / total * w]) });
    };
    // Layers from before there were tracks have no picture of their sound yet.
    if (!channel.peaks) int16Of(soundId(channel)).then(samples => { channel.peaks = peaksOf(samples, channel.sampleRate); saveTake(take); paint(); }).catch(console.error);
    return paint;
  };
  for (let n = 1; n <= size; n++) {
    const channel = on.get(n), name = channel ? channelName(take, channel) : '', words = h('span.waiting'), canvas = channel && h('canvas', { 'aria-hidden': 'true' });
    const planned = !channel && song?.names?.[n], title = channel ? name !== `Track ${n}` ? name : friendOf(channel) : planned;
    const number = h('button.number', { 'aria-label': channel ? `Track ${n}, ${name}` : `Track ${n}, ${planned ? `${planned}, ` : ''}empty`, onclick: () => pick(n) }, h('i'), h(n > 9 ? 'b.two' : 'b', {}, String(n)), title && h('span', {}, title));
    const pencil = song && h('button.pencil', { 'aria-label': `Name track ${n}`, 'aria-haspopup': 'menu', onclick: () => { pick(n); nameDrop(pencil, song, take, n); } }, icon(PENCIL));
    const mute = channel && h('button.hush', { 'aria-label': `Mute ${name}`, 'aria-pressed': String(!!channel.muted), onclick: () => { channel.muted = !channel.muted; mute.setAttribute('aria-pressed', String(channel.muted)); showHeard(); mixChanged(take); } }, 'M');
    const edit = channel && h('button.cut', { 'aria-label': `Edit ${name}`, onclick: () => { pick(n); editFrom(edit, take, channel); } }, icon(SCISSORS));
    const all = channel && channelTakes(channel), takes = channel && h(`button.which${all.length > 1 ? '.many' : ''}`, { 'aria-label': `${name}, ${takeName(channel)}, ${all.length} in all. Takes`, 'aria-haspopup': 'menu', onclick: () => { pick(n); takesDrop(takes, take, channel); } }, h('small', {}, 'Take'), h('span', {}, String(channel.number || 1), h('i', {}, '▾')));
    const row = h(`div.lane${channel && !isHeard(channel) ? '.silent' : ''}`, { role: 'group', 'aria-label': `Track ${n}`, style: `--ink2:${TRACK_INKS[(n - 1) % 4]}` }, h('div.who', {}, number, pencil), takes, channel ? h('div.tape', {}, canvas, channel.called && h('span.called', {}, channel.called)) : h('button.tape.blank', { tabIndex: -1, 'aria-hidden': 'true', onclick: () => pick(n) }, words), edit, mute, channel && soloButton(take, channel, name),
      !channel && song && h('div.source', { role: 'group', 'aria-label': `Record track ${n} with` }, h('small', { 'aria-hidden': 'true' }, 'Record with'),
        h('button', { 'aria-pressed': 'true', 'aria-label': 'Microphone', onclick: () => toast('The mic is ready. Press Record.') }, icon(MIC), 'Mic'),
        h('button', { 'aria-pressed': 'false', 'aria-label': 'Keyboard', onclick: () => { pick(n); showTab('keys'); } }, icon(TAB_ICONS.keys), 'Keys')));
    row.mark = () => {
      const picked = state.track === n;
      row.classList.toggle('on', picked);
      number.setAttribute('aria-pressed', String(picked));
      words.textContent = picked ? take ? 'Ready. Press Record' : 'Ready. Press Record and hum it, strum it or sing it' : '';
    };
    row.mark();
    if (channel) {
      row.paint = laid(canvas, channel, WAVE_INKS[(n - 1) % 4], () => pick(n));
    }
    rows.push(row);
  }
  rows.push(drumLane(song, take, on.get(0), laid));
  const el = h('div.lanes24', {}, rows, take && over);
  calmly(el);
  attach();
  new ResizeObserver(() => rows.forEach(r => r.paint?.())).observe(el);
  const sizes = h('button.option.sizes', { 'aria-haspopup': 'menu', 'aria-label': `${size} tracks. Change`, onclick: () => dropDown(sizes, [[4, '4 tracks', 'Like the first home studios'], [8, '8 tracks', 'Room for a small band'], [16, '16 tracks', 'Drums, doubles and harmonies'], [24, '24 tracks', 'The full-size studio machine']], size, n => {
    prefs.tracks = n; savePrefs();
    if (song) { song.tracks = n; saveSong(song); }
    render();
    if (n < Math.max(...on.keys(), 0)) toast('Some of those tracks are in use, so they stay.');
  }) }, `${size} tracks`, h('i', {}, '▾'));
  return { el, sizes, show(at, looped) {
    const gone = Math.min(1, at || 0);
    head.style.left = `${gone * 100}%`;
    // What is still to come is dimmer, once the song is under way.
    el.style.setProperty('--ahead', gone ? `${(1 - gone) * 100}%` : '0');
    loop.hidden = !looped;
    if (looped) { loop.style.left = `${looped[0] * 100}%`; loop.style.width = `${(looped[1] - looped[0]) * 100}%`; }
  } };
}
function editFrom(button, take, channel) {
  if (!layersOf(take).length) return deepEdit(take);
  dropDown(button, [['one', `Just “${channelName(take, channel)}”`, 'The other tracks stay as they are'], ['all', 'All tracks together', 'One cut goes through every track']], null, how => how === 'one' ? trackEdit(take, channel) : deepEdit(take));
}
// Edits one track on its own. What was there is kept, as another take on that track.
async function trackEdit(take, channel) {
  if (active) return;
  active = true;
  player?.audio.pause();
  const name = channelName(take, channel), rate = channel.sampleRate;
  let made = null;
  try {
    const samples = await int16Of(soundId(channel));
    if (!samples.length) throw new Error('This track has no sound');
    document.querySelector('.toast')?.remove();
    app.inert = true;
    openStudio({ take: { title: name, sampleRate: rate, marks: [] }, samples, sections: SECTIONS, single: true, ui: { h, fit, ask, icon }, auto: { on: prefs.autoFade !== false, keep: on => { prefs.autoFade = on; savePrefs(); } },
      save: async (edit, how) => {
        if (how === 'marks') return true;
        const sound = renderEdit(samples, rate, edit), id = crypto.randomUUID(), before = { ...channel }, all = channelTakes(channel);
        try {
          channel.others = [...(channel.others || []), { ...soundOf(channel), id, number: Math.max(...all.map(t => t.number)) + 1, made: Date.now(), duration: sound.length / rate, peaks: peaksOf(sound, rate) }];
          chooseTake(take, channel, id);
          await db.storeEdit(take, [{ id, samples: sound }]);
          made = [channel.number, before.number || 1];
          remember(take, `the edit to ${name}`);
          return true;
        } catch (error) { Object.assign(channel, { sound: undefined }, before); failed(error); return false; }
      },
      close: () => {
        active = false;
        app.inert = false;
        if (made) { player?.load(); toast(`Saved as take ${made[0]} of “${name}”. Take ${made[1]} is kept too.`); }
        render();
      } });
  } catch (error) { console.error(error); active = false; app.inert = false; toast('This track couldn’t be opened for editing.'); }
}
async function deepEdit(take) {
  if (active) return;
  active = true;
  player?.audio.pause();
  endTiming();
  let made = null;
  try {
    const samples = new Int16Array(await (await wavOf(take, { flat: true })).slice(44).arrayBuffer());
    if (!samples.length) throw new Error('This take has no sound');
    document.querySelector('.toast')?.remove();
    app.inert = true;
    openStudio({ take, samples, sections: SECTIONS, ui: { h, fit, ask, icon }, auto: { on: prefs.autoFade !== false, keep: on => { prefs.autoFade = on; savePrefs(); } },
      save: async (edit, how) => {
        try {
          if (how === 'marks') { await db.put('takes', { ...take, marks: edit.marks }); take.marks = edit.marks; } else made = await saveEdit(take, edit);
          return true;
        } catch (error) { failed(error); return false; }
      },
      close: () => {
        active = false;
        app.inert = false;
        if (made) { open(made.songId, made.id); toast(`Saved as “${made.title}”. The original is kept too.`); } else render();
      } });
  } catch (error) { console.error(error); active = false; app.inert = false; toast('This take couldn’t be opened for editing.'); }
}
// An edit is always stored as a new take, and the old one is kept.
async function saveEdit(take, edit) {
  const sounds = [];
  const cut = async (sound, how = edit) => {
    const samples = renderEdit(await int16Of(sound.id), sound.sampleRate, how, sound.offset || 0), id = crypto.randomUUID();
    sounds.push({ id, samples });
    return { ...sound, id, offset: 0, duration: samples.length / sound.sampleRate, peaks: peaksOf(samples, sound.sampleRate) };
  };
  // A take that is not in use may run on past the end of the song. Unless the end was cut, it keeps all of itself.
  const last = edit.clips.at(-1), whole = !last.silent && last.to > fullLength(take) - 0.05;
  const others = async channel => {
    const made = [];
    for (const o of channel.others || []) made.push(await cut(o, whole ? { ...edit, clips: edit.clips.with(-1, { ...last, to: Math.max(last.to, (o.offset || 0) + o.duration) }) } : edit));
    return made;
  };
  await cut(soundOf(take));
  const base = sounds[0], layers = [];
  for (const layer of layersOf(take)) layers.push({ ...layer, ...await cut(soundOf(layer)), others: await others(layer) });
  let title = take.title;
  for (let n = 1; takesIn(take.songId).some(t => t.title === title); n++) title = `${take.title} edit${n > 1 ? ` ${n}` : ''}`;
  const peaks = [...loudest(base.samples, Math.floor(take.sampleRate / 20))], duration = base.samples.length / take.sampleRate;
  const made = { ...take, id: base.id, sound: undefined, offset: 0, others: await others(take), title, layers, duration, marks: edit.marks, times: moveTimes(take.times, edit), peaks: resample(peaks, Math.min(400, peaks.length)), created: Date.now(), favorite: false };
  await db.storeEdit(made, sounds);
  state.takes = [...state.takes, made];
  return made;
}

let redrawTakes = null;
// Recordings of the whole song, from before each track kept its own takes, or brought in from a file. With one there is no choice.
const versions = take => takesIn(take.songId).length > 1 && takesButton(take);
const takesButton = take => h('button.takename', { 'aria-label': `${take.title}. Choose a take`, onclick: takesMenu }, h('span', {}, take.title), take.favorite && goldRecord(), h('i', {}, '▾'));
function takesMenu() {
  const close = () => document.querySelector('.takelist')?.closest('dialog').close();
  const draw = sheet('Takes', () => takesList(close), () => { redrawTakes = null; });
  // Kept up to date while it is open, and shut once there is nothing in it.
  redrawTakes = () => takesIn(state.song).length ? draw() : close();
}
function takesList(close) {
  return h('div.card.takelist', {}, takesIn(state.song).map(t => {
    const here = t.id === state.take, facts = [when(t.created), state.listening.has(t.id) ? 'Listening…' : [t.key && keyName(t.key), t.bpm && `${t.bpm} BPM`, layersOf(t).length && `${layersOf(t).length + 1} layers`]].flat().filter(Boolean);
    return swipeRow(h(`div.take.row${here ? '.here' : ''}`, {},
      h('button.item.grow', { 'aria-current': String(here), onclick: () => { close(); if (!here) { state.take = t.id; render(); } } },
        h('span.row', {}, h('b.grow', {}, t.title, t.favorite && [' ', h('span', { role: 'img', 'aria-label': 'Favourite' }, goldRecord())]), h('span.soft.nums', {}, clock(fullLength(t)))),
        h('span.soft', {}, facts.join('  ·  ')),
        t.marks.length > 0 && h('span.strip', {}, spans(t).map(s => h('i', { style: `left:${s.start / t.duration * 100}%;width:${(s.end - s.start) / t.duration * 100}%;background:${SECTIONS[s.kind][1]}` })))),
      h('button.accent.more', { 'aria-label': `More for ${t.title}`, onclick: () => takeMenu(t) }, '•••')),
      h('button.fav', { onclick: () => toggleFavorite(t) }, goldRecord(), t.favorite ? 'Unfavourite' : 'Favourite'),
      h('button.bin', { onclick: () => { closeSwiped(); deleteTake(t); } }, icon(BIN), 'Delete'));
  }));
}
const toggleFavorite = take => { take.favorite = !take.favorite; saveTake(take); render(); };
// A row that slides left to uncover its buttons. Up and down still scrolls the page.
let closeSwiped = () => {};
function swipeRow(row, ...buttons) {
  const hidden = h('div.acts', { inert: true }, buttons), box = h('div.swipe', {}, hidden, row), width = 88 * buttons.length;
  let start = null, dragging = false, opened = false, x = 0;
  const slide = to => { x = to; row.style.transform = to ? `translateX(${to}px)` : ''; };
  const settle = on => { opened = on; hidden.inert = !on; box.classList.toggle('open', on); row.classList.remove('dragging'); slide(on ? -width : 0); };
  const close = () => settle(false);
  const release = () => {
    if (start && dragging) settle(opened ? x < 30 - width : x < -40);
    start = null;
  };
  row.addEventListener('pointerdown', e => { dragging = false; start = e.isPrimary && !e.button ? { x: e.clientX, y: e.clientY } : null; });
  row.addEventListener('pointermove', e => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!dragging) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      dragging = true;
      if (closeSwiped !== close) { closeSwiped(); closeSwiped = close; }
      row.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
    }
    slide(Math.min(0, Math.max(-width - 16, (opened ? -width : 0) + dx)));
  });
  // Otherwise a quick slide counts as a scroll, and the browser ignores the next tap to stop it.
  row.addEventListener('touchmove', e => { if (dragging && e.cancelable) e.preventDefault(); }, { passive: false });
  row.addEventListener('pointerup', release);
  row.addEventListener('pointercancel', release);
  // Letting go of a slide isn't a tap, and tapping an open row only closes it.
  row.addEventListener('click', e => {
    if (!opened && !(dragging && e.detail)) return;
    e.stopPropagation(); e.preventDefault();
    if (!dragging) close();
  }, true);
  return box;
}
function takeMenu(take) {
  const choice = (label, act, style = '') => h(`button.link${style}`, { onclick: e => { e.target.closest('dialog').close(); act(); } }, label);
  sheet(take.title, () => [
    choice([goldRecord(), take.favorite ? 'Remove favourite' : 'Favourite'], () => toggleFavorite(take)),
    choice([shareArt(), 'Share'], () => shareSheet(take)),
    choice('Details', () => takeSheet(take)), choice('Delete', () => deleteTake(take), '.danger')]);
}
async function deleteTake(take, name = take.title) {
  if (!await ask(`Delete “${name}”?`, { text: 'This can’t be undone.', actions: [['Delete recording', true, 'danger']] })) return;
  try { await removeTake(take); open(state.song, state.take); } catch (error) { failed(error); }
}
function takeSheet(take) {
  sheet('Take details', draw => {
    const move = h('select', { onchange: async e => {
      let to = e.target.value || null;
      if (to === 'new') {
        const title = await ask('Start a session', { field: '', actions: [['Create', true]] });
        if (title === null) return draw();
        to = (await addSong(title)).id;
      }
      await moveTake(take, to);
      open(to, take.id);
      draw();
    } }, state.songs.map(s => h('option', { value: s.id, selected: s.id === take.songId }, s.title)), h('option', { value: 'new' }, 'New session…'));
    return [h('input.title', { type: 'text', value: take.title, 'aria-label': 'Take title', onchange: e => { take.title = e.target.value.trim() || 'Untitled'; saveTake(take); } }),
      state.listening.has(take.id) ? h('div.row.line.soft', {}, 'Listening for key and tempo…') : [keyPicker(take.key, key => { take.key = key; saveTake(take); }),
        take.bpm ? tempoControls(take.bpm, bpm => { take.bpm = bpm; saveTake(take); draw(); }) : h('button.accent', { onclick: () => { take.bpm = 100; saveTake(take); draw(); } }, 'Set tempo')],
      h('label.row.line', {}, 'Session', move),
      h('textarea', { rows: 3, value: take.notes, placeholder: 'Notes: tuning, voicing, what to fix', 'aria-label': 'Notes', oninput: e => { take.notes = e.target.value; saveTake(take); } })];
  }, () => { if (findTake(take.id)) render(); });
}
const needTake = what => h('div.empty', {}, h('b', {}, 'No tape on the machine'), `Record something, or pick a take, ${what}.`);
const mixPanel = (song, take) => {
  if (!take) return [needTake('then balance it and stack harmonies on it')];
  if (state.channel === 'master') return [masterPage(take)];
  if (state.channel === 'graphic') { player.edit(null); return [graphicPage(take)]; }
  const channel = [take, ...layersOf(take)].find(c => c === state.channel);
  player.edit(channel || 'mixer');
  return [calmly(channel ? channelPage(take, channel) : mixer(take))];
};
const channelName = (take, channel) => channel === take ? channel.channelName || 'Track 1' : channel.name;
const mixChanged = take => { saveTake(take); remember(take, 'the mix', 'mix'); player.load(); };

// ---- Undo ----
// Each step holds what a take was like before. The sound itself is never thrown away by a change, only put in `trash`, which is
// emptied the next time the app opens.
const CHANGES = ['layers', 'others', 'sound', 'number', 'offset', 'duration', 'sampleRate', 'peaks', 'muted', 'volume', 'pan', 'fx', 'master', 'finish', 'fade', 'channelName', 'raised', 'cleaned', 'late', 'made', 'called', 'by', 'drums', 'beat'];
const seen = new Map();
let undone = [], steps = [];
const pictureOf = take => structuredClone(Object.fromEntries(CHANGES.map(k => [k, take[k]])));
// Called once a take is on screen, and after every change to it. Turning one knob is one step, however far it goes.
function remember(take, what, kind) {
  const before = seen.get(take.id), now = pictureOf(take), last = steps.at(-1);
  seen.set(take.id, now);
  if (!what || !before || JSON.stringify(before) === JSON.stringify(now)) return;
  if (kind && last?.kind === kind && last.take === take.id && Date.now() - last.at < 1200) last.at = Date.now();
  else steps.push({ take: take.id, before, what, kind, at: Date.now() });
  steps = steps.slice(-40);
  undone = [];
  showUndo();
}
// The sound itself was changed, so steps from before it no longer fit.
function forget(take) { steps = steps.filter(s => s.take !== take.id); undone = []; seen.set(take.id, pictureOf(take)); showUndo(); }
function binned(ids) { prefs.trash = [...new Set([...(prefs.trash || []), ...ids])]; savePrefs(); }
async function emptyTrash() {
  const used = new Set(state.takes.flatMap(soundsOf).concat(state.takes.map(t => t.id)));
  for (const id of prefs.trash || []) if (!used.has(id)) await db.deleteAudio(id);
  if (prefs.trash?.length) { prefs.trash = []; savePrefs(); }
}
async function stepBack(from, to, word) {
  if (active) return;
  const step = from.pop();
  if (!step) return;
  try {
    if (step.added) {
      // A whole new take of the song: off the list, or back on it.
      const gone = from === steps;
      if (gone) { await db.shelve(step.added.id); binned(soundsOf(step.added)); state.takes = state.takes.filter(t => t !== step.added); }
      else { await db.put('takes', step.added); state.takes.push(step.added); }
      to.push(step);
      open(step.added.songId, gone ? step.was : step.added.id, { tab: state.tab, step: false });
    } else {
      const take = findTake(step.take);
      if (!take) return showUndo();
      const now = pictureOf(take);
      Object.assign(take, structuredClone(step.before));
      binned([...now.layers || [], ...now.others || [], ...(now.layers || []).flatMap(l => l.others || [])].map(c => c.id).filter(id => !soundsOf(take).includes(id)));
      await db.put('takes', take);
      seen.set(take.id, structuredClone(step.before));
      to.push({ ...step, before: now });
      if (state.take !== take.id || state.song !== take.songId) open(take.songId, take.id, { tab: state.tab, step: false });
      else { player.solo.clear(); state.channel = null; player.load(); render(); }
    }
    toast(`${word}: ${step.what}.`);
  } catch (error) { from.push(step); failed(error); }
  showUndo();
}
const undo = () => stepBack(steps, undone, 'Undid'), redo = () => stepBack(undone, steps, 'Put back');
const BACK = 'M9 5L4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3', AGAIN = 'M15 5l5 5-5 5M20 10H10a5 5 0 0 0 0 10h3';
function undoKeys() {
  return h('div.undo', {}, h('button.back1', { 'aria-label': 'Undo', onclick: undo }, icon(BACK)), h('button.again1', { 'aria-label': 'Redo', onclick: redo }, icon(AGAIN)));
}
function showUndo() {
  const box = document.querySelector('.undo');
  if (!box) return;
  box.children[0].disabled = !steps.length;
  box.children[1].hidden = !undone.length;
}

// The desk: every channel standing side by side, and the master at the end.
const TURN = 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M20.5 8a9 9 0 0 1 0 8M3.5 16a9 9 0 0 1 0-8';
const PADLOCK = 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3';
function mixer(take) {
  const meters = [], status = h('p.mixing', { role: 'status' });
  let slow;
  player.busy = on => { clearTimeout(slow); if (on) slow = setTimeout(() => { status.textContent = 'Mixing…'; }, 250); else status.textContent = ''; };
  // The lock keeps every fader where it is, so that a finger on its way along the channels moves none of them.
  const lock = h('button.send.lock', { 'aria-label': 'Lock the faders', onclick: () => { prefs.locked = !prefs.locked; savePrefs(); showLock(); } }, icon(PADLOCK), h('span', {}, 'Lock'));
  const refused = () => { lock.classList.remove('nudged'); void lock.offsetWidth; lock.classList.add('nudged'); };
  const column = (label, value, change, level, turn) => {
    const needle = meter(), { el, text } = fader(label, value, change, turn, { locked: () => prefs.locked, refused });
    meters.push([needle, level]);
    return [h('div.throw', {}, el, needle), text];
  };
  const effect = (channel, kind, short, long) => { const on = channel.fx?.[kind]?.on; return h(`button.send${on ? '.lit' : ''}`, { 'aria-label': `${long} on ${channelName(take, channel)}, ${on ? 'on' : 'off'}`, onclick: () => openChannel(channel, kind) }, h('i'), h('span.short', {}, short), h('span.letter', {}, short[0])); };
  const openChannel = (channel, kind) => { state.channel = channel; state.rack = `${channel.id} ${kind}`; render(); scrollTo(0, 0); };
  const strip = channel => {
    const name = channelName(take, channel), all = channelTakes(channel), soloed = player.solo;
    const flip = (label, letter, kind, on, act) => { const el = h(`button.flip.${kind}`, { 'aria-label': `${label} ${name}`, 'aria-pressed': String(on), onclick: () => el.setAttribute('aria-pressed', String(act())) }, letter); return el; };
    return h('div.channel', { role: 'group', 'aria-label': name },
      h('button.pick', { 'aria-label': `${name}, ${takeName(channel)}, ${all.length} in all. Takes`, 'aria-haspopup': 'menu', onclick: e => takesDrop(e.currentTarget, take, channel) }, h('span', {}, takeName(channel)), h('i', {}, '▾')),
      effect(channel, 'eq', 'EQ', 'Equalizer'), effect(channel, 'comp', 'Comp', 'Compressor'), effect(channel, 'reverb', 'Verb', 'Reverb'),
      h('div.flips', {},
        flip('Mute', 'M', 'mute', !!channel.muted, () => { channel.muted = !channel.muted; player.turn(); mixChanged(take); return channel.muted; }),
        flip('Solo', 'S', 'solo', soloed.has(channel), () => { if (!soloed.delete(channel)) soloed.add(channel); player.turn(); player.load(); return soloed.has(channel); })),
      dial('Pan', channel.pan || 0, { min: -100, max: 100, step: 5, home: 0, format: v => v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Center', turn: pan => player.turn({ channel, pan }), settle: v => { channel.pan = v; mixChanged(take); } }),
      column(`${name} volume`, channel.volume ?? 1, v => { channel.volume = v; mixChanged(take); }, () => player.levelOf(channel), volume => player.turn({ channel, volume })),
      h('button.tapename', { 'aria-label': `${name}. Name, timing and more`, onclick: () => openChannel(channel, 'more') }, name));
  };
  drawMeters = () => { for (const [el, level] of meters) el.show(level()); };
  const fading = () => take.fade ? `Fade ${take.fade}s` : 'Fade', fade = h(`button.send.fades${take.fade ? '.lit' : ''}`, { 'aria-label': 'Fade-out at the end', 'aria-haspopup': 'menu', onclick: () => dropDown(fade, [0, 1, 2, 3, 4, 5].map(s => [s, s ? `${s} second${s > 1 ? 's' : ''}` : 'No fade-out', '']), take.fade || 0, s => { if ((take.fade || 0) === s) return; take.fade = s; mixChanged(take); render(); }) }, fading());
  const desk = h('div.console', {},
    h('div.lanes', {}, [...tracksOf(take).values()].map(strip)),
    h('div.channel.master', { role: 'group', 'aria-label': 'Master' }, h(`button.send${equalized(take.finish) ? '.lit' : ''}`, { 'aria-label': `Graphic EQ on the whole song, ${equalized(take.finish) ? 'on' : 'off'}`, onclick: () => { state.channel = 'graphic'; render(); scrollTo(0, 0); } }, h('i'), 'EQ'), h(`button.send.finishing${polished(take.finish) ? '.lit' : prefs.plus ? '' : '.locked'}`, { 'aria-label': prefs.plus || polished(take.finish) ? `Finish the song, ${polished(take.finish) ? 'on' : 'off'}` : 'Finish the song, in Pro', onclick: () => { if (!prefs.plus && !polished(take.finish)) return proSheet('Smart mastering', () => { state.channel = 'master'; render(); scrollTo(0, 0); }); state.channel = 'master'; render(); scrollTo(0, 0); } }, prefs.plus || polished(take.finish) ? h('i') : proTag(), 'Finish'), fade, lock, column('Master volume', take.master ?? 1, v => { take.master = v; mixChanged(take); }, () => player.level, master => player.turn({ master })), h('span.plate', {}, 'Master')));
  const showLock = () => { desk.classList.toggle('held', !!prefs.locked); lock.classList.toggle('lit', !!prefs.locked); lock.setAttribute('aria-pressed', String(!!prefs.locked)); for (const el of desk.querySelectorAll('.slot-fader')) el.setAttribute('aria-disabled', String(!!prefs.locked)); };
  showLock();
  return h('div', {}, desk, fadeRow(take), status);
}
// How the song ends: as it was played, or faded out over its last seconds.
function fadeRow(take) {
  const el = h('div.fadeout', { role: 'group', 'aria-label': 'Fade-out at the end, in seconds' }), draw = () => el.replaceChildren(
    h('span.grow', {}, 'Fade-out', h('small', {}, take.fade ? h('button', { 'aria-label': 'Hear the end', onclick: () => { player.setLoop(null); player.seek(player.length - take.fade - 3); if (player.stopped) player.toggle(); } }, 'Hear the end ▸') : 'at the end')),
    h('div.secs', {}, [0, 1, 2, 3, 4, 5].map(s => h(`button${(take.fade || 0) === s ? '.on' : ''}`, { 'aria-pressed': String((take.fade || 0) === s), 'aria-label': s ? `${s} second${s > 1 ? 's' : ''}` : 'No fade-out', onclick: () => { if ((take.fade || 0) === s) return; take.fade = s; mixChanged(take); draw(); } }, s ? `${s}s` : 'Off'))));
  draw();
  return el;
}
// The way back from one channel's effects. It stays above the tabs however far down the page is.
const toMixer = () => h('button.tomixer', { onclick: () => { state.channel = null; render(); scrollTo(0, 0); } }, icon(TAB_ICONS.mix), 'Back to mixer');
// The whole song at once: how it is mastered, and the machine it seems to have been played on.
function masterPage(take) {
  const status = h('b.grow.finishtitle.mixing', { role: 'status' }, 'Finish the song'), units = finishUnits({ h, dial }, take, () => mixChanged(take), () => player.report);
  let slow;
  player.busy = on => { clearTimeout(slow); if (on) slow = setTimeout(() => { status.textContent = 'Working on it…'; }, 250); else status.textContent = 'Finish the song'; };
  player.mixed = units.show;
  return h('div.desk', {}, h('div.track', {}, h('div.row', {}, status), units), toMixer());
}
// The graphic equalizer over the master fader.
function graphicPage(take) {
  const status = h('b.grow.finishtitle.mixing', { role: 'status' }, 'Graphic EQ');
  let slow;
  player.busy = on => { clearTimeout(slow); if (on) slow = setTimeout(() => { status.textContent = 'Working on it…'; }, 250); else status.textContent = 'Graphic EQ'; };
  // The sound itself, for the RTA. It is only opened up while it is wanted, as a long song is a lot to hold.
  let blob = null, samples = null;
  const hear = () => {
    if (player?.live?.on) return player.live.heard();
    if (!player?.blob || player.audio.paused) return null;
    if (blob !== player.blob) { const mine = blob = player.blob; mine.slice(44).arrayBuffer().then(b => { if (blob === mine) samples = toMono(new Int16Array(b), mine.sides || 1); }).catch(console.error); }
    return samples && { samples, rate: take.sampleRate, at: player.time };
  };
  return h('div.desk', {}, h('div.track', {}, h('div.row', {}, status), graphicEQ({ h, fit, prefs, save: savePrefs, hear, turning: eq => player.turn(eq) }, take, () => mixChanged(take))), toMixer());
}
// One channel to itself, for its effects, its name and its timing.
function channelPage(take, channel) {
  const layer = channel !== take;
  const more = () => {
    const box = h('div.row'), draw = () => box.replaceChildren(h('div.grow', {}, stepper('Timing', Math.round((channel.offset || 0) * 1000), -500, 500, 5, v => { channel.offset = v / 1000; draw(); mixChanged(take); }, v => `${v} ms`)));
    draw();
    const boost = h('button.accent', { onclick: async () => {
      boost.disabled = true;
      try { const up = await raise(take, channel); if (up) { forget(take); mixChanged(take); render(); } toast(up ? `Turned up by ${up} dB.` : 'It’s already at a good level.'); } catch (error) { failed(error); }
      boost.disabled = false;
    } }, 'Bring up a quiet recording');
    return [boost, box, h('p.soft', {}, 'Too late? Go down. Too early? Go up.'),
      (layer || channel.number > 1) && h('button.accent', { onclick: () => soundCheck({ label: `Line up “${channelName(take, channel)}” as well`, act: (trip, old) => {
        // Layers from before the sound check have no note of how far they were moved.
        channel.offset = -Math.round((trip - (channel.late ?? old)) * 1000) / 1000;
        mixChanged(take);
        render();
        toast(`Moved by ${Math.round(channel.offset * 1000)} ms.`.replace('-', '−'));
      } }) }, 'Line it up with a sound check'), layer && h('button.danger', { 'aria-label': `Delete ${channel.name}`, onclick: async () => {
      if (!await ask(`Delete “${channel.name}”?`, { text: channel.others?.length ? 'All of its takes go with it. The other channels are kept.' : 'The other channels are kept.', actions: [['Delete channel', true, 'danger']] })) return;
      const gone = [channel.id, ...(channel.others || []).map(o => o.id)];
      take.layers = layersOf(take).filter(l => l !== channel);
      if (!take.layers.length) take.muted = false;
      player.solo.delete(channel);
      binned(gone);
      try { await db.put('takes', take); remember(take, `deleting ${channel.name}`); } catch (error) { failed(error); }
      player.load();
      state.channel = null;
      render();
    } }, 'Delete channel')].filter(Boolean);
  };
  return h('div.desk', {}, h('div.track', {}, h('div.row', {},
    h('input.tapename.grow', { type: 'text', value: channelName(take, channel), 'aria-label': 'Channel name', onchange: e => { const name = e.target.value.trim(); if (layer) channel.name = name || 'Layer'; else channel.channelName = name; saveTake(take); } })),
    rack({ h, fit, dial, cut: () => player?.cutOf(channel) || 0, prefs, save: savePrefs, hear: () => player?.hearOf(channel) }, channel, state, () => mixChanged(take), more, fx => player.turn(fx))), toMixer());
}
// ---- The keyboard ----
// It has a tab of its own. Record takes down what is played on it there, straight from the instrument and not through the microphone.
let keys = null;
function partName(take, track, name) {
  const others = new Set([...tracksOf(take)].filter(([n]) => n !== track).map(([, c]) => channelName(take, c)));
  let free = name;
  for (let i = 2; others.has(free); i++) free = `${name} ${i}`;
  return free;
}
// While the keys are open, buttons answer as the finger leaves them. A phone can be slow to make a click of a tap just after it has
// been turned, or while other fingers are down, and the keys themselves never wait for one.
function quickTaps() {
  const downs = new Map();
  const start = e => { for (const t of e.changedTouches) { const button = t.target.closest?.('button'); if (button) downs.set(t.identifier, { button, x: t.clientX, y: t.clientY, at: performance.now() }); } };
  const end = e => {
    for (const t of e.changedTouches) {
      const down = downs.get(t.identifier);
      downs.delete(t.identifier);
      if (!down || e.type === 'touchcancel' || !e.cancelable || !down.button.isConnected || down.button.disabled || performance.now() - down.at > 700 || Math.hypot(t.clientX - down.x, t.clientY - down.y) > 12) continue;
      // The phone's own click is not wanted as well.
      e.preventDefault();
      down.button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX: t.clientX, clientY: t.clientY }));
    }
  };
  document.addEventListener('touchstart', start, { capture: true, passive: true });
  for (const name of ['touchend', 'touchcancel']) document.addEventListener(name, end, { capture: true, passive: false });
  return () => { document.removeEventListener('touchstart', start, true); for (const name of ['touchend', 'touchcancel']) document.removeEventListener(name, end, true); };
}
function openKeys() {
  if (keys || active) return;
  const context = openPlayer(), instrument = new Instrument(context), wait = h('p.fetching', { role: 'status', hidden: true });
  // The recordings for the keys on show come first.
  let asks = 0, slow = 0;
  const shown = async notes => {
    const ask = ++asks, kind = instrument.kind;
    clearTimeout(slow);
    slow = setTimeout(() => { wait.textContent = `Getting the ${{ bass: 'bass', electric: 'electric piano' }[kind] || 'grand piano'}…`; wait.hidden = false; }, 350);
    const all = await instrument.load(notes, kind);
    if (ask !== asks) return;
    clearTimeout(slow);
    wait.hidden = true;
    if (!all && keys?.instrument === instrument) toast('The full sound needs the internet the first time. A simpler one will do until then.');
  };
  const size = () => prefs.keyWidth, upper = keybed({ h, instrument, size }), bed = keybed({ h, instrument, size, built: next => upper.show(next), shown: () => shown([...panel.querySelectorAll('.keybed [data-midi]')].map(k => +k.dataset.midi)) });
  // A part of its own, not another go at the singing or at a different instrument.
  const fresh = () => { const take = findTake(state.take), on = tracksOf(take); if (take && on.has(state.track)) aimAt(freeTrack(on)); };
  const aimAt = n => {
    const song = findSong(state.song);
    if (n > 24) return;
    // More tracks than the machine has: it gets a bigger one.
    if (n > machineSize(song, tracksOf(findTake(state.take)))) { song.tracks = SIZES.find(size => size >= n); saveSong(song); }
    state.track = n;
  };
  fresh();
  // For a guitar that is flat or sharp: up to a half step either way from what the tuner goes by, in hundredths of one.
  const retune = () => { instrument.a4 = prefs.a4 * 2 ** (prefs.tune / 1200); };
  const tune = dial('Tune', prefs.tune, { named: true, min: -100, max: 100, step: 1, home: 0, format: v => v ? `${v < 0 ? '−' : '+'}${Math.abs(v)}¢` : 'In tune', turn: v => { prefs.tune = v; retune(); }, settle: savePrefs });
  tune.classList.add('tube', 'tune');
  // To sit the keys with the other tracks as you play. It doesn't go down to nothing, or they would seem broken the next time.
  const loud = dial('Volume', prefs.keysHeard, { named: true, min: 5, max: 100, step: 5, home: 100, format: v => `${v}%`, turn: v => { prefs.keysHeard = v; instrument.setLoudness(v / 100); told ||= toast('Only how loud you hear the keys. They record at full level.') || true; }, settle: savePrefs });
  let told = false;
  loud.classList.add('tube', 'loud');
  instrument.setLoudness(prefs.keysHeard / 100);
  // A list that came from somewhere else could be the wrong length.
  const bars = Array.isArray(prefs.drawbars) && prefs.drawbars.length === PULLED.length ? [...prefs.drawbars] : [...PULLED];
  bars.forEach((v, i) => instrument.setBar(i, v));
  const drawn = drawbars({ h, bars, moved: (i, v) => instrument.setBar(i, v), settled: () => { prefs.drawbars = [...bars]; savePrefs(); } });
  const extra = h('button.extra'), down = h('button.octave', { 'aria-label': 'Octave down' }, '◀'), up = h('button.octave', { 'aria-label': 'Octave up' }, '▶'), where = h('button.onto', { 'aria-haspopup': 'menu', onclick: () => {
    const take = findTake(state.take), on = tracksOf(take), size = machineSize(findSong(state.song), on);
    dropDown(where, Array.from({ length: size }, (_, i) => [i + 1, `Track ${i + 1}`, on.has(i + 1) ? `${channelName(take, on.get(i + 1))}. Adds a take` : findSong(state.song)?.names?.[i + 1] || 'Empty']), state.track, n => { state.track = n; render(); });
  } });
  const show = from => bed.show(from), sizes = h('button.pitch.size', { 'aria-haspopup': 'menu', onclick: () => dropDown(sizes, Object.entries(KEY_SIZES).map(([id, { label, about }]) => [id, label, about]), prefs.keyWidth, id => { prefs.keyWidth = id; savePrefs(); show(bed.first); draw(); }) }, 'Size ▾');
  const kinds = h('div.kinds', { role: 'group', 'aria-label': 'Instrument' });
  const firsts = {}, locked = kind => kind !== 'piano' && !prefs.plus;
  const tube = dial('Tube', prefs.tube, { named: true, min: 0, max: 100, step: 5, home: 0, format: v => `${v}%`, turn: v => { prefs.tube = v; instrument.setTube(v / 100); }, settle: savePrefs });
  tube.classList.add('tube');
  const pulse = dial('Tremolo', prefs.tremolo, { named: true, min: 0, max: 100, step: 5, home: 35, format: v => `${v}%`, turn: v => { prefs.tremolo = v; instrument.setTremolo(v / 100); }, settle: savePrefs });
  pulse.classList.add('tube', 'pulse');
  instrument.setTremolo(prefs.tremolo / 100);
  instrument.setTube(prefs.tube / 100);
  const draw = () => {
    const { kind } = instrument, { low, high, extra: word } = SOUNDS[kind], lit = kind === 'organ' ? instrument.spin : instrument.sustain;
    panel.dataset.kind = kind;
    kinds.replaceChildren(...Object.entries(SOUNDS).map(([id, s]) => h(`button${locked(id) ? '.locked' : ''}`, { 'aria-pressed': String(id === kind), onclick: () => locked(id) ? proSheet('E-Piano, bass and organ', () => choose(id)) : choose(id) }, s.label, locked(id) && proTag())));
    retune(); drawn.hidden = kind !== 'organ'; sign.hidden = kind === 'organ';
    sizes.setAttribute('aria-label', `Key size: ${KEY_SIZES[prefs.keyWidth].label}. Change`);
    tube.hidden = kind !== 'organ'; pulse.hidden = kind !== 'electric'; extra.hidden = !word; extra.textContent = word || ''; extra.setAttribute('aria-pressed', String(lit));
    down.disabled = bed.first <= low; up.disabled = bed.first + 12 > high;
  };
  // The sustain is let go of between instruments. The organ has no pedal to do it with.
  const choose = kind => { if (kind === instrument.kind) return; if (!active) fresh(); firsts[instrument.kind] = bed.first; instrument.setSustain(false); instrument.quiet(); instrument.kind = prefs.keys = kind; savePrefs(); show(firsts[kind] ?? SOUNDS[kind].from); draw(); if (!active) render(); };
  // Answers a second finger while others hold keys down, when a phone sends no click. A click with no finger is a keyboard's.
  const tapped = (button, fn) => { button.addEventListener('pointerdown', e => { e.preventDefault(); if (!button.disabled) fn(); }); button.addEventListener('click', e => { if (!e.detail) fn(); }); };
  tapped(extra, () => { if (instrument.kind === 'organ') instrument.setSpin(!instrument.spin); else instrument.setSustain(!instrument.sustain); draw(); });
  tapped(down, () => { show(bed.first - 12); draw(); });
  tapped(up, () => { show(bed.first + 12); draw(); });
  // Says so each time the keys are opened, until the phone has been turned with them open.
  const upright = matchMedia('(orientation: portrait) and (pointer: coarse)'), turned = () => { if (upright.matches) return; tip?.remove(); prefs.turnedKeys = true; savePrefs(); };
  const tip = upright.matches && !prefs.turnedKeys ? toast(h('span.turntip', {}, icon(TURN), 'Turn your phone sideways for more room')) : null;
  if (tip) upright.addEventListener('change', turned);
  const sign = h('div.fallboard', { 'aria-hidden': 'true' }, 'Songreel');
  const panel = h('section.keys', { 'aria-label': 'Keyboard' }, h('div.keybar', {}, h('div.row.keytop', {}, kinds, where),
    h('div.row.keytools', {}, down, up, sizes, tune, loud, tube, pulse, extra)), sign, drawn, h('div.upper', {}, upper.el), bed.el, wait);
  keys = { context, out: instrument.out, panel, instrument, get name() { return SOUNDS[instrument.kind].name; },
    refresh() { where.textContent = `Track ${state.track} ▾`; },
    close() { panel.remove(); unquick(); document.body.classList.remove('haskeys'); upright.removeEventListener('change', turned); tip?.remove(); bed.close(); upper.close(); context.close(); } };
  // A swipe along the keys plays them. One that starts on the wood beside them must not be taken for the phone's own swipe back.
  panel.addEventListener('touchstart', e => { if (!e.target.closest('button, .knob')) e.preventDefault(); }, { passive: false });
  const unquick = quickTaps();
  document.body.append(panel);
  document.body.classList.add('haskeys');
  instrument.kind = SOUNDS[prefs.keys] && !locked(prefs.keys) ? prefs.keys : 'piano';
  show(SOUNDS[instrument.kind].from);
  draw();
}
// Whatever goes wrong in putting the keys away, the page that was asked for still opens.
function closeKeys() { const was = keys; keys = null; try { was.close(); } catch (error) { console.error(error); } }
// Names a track: type one, or tap one of the usual ones. An empty track can be named before anything is on it (song.names).
const PARTS = ['Voice', 'Harmony', 'Guitar', 'Bass', 'Piano', 'Electric piano', 'Organ', 'Drums', 'Shaker', 'Claps'];
function nameDrop(button, song, take, n) {
  const on = tracksOf(take), channel = on.get(n), now = channel ? channelName(take, channel) : song.names?.[n] || '', plain = now === `Track ${n}` ? '' : now;
  const others = new Set([...Object.entries(song.names || {}).filter(([k]) => !on.has(+k) && +k !== n).map(([, name]) => name), ...[...on].filter(([k]) => k !== n).map(([, c]) => channelName(take, c))].map(x => x.toLowerCase()));
  // A second guitar is Guitar 2.
  const free = part => { let name = part; for (let i = 2; others.has(name.toLowerCase()); i++) name = `${part} ${i}`; return name; };
  let done = false;
  const set = name => {
    if (done) return;
    done = true;
    if (name === plain) return;
    if (channel === take && take) take.channelName = name; else if (channel) channel.name = name || `Track ${n}`;
    if (channel) { saveTake(take); remember(take, 'the name of a track'); }
    song.names = { ...song.names, [n]: name };
    if (!name) delete song.names[n];
    saveSong(song);
  };
  const field = h('input', { type: 'text', value: plain, maxLength: 30, placeholder: `Name track ${n}`, enterKeyHint: 'done', 'aria-label': `Name for track ${n}`, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); dialog.close(); } } });
  const dialog = dropFrom(button, h('div.naming', {}, field, h('div.parts', {}, PARTS.map(free).map(name => h('button', { onclick: () => { set(name); dialog.close(); } }, name)))), () => { set(field.value.trim()); if (!active) render(); });
}
// Every take recorded on a channel, in a menu under its button. Tapping one plays it instead, and the pencil names it.
function takesDrop(button, take, channel) {
  let naming = null, named = false;
  const list = h('div.card.choosetake', {});
  const keep = () => {
    if (!naming) return;
    const { t, field } = naming, was = t.called || '', now = field.value.trim();
    naming = null;
    const called = now === `Take ${t.number}` ? '' : now;
    if (called === was) return;
    (t.chosen ? channel : channel.others.find(o => o.id === t.id)).called = called;
    saveTake(take); remember(take, 'the name of a take');
    named = true;
  };
  const rename = t => {
    keep();
    const field = h('input.grow', { type: 'text', value: takeName(t), maxLength: 30, enterKeyHint: 'done', 'aria-label': `Name for take ${t.number}`, onkeydown: e => { if (e.key === 'Enter') field.blur(); }, onblur: () => { if (naming?.field === field) { keep(); draw(); } } });
    naming = { t, field };
    draw();
    field.focus(); field.select();
  };
  const remove = async t => {
    dialog.close();
    const name = takeName(t), { others = [] } = channel, next = others.reduce((a, b) => !a || b.number > a.number ? b : a, null), [track, below] = [...tracksOf(take)].find(([, c]) => c !== take) || [];
    // The only thing there is: the whole recording goes.
    if (t.chosen && !next && channel === take && !below) return deleteTake(take, name);
    const text = !t.chosen ? 'The other takes are kept.' : next ? `${takeName(next)} will play instead.` : channel !== take || !track ? 'This track will be empty. The others are kept.' : `“${channelName(take, below)}” moves up to track 1.`;
    if (!await ask(`Delete “${name}”?`, { text: `${text} Undo brings it back.`, actions: [['Delete take', true, 'danger']] })) return;
    if (t.chosen && next) chooseTake(take, channel, next.id);
    if (!t.chosen || next) channel.others = channel.others.filter(o => o.id !== t.id);
    else if (channel !== take) { take.layers = layersOf(take).filter(l => l !== channel); if (!take.layers.length) take.muted = false; }
    else {
      moveUp(take, below);
      const names = findSong(take.songId)?.names;
      if (names && track) { delete names[track]; saveSong(findSong(take.songId)); }
    }
    if (![take, ...layersOf(take)].includes(state.channel)) state.channel = null;
    player?.solo.clear();
    binned([t.id]);
    try { await db.put('takes', take); remember(take, `deleting ${name}`); } catch (error) { failed(error); }
    player?.load();
    render();
    undoBar(`Deleted ${name}.`, undo);
  };
  const draw = () => list.replaceChildren(...channelTakes(channel).map(t => h('div.row', {},
    naming?.t.id === t.id ? naming.field : h('button.grow', { 'aria-pressed': String(!!t.chosen), onclick: () => { if (!t.chosen) { chooseTake(take, channel, t.id); mixChanged(take); named = true; } dialog.close(); } }, h('i', {}, t.chosen ? '✓' : ''), h('b', {}, takeName(t), friendOf(t) && h('small', {}, ` ${friendOf(t)}`))),
    h('button.rename', { 'aria-label': `Rename ${takeName(t)}`, onclick: () => { if (naming?.t.id === t.id) naming.field.blur(); else rename(t); } }, icon(PENCIL)),
    h('button.danger', { 'aria-label': `Delete ${takeName(t)}`, onclick: () => remove(t) }, icon(BIN)))));
  draw();
  const dialog = dropFrom(button, list, () => { keep(); if (named && !active) render(); });
}
const sectionChips = pick => h('div.chips', {}, Object.entries(SECTIONS).map(([kind, [label, color]]) => h('button', { style: `--c:${color}`, 'data-kind': kind, onclick: () => pick(kind) }, label)));

// ---- Recording ----

// Records a new take, or a layer on top of the take given.
const soundCheck = after => { player?.audio.pause(); stopTuner(); lineUp({ h, sheet, stepper, prefs, save: savePrefs, after }); };
// The phone only tells the names of its microphones while one is on, so it is turned on for a moment to ask.
async function pickMic() {
  if (active) return;
  player?.audio.pause();
  stopTuner();
  let names, problem = '';
  const look = async () => {
    try { const mic = await openMic(prefs.natural); try { names = await micsSeen(); } finally { mic.close(); } } catch (error) { console.error(error); names = []; problem = micProblem(error); }
    draw();
  };
  const pick = name => { if (name === (prefs.mic || '')) return; prefs.mic = name; useMic(name); savePrefs(); draw(); };
  const choice = (name, label, about) => { const on = name === (prefs.mic || ''); return h(`button.choice${on ? '.ready' : ''}`, { 'aria-pressed': String(on), onclick: () => pick(name) }, h('b', {}, `${label}${on ? ' ✓' : ''}`), about && h('span.soft', {}, about)); };
  const draw = sheet('Microphone', () => [
    problem ? h('p.warn', { role: 'alert' }, problem) : !names ? h('p.soft', { role: 'status' }, 'Looking for microphones…') : [
      choice('', 'Automatic', 'Your phone picks. With headphones in, that’s often the one on the headphones.'),
      names.map(name => choice(name, name)),
      prefs.mic && !names.includes(prefs.mic) && choice(prefs.mic, prefs.mic, 'Not connected, so your phone picks for now.'),
      h('p.soft', {}, 'The phone’s own microphone usually sounds fuller than one on headphones. After changing this, do the sound check again before recording a layer.'),
      h('p.soft', {}, 'If the sound moves from your headphones to the speaker, go back to Automatic. Some phones do that with Bluetooth.')]], () => { if (!state.song && !active) render(); });
  await look();
}
// Asked once, at the first recording. After that it is in Settings. Gives back whether to go ahead.
async function askMic() {
  if (prefs.micAsked || prefs.mic || state.takes.length) return true;
  const how = await ask('Which microphone?', { text: 'Your phone’s own usually sounds best. With headphones in, your phone may use theirs instead unless you choose. If it asks to allow the microphone, tap Allow.', actions: [['Let my phone decide', 'auto', 'primary'], ['Choose a microphone', 'pick']] });
  if (!how) return false;
  prefs.micAsked = true; savePrefs();
  if (how === 'pick') pickMic();
  return how === 'auto';
}
// again: a channel of that take to record once more, in place of a new layer.
// The part that goes round while a track is recorded, if a loop is set and there is something else to hear. Each time round is a take of its own.
const loopFor = (over, again) => over && player?.take === over && player.loop && player.loop[1] - player.loop[0] >= 1.5 && !(again && isDrums(again)) && [over, ...layersOf(over)].some(c => c !== again && !c.muted) ? player.loop : null;
async function record(songId, over, again, track = over && !again ? freeTrack(tracksOf(over)) : null) {
  if (active) return;
  const played = keys;
  if (!played && !await askMic()) return;
  keepSafe();
  if (!played && over && !(again ? !layersOf(over).length : onlyDrums(over)) && prefs.lag === undefined && !prefs.lagAsked) {
    const how = await ask('Line up your layers first?', { text: 'Headphones play a little late. A 6 second sound check makes your layers land right on time.', actions: [['Do the sound check', 'check', 'primary'], ['Record now', 'go']] });
    if (!how) return;
    prefs.lagAsked = true; savePrefs();
    if (how === 'check') return soundCheck({ label: 'Record the layer', act: () => record(songId, over, again, track) });
  }
  stopTuner();
  stopPreview();
  if (tapping) { endTiming(); render(); }
  if (state.tab === 'tuner') { state.tab = 'record'; render(); }
  active = true;
  scrollTo(0, 0);
  player?.audio.pause();
  endTiming();
  const song = findSong(songId), home = ['record', 'keys'].includes(state.tab) ? state.tab : 'mix';
  // Every other channel plays while one is recorded again.
  const alone = again && !layersOf(over).length, kit = over && drumsOf(over), onDrums = !again && onlyDrums(over), first = !over || alone || onDrums;
  // The drummer also joins in on a later track. Drums that are there already are played live again, so that they count you in and don't stop where they end,
  // unless they were muted or changed. Then they play as they are, along with the other tracks.
  const steady = first || kit || over.clicked, going = loopFor(over, again), loop = going && tidyLoop(going, fullLength(over), (kit || over.clicked) && 60 / drumBpm(song, over, kit));
  let live = !loop && prefs.click && prefs.drummer && (!kit || again !== kit && !kit.muted && asPlayed(kit));
  // Whatever keeps time counts you in, on any track. A click only carries on over tracks that were played to a beat, as it would drift from the others.
  let click = prefs.click ? { bpm: first && !kit ? clickTempo(song) : drumBpm(song, over, kit), beats: kit ? GROOVES[kit.drums].beats : !first && over.clicked && over.beats || song?.beats || prefs.beats, bars: prefs.bars, keepGoing: prefs.drummer ? live : prefs.keepGoing && !!steady } : null;
  if (click && prefs.drummer) {
    const feel = kit?.drums || feelOf(song), slow = new Promise((_, no) => setTimeout(no, 8000, new Error('The drums took too long')));
    click.beats = GROOVES[feel].beats;
    try { Object.assign(click, { feel, kit: await Promise.race([loadKit(), slow]) }); }
    catch (error) { console.error(error); live = false; click.keepGoing = first && !kit; if (!kit) toast(first ? 'The drums couldn’t be fetched, so here’s the click.' : 'The drums couldn’t be fetched, so they only count you in.'); }
  }
  const take = newTake(songId, click ? { bpm: click.bpm, beats: click.beats, clicked: true } : {});
  const number = again && Math.max(...channelTakes(again).map(t => t.number)) + 1;
  const layer = again ? { id: take.id, number, made: Date.now(), offset: loop ? loop[0] : 0, duration: 0, sampleRate: 48000, recording: true } : over && { id: take.id, name: findSong(songId)?.names?.[track] || (played ? partName(over, track, played.name) : `Track ${track}`), track, offset: loop ? loop[0] : 0, volume: 1, duration: 0, sampleRate: 48000, recording: true };
  const sitOut = [again, live && kit].filter(Boolean), others = over ? [over, ...layersOf(over)].filter(c => !sitOut.includes(c)) : [];
  const behind = !others.length ? null : sitOut.length ? await wavOf(over, { without: sitOut, solo: new Set([...player?.take === over ? player.solo : []].filter(c => !sitOut.includes(c))) }).catch(() => player?.blob) : over.fade ? await wavOf(over, { open: true, kept: new Map(player?.kept), solo: player?.take === over ? player.solo : undefined }).catch(() => player?.blob) : await player?.fresh();
  const recording = new Recording(take.id, click, reason => finish(reason), behind, { played, volume: played ? 1 : prefs.backing, natural: prefs.natural, lag: prefs.lag, loop });
  // Where in the song it is, and which time round.
  const place = () => loop && recording.round ? loop[0] + recording.seconds % recording.round : recording.seconds, round = () => recording.round ? Math.floor(recording.seconds / recording.round) : 0;
  let lock = null, frame = 0, ending = false, sung = null, deaf = false;

  const time = h('div.time.nums', {}, '0:00.0'), trace = h('canvas.grow.glass', { style: 'height:56px;width:0' }), warn = h('p.soft.warn', { style: 'text-align:center' }), using = h('p.soft.using'), sign = h('div.sign', { 'aria-hidden': 'true' }, 'Recording');
  const drumming = live && !played && h('canvas.grow.glass', { style: 'height:30px;width:0' });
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
  const top = h('button.fromtop', { disabled: true, 'aria-label': 'From the top. Erases this go and starts again', onclick: () => fromTheTop() }, icon(AROUND), h('span', {}, h('b', {}, 'From the top'), h('small', {}, 'Erase and start again')));
  const idle = (icon, label) => key(icon, label, { disabled: true, 'aria-hidden': 'true' });
  const backing = behind && !played && h('div.card.pad', {}, h('p.phones', {}, h('b', {}, 'Headphones in?'), ' Without them, the first take leaks into this one.'),
    h('label.row', {}, 'Backing volume', h('input', { type: 'range', min: 0, max: 3, step: 0.1, value: prefs.backing, oninput: e => { prefs.backing = +e.target.value; recording.setBacking(prefs.backing); savePrefs(); } })));
  const writing = !loop && !played && song && prefs.singWrite && canListen(), caught = h('p.partial.serif', { role: 'status' });
  const sheetEl = song?.lyrics.trim() && lyricSheet(song.lyrics), words = sheetEl || h('div.gap', {}, writing && caught);
  const followNow = sheetEl && over?.times?.length ? follower(sheetEl, song.lyrics, over.times, () => recording.downbeat && recording.now >= recording.downbeat ? place() : null) : () => {};
  const called = again ? channelName(over, again) : over ? layer.name : '', heading = h('span', {}, again ? `${called}, take ${number}` : over ? `Track ${track}` : song?.title || 'New take');
  const turns = loop && h('p.turns', { role: 'status' }, h('b', {}, `Take ${number || 1}`), h('span', {}, `Loop ${loop.map(t => precise(t).replace(/\.\d$/, '')).join('–')}. Each time round is a new take.`));
  // Laid over the main screen with the machine in exactly the same place, so nothing seems to move.
  const screen = h(`div.recorder${played ? '.keyed' : ''}`, { role: 'dialog', 'aria-label': 'Recording' },
    h('div.top', {}, h('button.accent', { onclick: discard }, 'Discard'), h('span.songname.serif', {}, heading), h('span', { style: 'width:64px' })),
    h('div.machine.face', {}, spools), h('div.machine.base', {}, h('div.deck', {}, lamp, idle('rewind', 'Rewind'), idle('play', 'Play'), !played && stop, key('loop', 'Loop', { disabled: true, 'aria-hidden': 'true', ...(loop && { class: 'down' }) }))),
    sign, turns, played && h('div.stopper', {}, stop), h('div.row.live', {}, time, trace), drumming && h('div.row.drumming', { 'aria-hidden': 'true' }, drumArt(), h('span', {}, GROOVES[click.feel].label), drumming), using, beats, warn, backing || ((!over || onDrums) && !loop && chips) || '', words, top);
  document.body.append(screen);

  function draw() {
    const counting = (click || behind) && recording.now < recording.downbeat;
    sign.classList.toggle('lit', !!recording.mic && !!recording.downbeat && !counting);
    time.textContent = counting ? (click ? 'Count-in' : 'Get ready') : precise(place());
    if (turns) { const now = `Take ${(number || 1) + round()}`; if (turns.firstChild.textContent !== now) { turns.firstChild.textContent = now; turns.classList.remove('fresh'); void turns.offsetWidth; turns.classList.add('fresh'); } }
    if (beats && recording.downbeat) {
      const beat = Math.floor((recording.now - recording.downbeat) * click.bpm / 60), on = ((beat % click.beats) + click.beats) % click.beats;
      [...beats.children].forEach((dot, i) => { dot.style.background = i === on ? (i ? 'var(--accent)' : 'var(--record)') : ''; });
    }
    // The tape has no set length, so the full reel empties ever more slowly.
    spools.show(recording.seconds, 1 - Math.exp(-recording.seconds / 240), recording.level * 0.6, !counting);
    const [c, w, hgt, css] = fit(trace), shown = recording.peaks.slice(-Math.floor(w / 4)), first = recording.peaks.length - shown.length;
    const from = w - shown.length * 4, spot = time => from + (time * 20 - first) * 4, marked = take.marks.map((m, i, all) => [SECTIONS[m.kind][1], Math.max(from, spot(m.time)), all[i + 1] ? spot(all[i + 1].time) : w]).filter(m => m[2] > m[1]);
    if (shown.length) wave(c, shown.map(p => p ** 0.67), { x: from, wide: w - from, middle: hgt / 2, tall: hgt, top: 1, ink: '#f5aa42', inks: marked });
    if (recording.round) for (let i = 1; i < shown.length; i++) if (Math.floor((first + i) / 20 / recording.round) > Math.floor((first + i - 1) / 20 / recording.round)) { c.fillStyle = '#ff6a36'; c.fillRect(from + i * 4 - 1, 0, 2, hgt); }
    if (drumming) {
      const [d, wide, high] = fit(drumming), many = Math.floor(wide / 4), from = Math.max(0, recording.peaks.length - many);
      const beats = []; for (let i = from; i < recording.peaks.length; i++) beats.push(loudAt(click.feel, click.bpm, (i + 0.5) / 20));
      if (beats.length) wave(d, beats, { x: wide - beats.length * 4, wide: beats.length * 4, middle: high / 2, tall: high, top: 1, ink: '#ffc44d' });
    }
    const mic = recording.mic?.stream, name = played ? '' : mic ? micName(mic) + (isWanted(mic) ? '' : ' (your phone chose this one)') : '';
    if (using.textContent !== name) using.textContent = name;
    followNow();
    // Some phones hand the microphone over to the dictation, which would leave the recording silent.
    if (sung && !deaf && recording.seconds > 2.5 && Math.max(...recording.peaks.slice(-40)) < 0.00005) { deaf = true; sung.abandon(); prefs.singWrite = false; savePrefs(); }
    warn.textContent = deaf ? 'No sound is coming in. Tap From the top to start again.' : recording.level > 0.98 ? 'Too loud. Move the phone back a little.' : '';
    frame = requestAnimationFrame(draw);
  }
  function close() {
    active = false;
    cancelAnimationFrame(frame);
    sung?.abandon();
    lock?.release().catch(() => {});
    document.removeEventListener('visibilitychange', returned);
    screen.remove();
  }
  // iPhones stop web recordings when the screen locks. Save what there is.
  function returned() {
    if (document.visibilityState === 'hidden') recording.write();
    else if (recording.mic?.context.state !== 'running') finish('Recording stopped when you left Songreel. Everything up to then is saved.');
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
  // Messed up: this go is thrown away and another begins at once, with the count-in if there is one.
  async function fromTheTop() {
    if (ending) return;
    ending = true;
    top.disabled = stop.disabled = true;
    await recording.stop();
    await dropAudio();
    close();
    record(songId, over, again, track);
  }
  // Forgets a recording that isn't wanted, leaving the take beneath a layer alone.
  async function dropAudio() {
    try {
      if (!over) return await db.deleteTake(take.id);
      if (again) again.others = again.others?.filter(o => o !== layer);
      else over.layers = layersOf(over).filter(l => l !== layer);
      await db.put('takes', over);
      await db.deleteAudio(layer.id);
    } catch (error) { failed(error); }
  }
  // Cuts the recording into a take for each time round. On a track that had something already, each is that with the new part in its place.
  // Gives back how many there are. The last whole one is the one in use.
  async function keepRounds() {
    const raw = await int16Of(layer.id), rate = layer.sampleRate, size = Math.round(recording.round * rate), { cuts, full } = cutRounds(raw.length, size, rate), aim = onDrums || again === over ? -16 : -19;
    if (cuts.length > 3) toast('Saving your takes…');
    const gain = await inWorker({ samples: raw, rate, aim }).then(made => made.gain, () => 1), up = gain < 1.12 ? 0 : Math.round(20 * Math.log10(gain));
    let old = null;
    if (again) {
      old = await int16Of(soundId(again));
      if (again.sampleRate !== rate) { const was = old, step = again.sampleRate / rate; old = Int16Array.from({ length: Math.floor(was.length / step) }, (_, i) => { const p = i * step, j = Math.floor(p); return was[j] + ((was[j + 1] || 0) - was[j]) * (p - j); }); }
    }
    const top = number || 1, made = [];
    try {
      for (const [from, to] of cuts) {
        const piece = up ? Int16Array.from(raw.subarray(from, to), v => Math.round(louder(v / 32768, gain) * 32767)) : raw.slice(from, to);
        let samples = piece, offset = loop[0];
        if (old) { const put = punchIn(old, piece, Math.round((loop[0] - (again.offset || 0)) * rate), rate); samples = put.samples; offset = (again.offset || 0) - put.before / rate; } else samples = easeEnds(piece, rate);
        const id = crypto.randomUUID();
        made.push({ id, number: top + made.length, offset, duration: samples.length / rate, sampleRate: rate, made: Date.now() + made.length, late: recording.late, raised: old ? again.raised : up, called: '', by: '', peaks: peaksOf(samples, rate) });
        for (let n = 0, at = 0; at < samples.length; n++, at += rate) await db.putAudio(id, n, samples.slice(at, at + rate).buffer);
      }
    } catch (error) { for (const { id } of made) await db.deleteAudio(id).catch(() => {}); throw error; }
    const best = made[Math.max(0, full - 1)];
    if (again) { again.others = [...again.others.filter(o => o !== layer), ...made]; chooseTake(over, again, best.id); }
    else Object.assign(layer, best, { others: made.filter(m => m !== best) });
    await db.put('takes', over);
    await db.deleteAudio(take.id);
    return made.length;
  }
  async function finish(reason) {
    if (ending) return;
    ending = true;
    stop.disabled = true;
    document.querySelectorAll('dialog').forEach(d => d.close());
    await recording.stop();
    const heard = sung && !deaf ? await sung.stop() : [];
    // Cut short while both were listening: the likeliest cause is the two of them together.
    if (sung && (deaf || /taken away|interrupted/.test(reason))) { prefs.singWrite = false; savePrefs(); reason = reason ? `${reason} ${DEAF}` : DEAF; }
    close();
    if (recording.seconds < 0.1) { await dropAudio(); toast(reason || 'Nothing was recorded.'); return; }
    if (over) {
      layer.duration = recording.seconds;
      layer.late = recording.late;
      layer.peaks = resample(recording.peaks, Math.min(400, recording.peaks.length));
      delete layer.recording;
      let rounds = 0;
      if (loop) try { rounds = await keepRounds(); } catch (error) { console.error(error); toast('The takes couldn’t be split, so they’re kept as one long recording.'); }
      if (rounds) { if (again) again.muted = false; }
      else if (again) {
        chooseTake(over, again, layer.id);
        again.muted = false;
      }
      const told = sung && !reason && useHeard(song, over, heard);
      if (live && (!kit || isOlder(kit) || songLength(over) > kit.duration + 0.01)) await addDrums(over, click, Math.max(songLength(over), kit?.duration || 0)).catch(error => { console.error(error); toast('The drums couldn’t be kept as a track.'); });
      const marks = take.marks.filter(m => m.time < layer.duration);
      const settled = settleDrums(over);
      if (settled) { over.clicked = true; if (marks.length) over.marks = marks; }
      await saveTake(over);
      if (!rounds) await raise(over, settled ? over : again || layer).catch(console.error);
      if (settled) listen(over);
      remember(over, rounds > 1 ? `${rounds} takes of ${again ? channelName(over, again) : layer.name}` : again ? `take ${number} of ${channelName(over, again)}` : layer.name);
      player?.load();
      showTab(home);
      if (reason || told) toast(reason || told);
      else if (rounds > 1) toast(`${rounds} takes recorded. Tap Take on the track to hear each one.`);
      else if (live && !kit && !first && !over.clicked) toast('The drums can drift from a first track that wasn’t played to a beat. You can mute them in Mix.');
      else if (again && home !== 'mix') toast(`Recorded as take ${number}. The others are kept.`);
      return;
    }
    Object.assign(take, { duration: recording.seconds, peaks: resample(recording.peaks, Math.min(400, recording.peaks.length)), recording: false });
    take.marks = take.marks.filter(m => m.time < take.duration);
    const told = sung && !reason && useHeard(song, take, heard);
    if (live) await addDrums(take, click, fullLength(take)).catch(error => { console.error(error); toast('The drums couldn’t be kept as a track.'); });
    await saveTake(take);
    await raise(take, take).catch(console.error);
    state.takes.push(take);
    const title = song?.names?.[1] || played?.name;
    if (title) { take.channelName = title; await saveTake(take); }
    steps.push({ added: take, was: state.take, what: take.title });
    undone = [];
    if (song && !song.bpm && click) { song.bpm = click.bpm; saveSong(song); }
    listen(take);
    open(songId, take.id, { tab: ['lyrics', 'keys'].includes(state.tab) ? state.tab : 'record' });
    if (reason || told) toast(reason || told);
    navigator.storage?.persist?.();
  }

  try {
    await recording.start();
    if (ending) { recording.mic?.close(); return; }
    take.sampleRate = recording.sampleRate;
    // Saved now and marked unfinished, so it can be recovered if the app dies.
    if (over) {
      layer.sampleRate = recording.sampleRate;
      if (again) again.others = [...(again.others || []), layer];
      else over.layers = [...layersOf(over), layer];
      await db.put('takes', over);
    } else await db.put('takes', { ...take, recording: true });
    take.recording = true;
    stop.disabled = top.disabled = false;
    if (writing) sung = writeAlong(recording, text => { caught.textContent = text; });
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

// The tuner has the machine's place while its tab is open.
let tuning = null;
function stopTuner() { tuning?.stop(); tuning = null; }
async function startTuner() {
  stopTuner();
  let mic = null, node = null, closed = false, frame = 0, spoken = '', since = null;
  const tuner = new Tuner(prefs.a4), face = tunerFace(prefs.finish), advice = h('p.advice', { role: 'status' }, 'Listening…');
  // The strings of the tuning that was picked. Each is ticked once it has been right for a moment.
  const strings = h('div.strings'), song = findSong(state.song);
  let pegs = [], right = 0, wrong = 0, last = null;
  const setUp = () => {
    const notes = TUNINGS[prefs.tuning]?.[2]?.map(n => n + tuning.capo) || null;
    const flats = prefs.tuning === 'half';
    tuner.aim(notes, flats);
    pegs = (notes || []).map(midi => ({ midi, el: h('div.peg', { role: 'img' }, noteName(midi, flats).replace(/[#b]$/, s => SIGNS[s])) }));
    strings.hidden = !notes;
    strings.replaceChildren(...pegs.map(p => p.el));
  };
  tuning = { face, advice, tuner, strings, setUp, capo: song?.capo || 0, stop() { closed = true; cancelAnimationFrame(frame); node?.disconnect(); mic?.close(); } };
  setUp();
  const draw = () => {
    const reading = tuner.now(), off = Math.abs(reading.cents);
    face.show(reading);
    const text = !reading.note ? 'Listening…' : off < IN_TUNE ? 'In tune' : `${off < 12 ? 'Nearly there. ' : ''}${reading.cents < 0 ? 'Tune up' : 'Tune down'}`;
    if (text !== spoken) { spoken = advice.textContent = text; advice.classList.toggle('intune', text === 'In tune'); }
    const good = reading.note && off < IN_TUNE, now = performance.now();
    if (!good) right = 0; else right ||= now;
    // A tick goes only when its string has been out for a while, not for the wobble as it is plucked.
    if (!reading.note || off < 8 || reading.note !== last) wrong = now;
    last = reading.note;
    for (const p of pegs) {
      const here = p.midi === reading.note?.midi;
      if (here) p.done = p.done ? now - wrong < 900 : good && now - right > 500;
      const look = `peg${here ? ' here' : ''}${p.done ? ' done' : ''}`;
      if (p.el.className !== look) { p.el.className = look; p.el.setAttribute('aria-label', `${p.el.textContent} string${p.done ? ', in tune' : ''}`); }
    }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  try {
    mic = await openMic();
    await mic.context.audioWorklet.addModule('capture-worklet.js');
  } catch (error) {
    mic?.close();
    if (!closed) { cancelAnimationFrame(frame); face.show(tuner.now()); advice.textContent = micProblem(error); }
    return;
  }
  if (closed) return mic.close();
  tuner.sampleRate = mic.context.sampleRate;
  node = new AudioWorkletNode(mic.context, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
  node.port.onmessage = ({ data }) => {
    if (!data.samples) return;
    tuner.hear(data.samples, data.frame);
    // If the phone changes its audio speed without saying so, every note reads wrong by the same amount. A clock shows it up.
    const time = performance.now() / 1000;
    since ||= { time, frame: data.frame };
    if (time - since.time < 5) return;
    const speed = (data.frame - since.frame) / (time - since.time), real = [16000, 24000, 32000, 44100, 48000].find(r => Math.abs(speed / r - 1) < 0.01);
    if (real && Math.abs(real / tuner.sampleRate - 1) > 0.03) tuner.sampleRate = real;
    since = null;
  };
  const silence = mic.context.createGain();
  silence.gain.value = 0;
  mic.source.connect(node).connect(silence).connect(mic.context.destination);
}
function tunerPanel() {
  const pitch = h('div'), setA4 = v => { prefs.a4 = tuning.tuner.a4 = v; savePrefs(); draw(); };
  const draw = () => pitch.replaceChildren(stepper('A is tuned to', prefs.a4, ...A4_RANGE, 1, setA4, v => `${v} Hz`), prefs.a4 === 440 ? '' : h('button.accent.usual', { onclick: () => setA4(440) }, 'Back to 440, the usual'));
  draw();
  const kind = h('button.option.tunings'), capo = h('div');
  const show = () => {
    const key = TUNINGS[prefs.tuning] ? prefs.tuning : 'any';
    kind.replaceChildren(h('span', {}, TUNINGS[key][0]), h('i', {}, '▾'));
    kind.setAttribute('aria-label', `Tuning: ${TUNINGS[key][0]}. Change`);
    capo.replaceChildren(key === 'any' ? '' : stepper('Capo', tuning.capo, 0, 11, 1, v => { tuning.capo = v; tuning.setUp(); show(); }, v => v ? `Fret ${v}` : 'None'));
  };
  kind.onclick = () => dropDown(kind, Object.entries(TUNINGS).map(([id, [label, about]]) => [id, label, about]), TUNINGS[prefs.tuning] ? prefs.tuning : 'any', id => { prefs.tuning = id; savePrefs(); tuning.setUp(); show(); });
  show();
  return [tuning.advice, tuning.strings, h('div.row.line', {}, h('span.grow', {}, 'Tuning'), kind), capo, pitch];
}

// ---- Start ----

try {
  // The machine is lettered on a canvas, which can't wait for a font by itself.
  await Promise.race([Promise.all(['700 11px Jost', '20px Yellowtail'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
  [state.songs, state.takes] = await Promise.all([db.all('songs'), db.all('takes')]);
  // The first drum tracks weren't marked as the drummer's. Anything recorded since then says how late it was, and those don't.
  for (const take of state.takes) for (const l of layersOf(take)) if (l.name === 'Drums' && !l.drums && !l.by && l.made > Date.UTC(2027, 0, 1) && l.late === undefined) l.drums = feelOf(findSong(take.songId));
  await gatherLooseTakes();
  await emptyTrash().catch(console.error);
  tidySessions();
  history.replaceState({ song: null }, '');
  render();
  for (const take of state.takes) for (const layer of [take, ...layersOf(take)].flatMap(c => [...(c === take ? [] : [c]), ...(c.others || [])]).filter(l => l.recording)) {
    layer.duration = (await int16Of(layer.id)).length / layer.sampleRate;
    if (take.others?.includes(layer)) layer.peaks = resample([...loudest(await int16Of(layer.id), Math.floor(layer.sampleRate / 20))], 400);
    delete layer.recording;
    if (settleDrums(take)) take.clicked = true;
    await saveTake(take);
  }
  for (const take of state.takes.filter(t => t.recording)) {
    await measure(take);
    take.recording = false;
    if (take.duration < 0.5) { await removeTake(take); continue; }
    await saveTake(take);
    open(take.songId, take.id, { tab: 'record' });
    listen(take);
    toast(`${take.title} was cut off last time. It’s been recovered.`);
  }
  render();
  if (state.takes.length) keepSafe();
} catch (error) {
  console.error(error);
  app.replaceChildren(h('div.empty', {}, h('b', {}, 'Songreel can’t open its storage'), 'If you’re in Private Browsing, switch it off and try again.'));
}
navigator.serviceWorker?.register('sw.js').catch(console.error);
// A phone can keep the app open for days, so it looks for a new version whenever it is come back to, and not only when it is opened.
// With nothing under way on the start page the new one just opens. Anywhere else it is offered.
let newer = false, looked = performance.now();
function freshen() {
  if (!newer || active || document.visibilityState === 'hidden' || document.querySelector('dialog, .toast')) return;
  if (!state.song && !state.search && !sessionStorage.freshened) { sessionStorage.freshened = 1; location.reload(); return; }
  toast([h('span', {}, 'A new version of Songreel is ready.'), h('button', { onclick: () => { if (!active) location.reload(); } }, 'Update')]);
}
navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'newer') { newer = true; freshen(); } });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') return;
  if (newer) freshen();
  else if (performance.now() - looked > 60000) { looked = performance.now(); navigator.serviceWorker?.controller?.postMessage('look'); }
});
