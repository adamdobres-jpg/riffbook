// A take as a tall video for Instagram, TikTok and messages: the tape machine playing it, with the words below.
// The phone records the picture and the sound together while the song plays, so it takes as long as the clip.
import { machine, rounded, shades, wave } from './tape.js';
import { logo } from './logo.js';
import { parseLyrics, resample } from './music.js';
import { loudest } from './edit.js';

const W = 720, H = 1280, LEAD = 0.25, LENGTHS = [15, 30, 60];
// Phones make MP4, which everything accepts. Some computers can only make WebM.
const KINDS = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const kindOf = () => window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? KINDS.find(k => MediaRecorder.isTypeSupported(k)) : null;
export const canMakeVideo = () => !!kindOf();
// The words alone, without chords, headings or gaps.
export const sungLines = lyrics => parseLyrics(lyrics || '').filter(l => l.segments).map(l => l.segments.map(s => s.text).join('').replace(/\s+/g, ' ').trim()).filter(Boolean);

// The first look is for everyone. The rest belong to Songreel Plus.
export const LOOKS = {
  walnut: { label: 'Walnut', back: ['#4a2c19', '#2a180e', '#1a0f09'], glow: '#ffb65c', wood: ['#a45a2c', '#7a3b19', '#5a2710'], stripes: ['#a23e0c', '#e07b22', '#f0b64c'], words: '#fff3da', quiet: '#d9bf95', wave: '#ffb65c' },
  midnight: { label: 'Midnight', back: ['#1d2b4f', '#101a35', '#080d1d'], glow: '#7fb0ff', wood: ['#39465f', '#232d42', '#141b2a'], stripes: ['#274b8f', '#4f8ad6', '#a9d0ff'], words: '#f1f6ff', quiet: '#a9bbdc', wave: '#86b8ff' },
  sunset: { label: 'Sunset', back: ['#7b2a4e', '#b5453a', '#e08a3c'], glow: '#ffe08a', wood: ['#5d2338', '#431628', '#2e0e1b'], stripes: ['#5d1f45', '#a93350', '#ffd27a'], words: '#fff8e8', quiet: '#ffe3bd', wave: '#ffe08a' },
  daylight: { label: 'Daylight', back: ['#fbf1da', '#f0e0bb', '#e3cf9f'], glow: '#ffffff', wood: ['#a8622f', '#8a4a22', '#5f2d12'], stripes: ['#a23e0c', '#e07b22', '#f0b64c'], words: '#33210f', quiet: '#7a5c39', wave: '#b94a12' },
};

// Breaks a line to fit, in the largest size that needs no more than `most` rows.
function wrap(c, text, width, sizes, most) {
  for (const size of sizes) {
    c.font = `600 ${size}px Jost, sans-serif`;
    const rows = [''];
    for (const word of text.split(' ')) { const next = rows.at(-1) ? `${rows.at(-1)} ${word}` : word; if (c.measureText(next).width <= width || !rows.at(-1)) rows[rows.length - 1] = next; else rows.push(word); }
    if ((rows.length <= most && rows.every(r => c.measureText(r).width <= width)) || size === sizes.at(-1)) return { size, rows: rows.slice(0, most) };
  }
}
const picture = svg => new Promise(resolve => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`; });

// Paints frames. state: { time, from, to, level, playing, lines, line, turned (when the line last changed) }
async function painter({ title, finish, peaks, made, look }) {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d', { alpha: false }), back = document.createElement('canvas');
  canvas.width = back.width = W; canvas.height = back.height = H;
  const reels = machine(finish, 620), [badge] = await Promise.all([picture(logo().replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="704" height="420" style="color:${look.words}" `)), ...['600 40px Jost', '400 40px Kalam'].map(f => document.fonts.load(f).catch(() => {})), reels.ready]);
  const b = back.getContext('2d');
  b.fillStyle = shades(b.createLinearGradient(0, 0, 0, H), look.back); b.fillRect(0, 0, W, H);
  b.fillStyle = shades(b.createRadialGradient(W / 2, 400, 40, W / 2, 400, 620), ['42', '12', '00'].map(a => look.glow + a)); b.fillRect(0, 0, W, H);
  look.stripes.forEach((colour, i) => { b.fillStyle = colour; b.fillRect(0, H - 54 + i * 18, W, 18); });
  // The wooden case, with the name of the song on a strip of tape.
  const top = 236, high = Math.round(620 * 162 / 360);
  b.save(); b.shadowColor = '#000c'; b.shadowBlur = 40; b.shadowOffsetY = 18;
  b.fillStyle = shades(b.createLinearGradient(0, top - 20, 0, top + high + 20), look.wood); rounded(b, 32, top - 18, W - 64, high + 36, 16); b.fill(); b.restore();
  b.save(); b.translate(W / 2, 158); b.rotate(-0.012); b.font = '400 46px Kalam, cursive'; b.textAlign = 'center';
  let name = title; while (b.measureText(name).width > 540 && name.length > 2) name = `${name.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  const wide = Math.max(240, b.measureText(name).width + 84);
  b.shadowColor = '#0009'; b.shadowBlur = 12; b.shadowOffsetY = 5; b.fillStyle = shades(b.createLinearGradient(0, -40, 0, 40), ['#f6edcf', '#e4d6ac']); b.fillRect(-wide / 2, -42, wide, 84);
  b.shadowColor = 'transparent'; b.fillStyle = '#24324f'; b.fillText(name, 0, 17); b.restore();
  if (badge) b.drawImage(badge, W / 2 - 112, 1062, 224, 134);
  if (made) { b.fillStyle = look.quiet; b.font = '600 21px Jost, sans-serif'; b.textAlign = 'center'; b.fillText('MADE ON A PHONE WITH', W / 2, 1046); }

  canvas.paint = s => {
    c.drawImage(back, 0, 0);
    reels.show(s.time, (s.time - s.from) / Math.max(1, s.to - s.from), s.level, s.playing);
    c.drawImage(reels, 50, top, 620, high);
    const words = s.lines.length > 0, y = words ? 952 : 780, tall = words ? 74 : 200, span = peaks.slice(Math.floor(s.from * 20), Math.max(Math.floor(s.from * 20) + 1, Math.ceil(s.to * 20))), levels = resample(span, Math.min(600, span.length)), here = 60 + 600 * (s.time - s.from) / (s.to - s.from);
    for (const [from, to, ink, alpha] of [[0, here, look.wave, 1], [here, W, look.words, 0.3]]) { c.save(); c.beginPath(); c.rect(from, y - tall, to - from, tall * 2); c.clip(); c.globalAlpha = alpha; wave(c, levels, { x: 60, wide: 600, middle: y, tall, ink }); c.restore(); }
    if (!words) return;
    const turn = Math.min(1, (performance.now() - s.turned) / 260), ease = 1 - (1 - turn) ** 3, now = s.lines[s.line], next = s.lines[s.line + 1];
    c.textAlign = 'center';
    const write = (text, sizes, most, middle, colour, alpha) => { const { size, rows } = wrap(c, text, 600, sizes, most); c.globalAlpha = alpha; c.fillStyle = colour; rows.forEach((row, i) => c.fillText(row, W / 2, middle + (i - (rows.length - 1) / 2) * size * 1.16 + size * 0.34)); c.globalAlpha = 1; };
    if (now) write(now, [60, 52, 45, 39], 3, 690 + (1 - ease) * 34, look.words, 0.25 + 0.75 * ease);
    if (next) write(next, [32, 28], 2, 838, look.quiet, 0.6 * ease);
  };
  return canvas;
}

// Opens the page where a video is made. wav: a promise of the finished sound. part: where to begin, in seconds.
export function openVideo({ take, title, lines, wav, finish, looks = ['walnut'], locked = () => false, unlock, part = 0, ui: { h, ask, clock, share, fileName } }) {
  let canvas = null, sound = null, context = null, peaks = [], levels = [], run = null, from = part, length = 30, words = lines.length > 0, first = 0, turned = 0, line = 0, url = null, closed = false, look = looks[0];
  const stage = h('div.frame'), bar = h('div.controls'), note = h('p.soft', { role: 'status' });
  const dialog = h('dialog.cinema', { 'aria-label': 'Make a video', oncancel: e => { e.preventDefault(); leave(); } }, h('div.top', {}, h('button.accent', { onclick: () => leave() }, 'Close'), h('b', {}, 'Share a video')), stage, note, bar);
  document.body.append(dialog);
  dialog.showModal();

  const end = () => Math.min(sound.duration, from + length), latest = () => Math.max(0, sound.duration - Math.min(length, sound.duration));
  const frame = (time = from, level = 0, playing = false) => canvas.paint({ time, from, to: end(), level, playing, lines: words ? lines : [], line, turned });
  const paint = async () => { canvas = await painter({ title, finish, peaks, made: !take.imported, look: LOOKS[look] }); };
  const still = () => { line = first; turned = 0; frame(); };
  const button = (label, onclick, style = 'accent', more) => h(`button.${style}`, { onclick, ...more }, label);
  const pick = (label, on, onclick) => h(`button${on ? '.on' : ''}`, { 'aria-pressed': String(on), onclick }, label);

  async function leave() {
    if (run?.recorder && !await ask('Stop making this video?', { actions: [['Stop', true, 'danger']] })) return;
    closed = true;
    run?.stop(false);
    context?.close().catch(() => {});
    if (url) URL.revokeObjectURL(url);
    dialog.close(); dialog.remove();
  }
  function choose() {
    from = Math.min(from, latest());
    const at = h('output.nums', {}, `${clock(from)} to ${clock(end())}`), slide = h('input', { type: 'range', min: 0, max: latest(), step: 0.1, value: from, 'aria-label': 'Where it starts', oninput: e => { from = +e.target.value; at.textContent = `${clock(from)} to ${clock(end())}`; still(); } });
    stage.replaceChildren(canvas);
    note.textContent = '';
    still();
    bar.replaceChildren(...[
      looks.length > 1 && h('div.chips', { role: 'group', 'aria-label': 'Look' }, looks.map(id => { const use = async () => { look = id; await paint(); if (!closed && !run) choose(); }, el = pick(LOOKS[id].label, id === look, () => locked(id) ? unlock(use) : use()); if (locked(id)) { el.classList.add('locked'); el.append(h('em.pro', {}, 'Pro')); } return el; })),
      sound.duration > LENGTHS[0] && h('div.chips', { role: 'group', 'aria-label': 'How long' }, LENGTHS.filter(s => s < sound.duration).map(s => pick(`${s} sec`, length === s, () => { length = s; choose(); })), pick('Whole song', length >= sound.duration, () => { length = Infinity; choose(); })),
      latest() > 0 && h('label.row', {}, h('span.soft', {}, 'Part'), slide, at),
      lines.length > 0 && h('label.row', {}, h('span.grow', {}, 'Show the lyrics'), h('input', { type: 'checkbox', checked: words, onchange: e => { words = e.target.checked; choose(); } })),
      words && h('label.row', {}, h('span.soft', {}, 'First line'), h('select.grow', { 'aria-label': 'First line', onchange: e => { first = +e.target.value; still(); } }, lines.map((l, i) => h('option', { value: i, selected: i === first }, l)))),
      h('div.row.pair', {}, button('Practice', () => go(false)), button('Make the video', () => go(true), 'primary')),
    ].filter(Boolean));
  }
  // Plays the part once. record: keep it as a video as well.
  async function go(record) {
    if (run) return;
    const to = end(), seconds = to - from, kind = kindOf(), chunks = [];
    // Started by a tap, or the phone keeps it silent.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    run = { stop: () => { closed = true; } };
    await context.resume();
    if (closed) return;
    const source = context.createBufferSource(), level = context.createGain(), tape = record && context.createMediaStreamDestination();
    source.buffer = sound;
    source.connect(level).connect(context.destination);
    let recorder = null, begin = null, timer = 0, last = 0, lock = null, over = false;
    line = first; turned = 0;
    frame();
    if (record) {
      level.connect(tape);
      const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...tape.stream.getAudioTracks()]);
      try { recorder = new MediaRecorder(stream, { mimeType: kind, videoBitsPerSecond: 6e6, audioBitsPerSecond: 192e3 }); } catch { recorder = new MediaRecorder(stream); }
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => stop(false, 'The video stopped partway. Please try again.');
      navigator.wakeLock?.request('screen').then(l => { if (over) l.release(); else lock = l; }).catch(() => {});
    }
    const hidden = () => { if (document.hidden) stop(false, record ? 'Keep Songreel open while it makes the video. Please try again.' : ''); };
    const next = () => { if (words && line < lines.length) { line++; turned = performance.now(); } };
    function stop(keep, message = '') {
      if (over) return;
      over = true;
      cancelAnimationFrame(timer);
      document.removeEventListener('visibilitychange', hidden);
      canvas.onpointerdown = null;
      try { source.stop(); } catch {}
      lock?.release().catch(() => {});
      const finish = () => { recorder?.stream.getTracks().forEach(t => t.stop()); run = null; if (closed) return; if (keep && chunks.length) done(new Blob(chunks, { type: (recorder.mimeType || kind).split(';')[0] })); else { choose(); note.textContent = keep ? 'The video couldn’t be made on this phone. Please try again.' : message; } };
      if (recorder && recorder.state !== 'inactive') { recorder.onstop = finish; recorder.stop(); } else finish();
    }
    run = { recorder, stop };
    document.addEventListener('visibilitychange', hidden);
    canvas.onpointerdown = next;
    const meter = h('progress', { max: 1, value: 0, 'aria-label': 'Progress' });
    note.textContent = words ? 'Tap the picture when each new line starts.' : record ? 'Recording your video. Keep this open.' : '';
    bar.replaceChildren(meter, ...[words && button('Next line', next, 'primary'), button(record ? 'Cancel' : 'Stop', () => stop(false))].filter(Boolean));
    const start = () => {
      if (over) return;
      begin = context.currentTime + LEAD;
      source.start(begin, from, seconds);
      level.gain.setValueAtTime(from > 0.05 ? 0 : 1, begin);
      level.gain.linearRampToValueAtTime(1, begin + 0.08);
      // A song that is cut off partway fades out.
      const fade = to < sound.duration - 0.05 ? Math.min(1.2, seconds / 4) : 0;
      if (fade) { level.gain.setValueAtTime(1, begin + seconds - fade); level.gain.linearRampToValueAtTime(0, begin + seconds); }
    };
    const draw = now => {
      if (over) return;
      timer = requestAnimationFrame(draw);
      if (now - last < 30 || begin === null) return;
      last = now;
      const time = Math.max(0, context.currentTime - begin);
      frame(from + Math.min(seconds, time), time < seconds ? levels[Math.floor((from + time) * 20)] || 0 : 0, time < seconds);
      meter.value = Math.min(1, time / seconds);
      if (time > seconds + 0.25) stop(record);
    };
    if (recorder) { recorder.onstart = start; recorder.start(); } else start();
    timer = requestAnimationFrame(draw);
  }
  function done(blob) {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    const kind = blob.type.includes('mp4') ? 'mp4' : 'webm', file = new File([blob], `${fileName(title)}.${kind}`, { type: blob.type });
    stage.replaceChildren(h('video', { src: url, controls: true, playsInline: true, loop: true }));
    note.textContent = kind === 'mp4' ? 'Ready. Watch it back, then share it.' : 'Ready. This browser makes WebM videos, which Instagram may refuse. An iPhone makes MP4.';
    bar.replaceChildren(h('div.row.pair', {}, button('Do it again', choose), button('Share or save', () => share(file), 'primary')));
  }

  note.textContent = 'Getting your song ready…';
  (async () => {
    try {
      context = new (window.AudioContext || window.webkitAudioContext)();
      sound = await context.decodeAudioData(await (await wav()).arrayBuffer());
      const other = sound.getChannelData(sound.numberOfChannels - 1), samples = Int16Array.from(sound.getChannelData(0), (v, i) => (v + other[i]) * 16383), step = sound.sampleRate / 20;
      peaks = [...loudest(samples, Math.round(step))];
      // The needle follows the loudness, not the peaks.
      levels = peaks.map((_, n) => { let sum = 0, count = 0; for (let i = Math.round(n * step); i < Math.min(samples.length, (n + 1) * step); i += 4) { sum += samples[i] ** 2; count++; } return Math.sqrt(sum / (count || 1)) / 32768; });
      await paint();
      if (!closed) choose();
    } catch (error) { console.error(error); note.textContent = 'The song couldn’t be opened. Please close this and try again.'; }
  })();
}
