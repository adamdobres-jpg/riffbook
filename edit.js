// Cutting, joining and crossfading a take. No browser APIs, so Node can test it.
//
// An edit is { clips: [{ from, to, fade, silent, auto }], fadeOut, marks }. Each clip is a stretch of the original recording, in
// seconds, and they play one after another. A clip's fade is the crossfade with the one before it (or the fade in,
// for the first). A silent clip is a gap: it lasts as long as the sound it took the place of. auto is a fade whose
// length was chosen by autoFades. Marks are in finished time, as they are on a take. Every change returns a new edit, which makes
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
const follows = (a, b) => Math.abs(a.to - b.from) < TINY;
export const unbroken = (edit, i) => {
  const a = edit.clips[i - 1], b = edit.clips[i];
  return !!a && !!b && !a.silent === !b.silent && (!!a.silent || follows(a, b));
};
// Beside a gap there is only one sound to fade.
export const longestFade = (edit, i) => Math.min(...[edit.clips[i - 1], edit.clips[i]].filter(c => c && !c.silent).map(size), lengthOf(edit));
export const fadeAt = (edit, i) => unbroken(edit, i) ? 0 : Math.min(i < edit.clips.length ? edit.clips[i].fade : edit.fadeOut, longestFade(edit, i));
export const soundChanged = (edit, total) => edit.clips.some((c, i) => c.silent || i > 0 && !unbroken(edit, i))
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
  const whole = edit.clips[i];
  return { ...edit, clips: edit.clips.toSpliced(i, 1, { ...whole, to: at }, { ...whole, from: at, fade: SOFT, auto: false }) };
}
export const rejoin = (edit, i) => unbroken(edit, i) && follows(edit.clips[i - 1], edit.clips[i]) ? { ...edit, clips: edit.clips.toSpliced(i - 1, 2, { ...edit.clips[i - 1], to: edit.clips[i].to }) } : edit;
// The first clip's fade is a fade in, so it stays at the start whatever is put there.
const rearrange = (edit, change) => {
  const clips = change(lift(edit)), first = edit.clips[0].fade;
  return settle(edit, clips.map((c, i) => ({ ...c, fade: i ? c.fade || SOFT : first })));
};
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
export const setFade = (edit, i, fade) => i < edit.clips.length ? { ...edit, clips: edit.clips.with(i, { ...edit.clips[i], fade, auto: false }) } : { ...edit, fadeOut: fade };
export const setMark = (edit, id, change) => ({ ...edit, marks: edit.marks.map(m => m.id === id ? { ...m, ...change } : m) });

// Makes a stretch into pieces of its own. An end that is very near a cut goes to it. Gives the edit with the first piece of the stretch and the one after the last.
export const snap = (edit, time) => [0, ...placed(edit).map(c => c.end)].find(at => Math.abs(at - time) < SHORTEST) ?? time;
export function isolate(edit, from, to) {
  from = snap(edit, from); to = snap(edit, to);
  if (to - from < SHORTEST - TINY) return null;
  for (const at of [from, to]) edit = cutAt(edit, at) || edit;
  const all = placed(edit), first = all.findIndex(c => c.start > from - TINY), last = all.findIndex(c => c.end > to - TINY) + 1;
  return last > first && first >= 0 ? { edit, first, last } : null;
}
// Takes out the clips from first up to last, and either closes up or leaves a gap that keeps everything after it in time.
export function takeOut(edit, first, last, gap) {
  if (!gap) return last - first < edit.clips.length ? rearrange(edit, clips => clips.toSpliced(first, last - first)) : edit;
  return { ...edit, clips: edit.clips.map((c, i) => i >= first && i < last ? { ...c, silent: true, fade: SOFT, auto: false } : i === last ? { ...c, fade: SOFT, auto: false } : c) };
}
export const fillGap = (edit, i) => ({ ...edit, clips: edit.clips.with(i, { ...edit.clips[i], silent: false }) });
// For one track among several: an end is pulled in and leaves a gap, or back out over a gap, so the rest stays in time with the other tracks.
export function trimInPlace(edit, i, end, to) {
  const clip = edit.clips[i], front = end === 'from', n = front ? i - 1 : i + 1, next = edit.clips[n], room = next?.silent ? size(next) : 0;
  to = front ? Math.min(clip.to - SHORTEST, Math.max(clip.from - room, 0, to)) : Math.max(clip.from + SHORTEST, Math.min(clip.to + room, to));
  const by = front ? to - clip.from : clip.to - to; // How much shorter it gets.
  if (Math.abs(by) < TINY) return edit;
  const clips = edit.clips.with(i, { ...clip, [end]: to });
  const gap = front ? { from: clip.from, to, fade: 0, silent: true } : { from: to, to: clip.to, fade: SOFT, silent: true };
  if (!next?.silent) {
    if (front) clips[i] = { ...clips[i], fade: SOFT, auto: false }; else if (next) clips[n] = { ...next, fade: SOFT, auto: false };
    clips.splice(front ? i : i + 1, 0, front && i ? { ...gap, fade: SOFT } : gap);
  } else if (size(next) + by < TINY) {
    clips.splice(n, 1);
    // The sound beyond the gap now meets this one, or this is the start or end of the recording again.
    const meets = front ? n : i + 1;
    if (clips[meets]) clips[meets] = { ...clips[meets], fade: meets ? SOFT : 0, auto: false };
  } else clips[n] = { ...next, ...(front ? { to: next.to + by } : { from: next.from - by }) };
  return { ...edit, clips };
}

// Chooses how long each crossfade should be by listening to both sides of the cut: short where it is quiet or where a
// note begins, so that nothing is smeared, and long where one held sound turns into another.
export function autoFade(samples, rate, edit, i) {
  const a = edit.clips[i - 1], b = edit.clips[i], longest = longestFade(edit, i);
  const level = (from, to) => {
    let sum = 0, n = 0;
    for (let k = Math.max(0, Math.round(from * rate)), end = Math.min(samples.length, Math.round(to * rate)); k < end; k++, n++) sum += samples[k] ** 2;
    return n ? Math.sqrt(sum / n) / 32768 : 0;
  };
  if (!a || !b || a.silent || b.silent) return Math.min(0.04, longest);
  const before = level(a.to - 0.08, a.to), after = level(b.from, b.from + 0.08), lead = level(b.from - 0.08, b.from);
  const wanted = Math.min(before, after) < 0.004 ? 0.03 : level(b.from, b.from + 0.04) > lead * 2 || level(b.from + 0.04, b.from + 0.12) > after * 1.8 ? 0.04 : Math.max(before, after) > 3 * Math.min(before, after) ? 0.08 : 0.16;
  // Never more than half a piece, so the fades at its two ends don't run into each other.
  return Math.min(wanted, longest / 2);
}
// Every cut that has not been given a fade by hand.
export const autoFades = (samples, rate, edit) => ({ ...edit, clips: edit.clips.map((c, i) => i && !unbroken(edit, i) && (c.auto || c.fade === SOFT) ? { ...c, fade: autoFade(samples, rate, edit, i), auto: true } : c) });

// The finished sound. offset is where these samples begin on the take, so every layer can be cut in the same places.
export function renderEdit(samples, rate, edit, offset = 0) {
  const joins = [], clips = [];
  edit.clips.forEach((clip, i) => {
    if (unbroken(edit, i)) clips[clips.length - 1].to += size(clip);
    else { clips.push({ ...clip }); joins.push(fadeAt(edit, i)); }
  });
  const out = new Int16Array(Math.round(lengthOf(edit) * rate));
  let at = 0;
  const parts = clips.map(clip => { const start = Math.round(at * rate); at += size(clip); return { start, end: Math.round(at * rate), silent: clip.silent, shift: Math.round((clip.from - offset) * rate) - start }; });
  for (const { start, end, shift, silent } of parts) {
    if (silent) continue;
    const first = Math.max(start, -shift), last = Math.min(end, samples.length - shift, out.length);
    if (last > first) out.set(samples.subarray(first + shift, last + shift), first);
  }
  // Each crossfade is centred on its cut, using the sound that was cut away on either side, so nothing shifts in time.
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i - 1].shift, b = parts[i].shift, half = Math.floor(joins[i] * rate / 2), cut = parts[i].start;
    // Beside a gap the fade stays on the side that has sound, so none of what was taken out is heard.
    if (parts[i - 1].silent || parts[i].silent) {
      const way = parts[i].silent ? -1 : 1, first = way < 0 ? cut - 1 : cut;
      for (let n = 0; n < half * 2 && first + n * way >= 0 && first + n * way < out.length; n++) out[first + n * way] *= Math.sin(n / (half * 2) * Math.PI / 2);
      continue;
    }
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
