// Recording while a part of the song goes round: the one long recording is cut into a take for each time round.
const SMOOTH = 0.008;
// loop: [from, to] in seconds. beat: how long a beat is, if the song was played to one, so that the part starts and ends on it.
export function tidyLoop([from, to], length, beat) {
  if (!beat) return [from, to];
  const start = Math.round(from / beat) * beat, last = to > length - 0.3;
  return [start, Math.max(start + beat, (last ? Math.ceil(to / beat - 0.05) : Math.round(to / beat)) * beat)];
}
// Which beats fall in a stretch of time, as [seconds after the start, beat of the song], when the part from..from + length goes round.
export function* beatsOf(from, length, beat) {
  for (let round = 0; ; round++) for (let n = Math.ceil(from / beat - 1e-6); n * beat < from + length - 1e-6; n++) yield [round * length + n * beat - from, n];
}
// Where each time round starts and ends in the recording. What is left over at the end counts if there is enough of it, or nothing else.
// full: how many are whole.
export function cutRounds(total, size, rate) {
  const full = Math.floor(total / size), rest = total - full * size, cuts = Array.from({ length: full }, (_, i) => [i * size, (i + 1) * size]);
  if (!full || rest > Math.max(size / 4, rate * 1.5)) cuts.push([full * size, total]);
  return { cuts, full };
}
// A piece with its ends eased, so that it doesn't click.
export function easeEnds(piece, rate) {
  const out = Int16Array.from(piece), n = Math.min(Math.round(rate * SMOOTH), out.length >> 1);
  for (let i = 0; i < n; i++) { out[i] = out[i] * i / n; out[out.length - 1 - i] = out[out.length - 1 - i] * i / n; }
  return out;
}
// The old take with the new piece in its place. at: where in the old one the piece goes, in samples, which may be before its start or past its end.
// Gives back the samples, and how far before the old one they start.
export function punchIn(old, piece, at, rate) {
  const before = Math.max(0, -at), from = at + before, out = new Int16Array(Math.max(before + old.length, from + piece.length)), n = Math.min(Math.round(rate * SMOOTH), piece.length >> 1);
  out.set(old, before);
  for (let i = 0; i < piece.length; i++) { const part = Math.min(1, i / n, (piece.length - 1 - i) / n); out[from + i] = Math.round(out[from + i] * (1 - part) + piece[i] * part); }
  return { samples: out, before };
}
