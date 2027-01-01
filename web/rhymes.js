// Finds rhymes without the internet. The list is made by scripts/make-rhymes.mjs. No browser APIs, so Node can test it.
// Consonants that are easily taken for each other when sung, so that light and ride, or time and fine, nearly rhyme.
const KIN = Object.fromEntries([['t', 'P T K'], ['d', 'B D G'], ['n', 'M N NG'], ['s', 'F TH S SH CH'], ['z', 'V DH Z ZH JH']].flatMap(([kin, all]) => all.split(' ').map(p => [p, kin])));
const nearly = sound => sound.split(' ').map(p => KIN[p] || p).join(' ');
const clean = word => word.toLowerCase().replace(/’/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, '');

// text: the list. Gives back a function from a word to { word, exact, near }, commonest first. Both are empty for a word it can't place.
export function rhymer(text) {
  const groups = text.trim().split('\n').map(line => {
    const cut = line.search(/ \d/), sound = line.slice(0, cut);
    return { sound, near: nearly(sound), words: line.slice(cut + 1).split(' ').flatMap(part => part.slice(1).split(',').map(word => ({ word, level: +part[0] }))) };
  });
  const homes = new Map(), kin = new Map();
  for (const g of groups) { for (const { word } of g.words) homes.set(word, [...(homes.get(word) || []), g]); kin.set(g.near, [...(kin.get(g.near) || []), g]); }
  // A word that isn't there, such as a name, most likely sounds like the words that are spelled like its ending.
  const guess = word => {
    for (let n = Math.min(6, word.length - 1); n >= 3; n--) {
      const votes = new Map(), end = word.slice(-n);
      for (const [other, at] of homes) if (other.endsWith(end)) votes.set(at[0], (votes.get(at[0]) || 0) + 1);
      if (votes.size) return [[...votes].sort((a, b) => b[1] - a[1])[0][0]];
    }
    return [];
  };
  const list = (found, not) => [...new Map(found.flatMap(g => g.words).sort((a, b) => a.level - b.level).map(w => [w.word, w])).keys()].filter(w => !not.has(w));
  return said => {
    const word = clean(said), whole = word.replace(/in'$/, 'ing').replace(/'s$/, 's');
    const at = homes.get(word) || homes.get(whole) || homes.get(whole.replace(/'/g, '')) || guess(whole.replace(/'/g, ''));
    const exact = list(at, new Set([word, whole])), near = list(at.flatMap(g => kin.get(g.near)).filter(g => !at.includes(g)), new Set([word, whole, ...exact]));
    return { word, exact, near };
  };
}
// The word to rhyme with, given where the cursor is: the one it touches, or on an empty line the last word of the line above.
// Chords and headings in brackets don't count.
export function wordAt(text, at) {
  const bare = text.replace(/\[[^[\]\n]*\]/g, m => ' '.repeat(m.length)), from = bare.lastIndexOf('\n', at - 1) + 1, end = bare.indexOf('\n', at), line = bare.slice(from, end < 0 ? undefined : end);
  const words = [...line.matchAll(/[\p{L}'’]+/gu)].filter(m => /\p{L}/u.test(m[0]));
  const near = words.find(m => from + m.index <= at && at <= from + m.index + m[0].length) || words.findLast(m => from + m.index < at) || words[0];
  if (near) return near[0];
  return [...bare.slice(0, from).matchAll(/[\p{L}'’]+/gu)].findLast(m => /\p{L}/u.test(m[0]))?.[0] || '';
}
