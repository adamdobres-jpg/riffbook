// The sums behind the sound check in lineup.js.
export const CHIRPS = 8, LONGEST = 0.5;
// A short rising chirp. It lines up with itself in only one place, so it can be found under noise.
export function chirp(rate) {
  const n = Math.round(rate * 0.012), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / rate; out[i] = Math.sin(2 * Math.PI * (1500 * t + (4500 / 0.012) * t * t / 2)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))); }
  return out;
}
// How long after each of `starts` the chirp was heard, in seconds, or null if that isn't clear. heard: everything from the
// microphone. starts: where in it each chirp was sent, in samples.
export function measureDelay(heard, starts, rate) {
  const wave = chirp(rate), found = [];
  for (const start of starts) {
    const reach = Math.min(Math.round(LONGEST * rate), heard.length - wave.length - start);
    if (reach < wave.length) continue;
    let best = 0, at = 0, sum = 0;
    for (let lag = 0; lag < reach; lag++) {
      let match = 0;
      for (let i = 0; i < wave.length; i++) match += heard[start + lag + i] * wave[i];
      match = Math.abs(match);
      sum += match * match;
      if (match > best) { best = match; at = lag; }
    }
    if (best > 7 * Math.sqrt(sum / reach)) found.push(at / rate);
  }
  const middle = [...found].sort((a, b) => a - b)[found.length >> 1], agree = found.filter(d => Math.abs(d - middle) < 0.003);
  return agree.length >= CHIRPS * 0.6 ? agree.reduce((a, b) => a + b, 0) / agree.length : null;
}
