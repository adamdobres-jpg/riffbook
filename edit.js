// Cutting, joining and crossfading a take. No browser APIs, so Node can test it.
//
// An edit is { clips: [{ from, to, fade }], fadeOut, marks }. Each clip is a stretch of the original recording, in
// seconds, and they play one after another. A clip's fade is the crossfade with the one before it (or the fade in,
// for the first). Marks are in finished time, as they are on a take. Every change returns a new edit, which makes
// undo a list of old ones, and the recording itself is never touched.

export const SHORTEST = 0.05;
const TINY = 1e-6, SOFT = 0.02; // Every cut gets a crossfade just long enough to hide the click.
const size = clip => clip.to - clip.from;
const copyMark = mark => ({ ...mark, id: crypto.randomUUID() });

export const startEdit = (total, marks) => ({ clips: [{ from: 0, to: total, fade: 0 }], fadeOut: 0, marks: marks.map(m => ({ ...m })) });
export const lengthOf = edit => edit.clips.reduce((n, c) => n + size(c), 0);
export function placed(edit) {
  let at = 0;
  return edit.clips.map(clip => ({ ...clip, start: at, end: at += size(clip) }));
}
export const clipAt = (edit, time) => { const i = placed(edit).findIndex(c => time < c.end); return i < 0 ? edit.clips.length - 1 : i; };
// Join 0 is the very start and the last join is the very end. The rest are cuts.
export const unbroken = (edit, i) => i > 0 && i < edit.clips.length && Math.abs(edit.clips[i - 1].to - edit.clips[i].from) < TINY;
export const longestFade = (edit, i) => Math.min(...[edit.clips[i - 1], edit.clips[i]].filter(Boolean).map(size));
export const fadeAt = (edit, i) => unbroken(edit, i) ? 0 : Math.min(i < edit.clips.length ? edit.clips[i].fade : edit.fadeOut, longestFade(edit, i));
export const soundChanged = (edit, total) => edit.clips.some((_, i) => i > 0 && !unbroken(edit, i))
  || Math.abs(edit.clips[0].from) > TINY || Math.abs(edit.clips.at(-1).to - total) > TINY || edit.clips[0].fade > 0 || edit.fadeOut > 0;

// Ties each mark to the sound beneath it, so that marks follow when clips move.
const lift = edit => placed(edit).map(({ start, end, ...clip }) => ({ ...clip,
  inside: edit.marks.filter(m => m.time >= start - TINY && m.time < end - TINY).map(m => ({ ...m, time: m.time - start + clip.from })),
  lead: edit.marks.filter(m => m.kind !== 'keeper' && m.time <= start + TINY).sort((a, b) => a.time - b.time).at(-1)?.kind }));
// Lays clips end to end again. One that has lost the mark it belonged to is given a new one, so the second half of a verse is still a verse.
function settle(edit, clips) {
  const marks = [], used = new Set();
  let start = 0, current;
  for (const { inside, lead, ...clip } of clips) {
    if (lead && lead !== current && !inside.some(m => m.kind !== 'keeper' && m.time - clip.from < SHORTEST)) marks.push(copyMark({ kind: lead, time: start }));
    current = lead ?? current;
    for (const mark of [...inside].sort((a, b) => a.time - b.time)) {
      marks.push({ ...(used.has(mark.id) ? copyMark(mark) : mark), time: mark.time - clip.from + start });
      used.add(mark.id);
      if (mark.kind !== 'keeper') current = mark.kind;
    }
    start += size(clip);
  }
  return { ...edit, clips: clips.map(({ inside, lead, ...clip }) => clip), marks };
}

// Null when it is too close to a cut that is already there.
export function cutAt(edit, time) {
  const i = clipAt(edit, time), clip = placed(edit)[i], at = clip.from + time - clip.start;
  if (at - clip.from < SHORTEST || clip.to - at < SHORTEST) return null;
  const { from, to, fade } = edit.clips[i];
  return { ...edit, clips: edit.clips.toSpliced(i, 1, { from, to: at, fade }, { from: at, to, fade: SOFT }) };
}
export const rejoin = (edit, i) => unbroken(edit, i) ? { ...edit, clips: edit.clips.toSpliced(i - 1, 2, { ...edit.clips[i - 1], to: edit.clips[i].to }) } : edit;
// The first clip's fade is a fade in, so it stays at the start whatever is put there.
const rearrange = (edit, change) => {
  const clips = change(lift(edit)), first = edit.clips[0].fade;
  return settle(edit, clips.map((c, i) => ({ ...c, fade: i ? c.fade || SOFT : first })));
};
export const removeClip = (edit, i) => edit.clips.length > 1 ? rearrange(edit, clips => clips.toSpliced(i, 1)) : edit;
export const repeatClip = (edit, i) => rearrange(edit, clips => clips.toSpliced(i + 1, 0, { ...clips[i], fade: SOFT }));
export const moveClip = (edit, i, by) => edit.clips[i + by] ? rearrange(edit, clips => { const clip = clips[i]; return clips.toSpliced(i, 1).toSpliced(i + by, 0, clip); }) : edit;
// Moves one end of a clip to another place in the recording. Everything after it closes up.
export function trimClip(edit, i, end, to, total) {
  return rearrange(edit, clips => clips.map((clip, n) => {
    if (n !== i) return clip;
    const next = end === 'from' ? { ...clip, from: Math.min(clip.to - SHORTEST, Math.max(0, to)) } : { ...clip, to: Math.max(clip.from + SHORTEST, Math.min(total, to)) };
    return { ...next, inside: clip.inside.filter(m => m.time >= next.from - TINY && m.time < next.to - TINY),
      lead: clip.inside.filter(m => m.kind !== 'keeper' && m.time <= next.from + TINY).sort((a, b) => a.time - b.time).at(-1)?.kind ?? clip.lead };
  }));
}
export const setFade = (edit, i, fade) => i < edit.clips.length ? { ...edit, clips: edit.clips.with(i, { ...edit.clips[i], fade }) } : { ...edit, fadeOut: fade };
export const setMark = (edit, id, change) => ({ ...edit, marks: edit.marks.map(m => m.id === id ? { ...m, ...change } : m) });

// For one track among several: what was cut out is left silent, so that everything after it stays in time with the others.
export const canHold = edit => edit.clips.every((c, i) => !i || c.from >= edit.clips[i - 1].to - TINY) && (edit.clips[0].from > TINY || edit.clips.some((c, i) => i > 0 && !unbroken(edit, i)));
export function renderHeld(samples, rate, edit) {
  const at = t => Math.min(samples.length, Math.max(0, Math.round(t * rate))), out = new Int16Array(at(edit.clips.at(-1).to)), runs = [];
  edit.clips.forEach((c, i) => { if (i && unbroken(edit, i)) runs.at(-1).to = c.to; else runs.push({ from: c.from, to: c.to }); });
  runs.forEach((r, i) => {
    const from = at(r.from), to = at(r.to), short = Math.round(0.005 * rate), rise = i || from ? Math.max(short, i ? 0 : (edit.clips[0].fade || 0) * rate) : (edit.clips[0].fade || 0) * rate, fall = Math.max(to < samples.length ? short : 0, i === runs.length - 1 ? (edit.fadeOut || 0) * rate : 0);
    for (let n = from; n < to; n++) out[n] = samples[n] * Math.min(1, rise ? (n - from) / rise : 1, fall ? (to - n) / fall : 1);
  });
  return out;
}
// The finished sound. offset is where these samples begin on the take, so every layer can be cut in the same places.
export function renderEdit(samples, rate, edit, offset = 0) {
  const joins = [], clips = [];
  edit.clips.forEach((clip, i) => {
    if (unbroken(edit, i)) clips[clips.length - 1].to = clip.to;
    else { clips.push({ ...clip }); joins.push(fadeAt(edit, i)); }
  });
  const out = new Int16Array(Math.round(lengthOf(edit) * rate));
  let at = 0;
  const parts = clips.map(clip => { const start = Math.round(at * rate); at += size(clip); return { start, end: Math.round(at * rate), shift: Math.round((clip.from - offset) * rate) - start }; });
  for (const { start, end, shift } of parts) {
    const first = Math.max(start, -shift), last = Math.min(end, samples.length - shift, out.length);
    if (last > first) out.set(samples.subarray(first + shift, last + shift), first);
  }
  // Each crossfade is centred on its cut, using the sound that was cut away on either side, so nothing shifts in time.
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i - 1].shift, b = parts[i].shift, half = Math.floor(joins[i] * rate / 2), cut = parts[i].start;
    for (let n = Math.max(0, cut - half); n < Math.min(out.length, cut + half); n++) {
      const turn = (n - cut + half + 0.5) / (2 * half) * Math.PI / 2;
      out[n] = Math.max(-32768, Math.min(32767, Math.round((samples[n + a] || 0) * Math.cos(turn) + (samples[n + b] || 0) * Math.sin(turn))));
    }
  }
  const rise = Math.floor(joins[0] * rate), fall = Math.floor(fadeAt(edit, edit.clips.length) * rate);
  for (let n = 0; n < rise; n++) out[n] *= Math.sin(n / rise * Math.PI / 2);
  for (let n = 0; n < fall; n++) out[out.length - 1 - n] *= Math.sin(n / fall * Math.PI / 2);
  return out;
}

// The loudest moment in every `step` samples, from 0 to 1.
export function loudest(samples, step) {
  const out = new Float32Array(Math.ceil(samples.length / step));
  for (let n = 0; n < out.length; n++) {
    let top = 0;
    for (let i = n * step, end = Math.min(samples.length, i + step); i < end; i++) { const v = Math.abs(samples[i]); if (v > top) top = v; }
    out[n] = top / 32768;
  }
  return out;
}
