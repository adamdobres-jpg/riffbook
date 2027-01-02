import { SHORTEST, canHold, clipAt, cutAt, fadeAt, lengthOf, longestFade, loudest, moveClip, placed, rejoin, removeClip, renderEdit, repeatClip, setFade, setMark, soundChanged, startEdit, trimClip, unbroken } from './edit.js';
import { wavHeader } from './music.js';

const RULER = 28, FLAGS = 38, JOINS = 36, CLOSEST = 800; // CLOSEST: pixels per second when zoomed right in.
const PATHS = {
  play: 'M7 4l13 8-13 8z', pause: 'M8 5v14M16 5v14', start: 'M6 5v14M19 5L9 12l10 7z', undo: 'M9 5L4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3', redo: 'M15 5l5 5-5 5M20 10H10a5 5 0 0 0 0 10h3',
  out: 'M5 12h14', in: 'M5 12h14M12 5v14', turn: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M20.5 8a9 9 0 0 1 0 8M3.5 16a9 9 0 0 1 0-8',
};
const stamp = s => { const n = Math.round(Math.max(0, s) * 100); return `${Math.floor(n / 6000)}:${String(Math.floor(n / 100) % 60).padStart(2, '0')}.${String(n % 100).padStart(2, '0')}`; };

// The deep edit window. samples is the whole take, mixed. single: it is one track of several, so it has no markers, and may
// be kept in time with the others. save(edit, how) resolves to true once it is safely stored.
export function openStudio({ take, samples, sections, single, ui: { h, fit, ask, icon }, save, close }) {
  const rate = take.sampleRate, total = samples.length / rate, fine = loudest(samples, 64), coarse = loudest(fine.map(v => v * 32768), 16);
  const top = Math.max(0.05, coarse.reduce((a, b) => Math.max(a, b), 0));
  let edit = startEdit(total, take.marks), past = [], future = [], picked = { clip: 0 }, adding = false;
  let zoom = 0, left = 0, head = 0, drag = null, dirty = true, frame = 0, busy = false, sounding = null, url = null;
  const audio = new Audio(), touches = new Map();
  audio.preload = 'auto';

  // ---- Changing the edit ----

  const length = () => lengthOf(edit);
  function show(next) {
    const time = now();
    edit = next;
    head = Math.min(time, length());
    if (!audio.paused) audio.pause();
    if (picked.clip >= edit.clips.length) picked = { clip: edit.clips.length - 1 };
    if (picked.join > edit.clips.length) picked = {};
    if (picked.mark && !edit.marks.some(m => m.id === picked.mark)) picked = {};
    dirty = true;
  }
  function change(next, pick) {
    if (!next || next === edit) return;
    past.push(edit);
    future = [];
    if (pick) picked = pick;
    show(next);
    tools();
  }
  const step = (from, to) => { if (!from.length) return; to.push(edit); show(from.pop()); tools(); };

  // ---- Listening ----
  // The sound is made only when it is asked for. A media element plays even when the phone is switched to silent.

  const now = () => audio.paused ? head : Math.min(audio.currentTime, length());
  function seek(time) {
    head = Math.min(length(), Math.max(0, time));
    if (!audio.paused) audio.currentTime = head;
    dirty = true;
  }
  function play(from = head) {
    if (sounding !== edit) {
      const out = renderEdit(samples, rate, edit);
      URL.revokeObjectURL(url);
      audio.src = url = URL.createObjectURL(new Blob([wavHeader(out.byteLength, rate), out], { type: 'audio/wav' }));
      sounding = edit;
    }
    head = from >= length() - 0.05 ? 0 : Math.max(0, from);
    audio.currentTime = head;
    audio.play().catch(console.error);
  }
  audio.addEventListener('loadedmetadata', () => { if (Math.abs(audio.currentTime - head) > 0.05) audio.currentTime = head; });
  audio.addEventListener('pause', () => { head = Math.min(audio.currentTime, length()); });
  for (const type of ['play', 'pause']) audio.addEventListener(type, () => { playing(); dirty = true; });
  const toggle = () => { if (audio.paused) play(); else audio.pause(); };

  // ---- The window ----

  const button = (label, onclick, extra = {}) => h('button.tool', { onclick, ...extra }, label);
  const small = (name, label, onclick) => h('button.small', { 'aria-label': label, onclick }, icon(PATHS[name]));
  const playKey = small('play', 'Play', toggle), undo = small('undo', 'Undo', () => step(past, future)), redo = small('redo', 'Redo', () => step(future, past));
  const playing = () => { playKey.replaceChildren(icon(audio.paused ? PATHS.play : PATHS.pause)); playKey.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause'); };
  const time = h('span.clock.nums'), canvas = h('canvas.tape', { tabIndex: 0, role: 'application', 'aria-label': 'Sound wave. Space plays, arrows move, C cuts.' });
  const map = h('canvas.map', { 'aria-label': 'The whole take. Drag to move along it.' }), bar = h('div.toolbar', { role: 'toolbar', 'aria-label': 'Editing' });
  const screen = h('div.studio', { role: 'dialog', 'aria-label': `Deep edit, ${take.title}` },
    h('div.studiotop', {},
      h('button.leave', { onclick: leave }, 'Close'),
      h('div.group.transport', {}, small('start', 'Back to the start', () => { seek(0); left = 0; }), playKey, time),
      h('div.group.zooms', {}, small('out', 'Zoom out', () => zoomTo(zoom / 1.6)), h('button.small.whole', { onclick: () => zoomTo(0) }, 'All'), small('in', 'Zoom in', () => zoomTo(zoom * 1.6))),
      h('div.group.undos', {}, undo, redo),
      h('button.finish', { onclick: done }, 'Save')),
    h('p.turn', {}, icon(PATHS.turn), h('span', {}, 'Please turn your phone sideways to edit')),
    canvas, map, bar);

  function tools() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    let row;
    const mark = edit.marks.find(m => m.id === picked.mark), chips = pick => Object.entries(sections).map(([kind, [label, color]]) => h('button.tool.kind', { style: `--c:${color}`, onclick: () => pick(kind) }, label));
    if (adding) row = [h('span.say', {}, 'Mark the playhead as'), chips(kind => {
      const made = { id: crypto.randomUUID(), kind, time: Math.min(now(), length() - SHORTEST) };
      adding = false;
      change({ ...edit, marks: [...edit.marks, made] }, { mark: made.id });
    }), button('Cancel', () => { adding = false; tools(); })];
    else if (mark) row = [
      h('label.tool.kind', { style: `--c:${sections[mark.kind][1]}` }, h('select', { 'aria-label': 'Kind of section', onchange: e => change(setMark(edit, mark.id, { kind: e.target.value })) },
        Object.entries(sections).map(([kind, [label]]) => h('option', { value: kind, selected: kind === mark.kind }, label)))),
      button('Earlier', () => nudge(mark, -0.05)), button('Later', () => nudge(mark, 0.05)),
      button('Hear it', () => play(mark.time)), mark.kind !== 'keeper' && button('Pick up section', () => pickUp(mark)),
      button('Remove marker', () => change({ ...edit, marks: edit.marks.filter(m => m !== mark) }, {}), { className: 'tool bad' })];
    else if (picked.join !== undefined) row = fadeTools(picked.join);
    else {
      const i = picked.clip, only = edit.clips.length < 2, none = i === undefined;
      row = [button('Cut here', () => {
        const next = cutAt(edit, now());
        if (next) change(next, { clip: clipAt(next, now() + SHORTEST / 2) });
      }, { className: 'tool main' }),
      !single && button('+ Marker', () => { adding = true; tools(); }),
      button('Delete piece', () => change(removeClip(edit, i), {}), { disabled: none || only, className: 'tool bad' }),
      button('Repeat', () => change(repeatClip(edit, i), { clip: i + 1 }), { disabled: none }),
      button('Move back', () => change(moveClip(edit, i, -1), { clip: i - 1 }), { disabled: none || i === 0 }),
      button('Move ahead', () => change(moveClip(edit, i, 1), { clip: i + 1 }), { disabled: none || i === edit.clips.length - 1 })];
    }
    bar.replaceChildren(...row.flat().filter(Boolean));
  }
  const nudge = (mark, by) => change(setMark(edit, mark.id, { time: Math.min(length() - SHORTEST, Math.max(0, mark.time + by)) }));
  // Cuts at both ends of a section, so that a whole chorus can be moved or repeated.
  function pickUp(mark) {
    const until = Math.min(...edit.marks.filter(m => m.kind !== 'keeper' && m.time > mark.time + SHORTEST).map(m => m.time), length());
    let next = cutAt(edit, mark.time) || edit;
    next = cutAt(next, until) || next;
    const pick = { clip: clipAt(next, mark.time + SHORTEST / 2) };
    if (next !== edit) return change(next, pick);
    picked = pick; dirty = true; tools();
  }
  function fadeTools(i) {
    const at = placed(edit)[i]?.start ?? length(), hear = button('Hear it', () => play(at - 2));
    if (unbroken(edit, i)) return [h('span.say', {}, 'The sound runs straight through this cut, so it needs no crossfade.'), button('Undo this cut', () => change(rejoin(edit, i), { clip: i - 1 }))];
    const name = i === 0 ? 'Fade in' : i === edit.clips.length ? 'Fade out' : 'Crossfade', most = Math.min(4, longestFade(edit, i));
    const text = v => v < 0.005 ? 'None' : `${v.toFixed(2)} s`, says = h('span.nums.amount', {}, text(fadeAt(edit, i)));
    let before = null;
    // Squared, so that short fades have most of the slider.
    return [h('label.say.fade', {}, name, h('input.fader', { type: 'range', min: 0, max: 1, step: 0.005, value: Math.sqrt(fadeAt(edit, i) / most),
      oninput: e => { before ??= edit; const v = e.target.value ** 2 * most; show(setFade(edit, i, v)); says.textContent = text(v); },
      onchange: () => { if (before) { past.push(before); future = []; before = null; tools(); } } }), says), hear];
  }

  // ---- Drawing ----

  const wide = () => canvas.clientWidth || 1, least = () => wide() / Math.max(length(), 0.1) * 0.96, x = t => (t - left) * zoom, timeAt = px => left + px / zoom;
  function settleView() {
    zoom = Math.min(Math.max(CLOSEST, least()), Math.max(least(), zoom));
    const seen = wide() / zoom, spare = seen * 0.02;
    left = Math.max(-spare, Math.min(length() + spare - seen, left));
  }
  function zoomTo(next, px) {
    // Around the fingers, or else around the playhead when it can be seen.
    px ??= x(now()) >= 0 && x(now()) <= wide() ? x(now()) : wide() / 2;
    const held = timeAt(px);
    zoom = Math.min(Math.max(CLOSEST, least()), Math.max(least(), next));
    left = held - px / zoom;
    settleView();
    dirty = true;
  }
  const loudness = (from, to) => {
    const [levels, step] = (to - from) * rate > 2048 ? [coarse, 1024] : [fine, 64];
    let peak = 0;
    for (let i = Math.max(0, Math.floor(from * rate / step)), end = Math.min(levels.length, Math.max(i + 1, Math.ceil(to * rate / step))); i < end; i++) if (levels[i] > peak) peak = levels[i];
    return Math.sqrt(peak / top);
  };
  function wave(c, clips, marks, place, scale, w, middle, tall) {
    let m = -1;
    for (const clip of clips) for (let px = Math.max(0, Math.floor(place(clip.start))), end = Math.min(w, place(clip.end)); px < end; px++) {
      const t = clip.from + Math.max(0, px - place(clip.start)) / scale, high = Math.max(2, loudness(t, t + 1 / scale) * tall), out = t - clip.from + clip.start;
      while (marks[m + 1] && marks[m + 1].time <= out) m++;
      c.fillStyle = marks[m] ? sections[marks[m].kind][1] : '#f5aa42';
      c.fillRect(px, middle - high / 2, 1, high);
      c.fillStyle = '#ffffff4d'; c.fillRect(px, middle - high / 4, 1, high / 2);
    }
  }
  function draw() {
    const [c, w, high] = fit(canvas), clips = placed(edit), marks = [...edit.marks].sort((a, b) => a.time - b.time), end = length(), t = now();
    const a = RULER + FLAGS, b = high - JOINS, middle = (a + b) / 2;
    c.fillStyle = '#17120e';
    c.fillRect(0, a, w, b - a);
    clips.forEach((clip, i) => {
      if (x(clip.end) < 0 || x(clip.start) > w) return;
      c.fillStyle = i === picked.clip ? '#4a3a2b' : '#2c231b';
      c.beginPath();
      c.roundRect(x(clip.start) + 1, a + 2, Math.max(1, x(clip.end) - x(clip.start) - 2), b - a - 4, 6);
      c.fill();
    });
    wave(c, clips, marks, x, zoom, w, middle, (b - a) * 0.86);
    // Time along the top.
    const gap = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(g => g * zoom >= 64) || 1200;
    c.font = '500 12px Jost, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left';
    for (let n = Math.max(0, Math.ceil(left / gap)); n * gap <= Math.min(end, left + w / zoom); n++) {
      const s = n * gap;
      c.fillStyle = '#8d7b62'; c.fillRect(x(s), RULER - 8, 1, 8);
      c.fillStyle = '#c9b691'; c.fillText(gap < 1 ? stamp(s).slice(0, -1) : stamp(s).slice(0, -3), x(s) + 4, RULER / 2);
    }
    // Cuts and fades, with a button for each underneath.
    for (let i = 0; i <= clips.length; i++) {
      const at = x(clips[i]?.start ?? end), f = fadeAt(edit, i) * zoom, on = picked.join === i;
      if (at < -f - 30 || at > w + f + 30) continue;
      if (f > 3) {
        const [l, r] = i === 0 ? [at, at + f] : i === clips.length ? [at - f, at] : [at - f / 2, at + f / 2];
        c.fillStyle = '#ffc66b26'; c.fillRect(l, a + 2, r - l, b - a - 4);
        c.strokeStyle = '#ffc66b'; c.lineWidth = 2; c.beginPath();
        if (i > 0) { c.moveTo(l, a + 4); c.quadraticCurveTo((l + r) / 2, a + 4, r, b - 4); }
        if (i < clips.length) { c.moveTo(l, b - 4); c.quadraticCurveTo((l + r) / 2, a + 4, r, a + 4); }
        c.stroke();
      }
      const px = joinX(i), y = b + JOINS / 2 + 1;
      c.fillStyle = on ? '#ffc66b' : '#5a4735'; c.beginPath(); c.roundRect(px - 15, y - 12, 30, 24, 7); c.fill();
      c.strokeStyle = on ? '#2a1608' : '#f4e9d4'; c.lineWidth = 2; c.beginPath();
      if (i > 0) { c.moveTo(px - 8, y - 5); c.lineTo(px + 8, y + 5); }
      if (i < clips.length) { c.moveTo(px - 8, y + 5); c.lineTo(px + 8, y - 5); }
      c.stroke();
    }
    // Handles on the piece that is picked.
    const chosen = clips[picked.clip];
    if (chosen) for (const [at, way] of [[x(chosen.start), 1], [x(chosen.end), -1]]) {
      c.fillStyle = '#ffc66b'; c.beginPath(); c.roundRect(way > 0 ? at : at - 12, a + 2, 12, b - a - 4, 5); c.fill();
      c.fillStyle = '#2a1608'; c.fillRect(at + way * 6 - 1, middle - 12, 2, 24);
    }
    // Section flags.
    c.font = '600 14px Jost, sans-serif';
    marks.forEach((mark, i) => {
      const at = x(mark.time), [label, color] = sections[mark.kind], on = picked.mark === mark.id, room = (marks[i + 1] ? x(marks[i + 1].time) : Infinity) - at - 2;
      if (at > w || at < -120) return;
      const wide = Math.max(8, Math.min(c.measureText(label).width + 18, room));
      c.fillStyle = color; c.fillRect(at - 1, RULER + 4, 2, b - RULER - 4);
      c.beginPath(); c.roundRect(at - 1, RULER + 4, wide, FLAGS - 9, [0, 7, 7, 0]); c.fill();
      if (on) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); }
      c.save(); c.beginPath(); c.rect(at, RULER, wide - 4, FLAGS); c.clip();
      c.fillStyle = '#fff'; c.fillText(label, at + 8, RULER + 4 + (FLAGS - 9) / 2 + 1); c.restore();
    });
    // The playhead, with a grip in the ruler.
    c.fillStyle = '#ff5a45'; c.fillRect(x(t) - 1, 0, 2, b);
    c.beginPath(); c.moveTo(x(t) - 9, 4); c.lineTo(x(t) + 9, 4); c.lineTo(x(t) + 9, 14); c.lineTo(x(t), 24); c.lineTo(x(t) - 9, 14); c.fill();
    if (drag?.kind === 'mark') label(c, w, edit.marks.find(m => m.id === drag.id)?.time ?? 0, a + 20);

    const [o, ow, oh] = fit(map), scale = ow / end;
    wave(o, clips, marks, s => s * scale, scale, ow, oh / 2, oh * 0.9);
    o.fillStyle = '#0009';
    const l = Math.max(0, left * scale), r = Math.min(ow, (left + w / zoom) * scale);
    o.fillRect(0, 0, l, oh); o.fillRect(r, 0, ow - r, oh);
    o.strokeStyle = '#ffc66b'; o.lineWidth = 2; o.strokeRect(l + 1, 1, r - l - 2, oh - 2);
    o.fillStyle = '#ff5a45'; o.fillRect(t * scale - 1, 0, 2, oh);
    time.textContent = stamp(t);
  }
  // The exact time, beside the finger that is moving a marker.
  function label(c, w, t, y) {
    c.font = '600 15px Jost, sans-serif';
    const text = stamp(t), wide = c.measureText(text).width + 16, at = Math.min(w - wide - 4, Math.max(4, x(t) + 10));
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(at, y - 13, wide, 26, 7); c.fill();
    c.fillStyle = '#2a1608'; c.fillText(text, at + 8, y + 1);
  }
  // The buttons at the very ends are kept on screen.
  const joinX = i => { const at = x(placed(edit)[i]?.start ?? length()); return i === 0 ? at + 17 : i === edit.clips.length ? at - 17 : at; };
  function loop() {
    frame = requestAnimationFrame(loop);
    if (drag?.near) { left += drag.near * 9 / zoom; settleView(); move(drag.at); }
    if (!audio.paused) {
      if (!drag && !touches.size && (x(now()) > wide() * 0.9 || x(now()) < 0)) { left = now() - wide() * 0.1 / zoom; settleView(); }
      dirty = true;
    }
    if (dirty) { dirty = false; draw(); }
  }

  // ---- Fingers ----

  const spot = e => { const box = canvas.getBoundingClientRect(); return [e.clientX - box.left, e.clientY - box.top]; };
  const nearest = (list, reach) => list.filter(([far]) => far <= reach).sort((p, q) => p[0] - q[0])[0]?.[1];
  function grab([px, y], reach) {
    if (y < RULER) return { kind: 'head' };
    const high = canvas.clientHeight;
    if (y < RULER + FLAGS + 4) {
      const id = nearest(edit.marks.map(m => { const d = px - x(m.time); return [d < 0 ? -d : Math.max(0, d - 44) + d / 1000, m.id]; }), reach);
      if (id) return { kind: 'mark', id, off: edit.marks.find(m => m.id === id).time - timeAt(px) };
    }
    if (y > high - JOINS - 4) {
      const join = nearest(Array.from({ length: edit.clips.length + 1 }, (_, i) => [Math.abs(px - joinX(i)), i]), reach + 6);
      if (join !== undefined) return { kind: 'join', join };
    }
    const clip = placed(edit)[picked.clip];
    if (clip && y > RULER + FLAGS && y < high - JOINS) {
      const end = nearest([[Math.abs(px - x(clip.start) - 6), 'from'], [Math.abs(px - x(clip.end) + 6), 'to']], reach);
      if (end) return { kind: 'trim', i: picked.clip, end, was: clip[end] };
    }
    return { kind: 'view' };
  }
  function move([px]) {
    const d = drag;
    if (d.kind === 'head') seek(timeAt(px));
    else if (d.kind === 'view') { left = d.left - (px - d.px) / zoom; settleView(); }
    else if (d.kind === 'mark') {
      const to = timeAt(px) + d.off, cut = placed(edit).map(c => c.start).find(s => Math.abs(s - to) * zoom < 7);
      show(setMark(d.before, d.id, { time: Math.min(length() - SHORTEST, Math.max(0, cut ?? to)) }));
    } else if (d.kind === 'trim') {
      show(trimClip(d.before, d.i, d.end, d.was + (px - d.px) / zoom, total));
      // Pulling the front of a piece slides what comes before it, so the handle stays under the finger.
      if (d.end === 'from') left = d.left - (edit.clips[d.i].from - d.was);
    }
    dirty = true;
  }
  function drop() {
    if (drag?.before && drag.before !== edit) { past.push(drag.before); future = []; }
    drag = null;
    settleView();
    tools();
    dirty = true;
  }
  const pinch = () => { const [p, q] = [...touches.values()]; return { px: (p[0] + q[0]) / 2, apart: Math.max(20, Math.hypot(p[0] - q[0], p[1] - q[1])) }; };
  canvas.addEventListener('pointerdown', e => {
    if (busy || touches.size > 1) return;
    canvas.setPointerCapture(e.pointerId);
    const at = spot(e);
    touches.set(e.pointerId, at);
    if (touches.size === 2) {
      if (drag?.before) { show(drag.before); drag.before = null; }
      const { px, apart } = pinch();
      drag = { kind: 'pinch', apart, zoom, held: timeAt(px) };
      return;
    }
    drag = { ...grab(at, e.pointerType === 'mouse' ? 10 : 20), px: at[0], y: at[1], left };
    if (drag.kind === 'head') { drag.moved = true; seek(timeAt(at[0])); }
    if (drag.kind === 'mark') { picked = { mark: drag.id }; adding = false; tools(); dirty = true; }
  });
  canvas.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId) || !drag) return;
    const at = spot(e);
    touches.set(e.pointerId, at);
    if (drag.kind === 'pinch') {
      if (touches.size < 2) return;
      const { px, apart } = pinch();
      zoom = Math.min(Math.max(CLOSEST, least()), Math.max(least(), drag.zoom * apart / drag.apart));
      left = drag.held - px / zoom;
      settleView();
      dirty = true;
      return;
    }
    if (!drag.moved) {
      if (Math.abs(at[0] - drag.px) < 5) return;
      drag.moved = true;
      if (['mark', 'trim'].includes(drag.kind)) drag.before = edit;
      else if (drag.kind === 'join') drag.kind = 'view';
    }
    drag.at = at;
    drag.near = ['head', 'mark'].includes(drag.kind) ? (at[0] < 28 ? -1 : at[0] > wide() - 28 ? 1 : 0) : 0;
    move(at);
  });
  const lifted = (e, tapped) => {
    if (!touches.delete(e.pointerId)) return;
    // After a pinch, wait for both fingers rather than jumping to the one that is left.
    if (drag?.kind === 'pinch') { if (!touches.size) drop(); return; }
    if (tapped && drag && !drag.moved) {
      if (drag.kind === 'join') { picked = { join: drag.join }; adding = false; }
      else if (drag.kind !== 'mark') { const t = Math.min(length(), Math.max(0, timeAt(drag.px))); picked = { clip: clipAt(edit, t) }; seek(t); }
    }
    drop();
  };
  canvas.addEventListener('pointerup', e => lifted(e, true));
  canvas.addEventListener('pointercancel', e => lifted(e, false));
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) return zoomTo(zoom * Math.exp(-e.deltaY / 200), spot(e)[0]);
    left += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / zoom;
    settleView();
    dirty = true;
  }, { passive: false });
  let sliding = false;
  const slide = e => { const box = map.getBoundingClientRect(); left = (e.clientX - box.left) / box.width * length() - wide() / zoom / 2; settleView(); dirty = true; };
  map.addEventListener('pointerdown', e => { map.setPointerCapture(e.pointerId); sliding = true; slide(e); });
  map.addEventListener('pointermove', e => { if (sliding) slide(e); });
  for (const type of ['pointerup', 'pointercancel']) map.addEventListener(type, () => { sliding = false; });
  screen.addEventListener('keydown', e => {
    if (e.target.matches('input, select')) return;
    const undoing = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z';
    if (undoing) e.shiftKey ? step(future, past) : step(past, future);
    else if (e.metaKey || e.ctrlKey) return;
    else if (e.key === ' ' && !e.target.closest('button')) toggle();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') seek(now() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1));
    else if (e.key === 'c') { const next = cutAt(edit, now()); if (next) change(next, { clip: clipAt(next, now() + SHORTEST / 2) }); }
    else return;
    e.preventDefault();
  });

  // ---- Leaving ----

  const changed = () => soundChanged(edit, total) || JSON.stringify(edit.marks) !== JSON.stringify(take.marks);
  function shut() {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    audio.pause();
    URL.revokeObjectURL(url);
    screen.remove();
    close();
  }
  async function leave() {
    if (busy) return;
    audio.pause();
    if (changed() && !await ask('Leave without saving?', { text: 'Your changes here will be lost. The recording stays as it was.', actions: [['Leave without saving', true, 'danger']] })) return;
    if (!busy && screen.isConnected) shut();
  }
  async function done() {
    if (busy) return;
    audio.pause();
    if (!changed()) return shut();
    const how = !soundChanged(edit, total) ? 'marks' : single ? !canHold(edit) ? 'new' : await ask('Keep this track in time?', { text: 'Silence where you cut keeps the rest lined up with the other tracks.', actions: [['Leave silence', 'hold', 'primary'], ['Close the gaps', 'new']] }) : await ask('Save this edit', { text: 'A new take keeps the original as well.', actions: [['Save as a new take', 'new', 'primary'], ['Replace the original', 'replace', 'danger']] });
    if (!how || busy || !screen.isConnected) return;
    busy = true;
    screen.classList.add('saving');
    // Lets the screen show that it is working before the heavy part begins.
    await new Promise(r => setTimeout(r, 50));
    const ok = await save(edit, how);
    busy = false;
    screen.classList.remove('saving');
    if (ok) shut();
  }

  document.body.append(screen);
  // Turning the phone keeps the same moment at the left, and fills the new width if the whole take was showing.
  let width = 0;
  const sizes = new ResizeObserver(() => {
    const all = !width || zoom <= width / Math.max(length(), 0.1) * 0.97;
    width = wide();
    if (all) zoom = 0;
    settleView();
    dirty = true;
  });
  sizes.observe(canvas);
  tools();
  loop();
  canvas.focus({ preventScroll: true });
}
