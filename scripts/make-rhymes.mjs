// Makes web/rhymes.txt from two npm packages, unpacked: cmu-pronouncing-dictionary (how words sound) and wordlist-english (how common they are).
//   node scripts/make-rhymes.mjs <cmu package folder> <wordlist-english package folder>
// Each line of the file is a rhyming sound and the words that end in it: "AY T 1light,right 2kite". The numbers are how common, 1 the most.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [cmu, list] = process.argv.slice(2).map(p => resolve(p));
const { dictionary } = await import(pathToFileURL(`${cmu}/index.js`)), common = new Map();
[[10], [20], [35]].forEach((levels, n) => levels.forEach(level => ['english', 'american'].forEach(kind => {
  let words = [];
  try { words = JSON.parse(readFileSync(`${list}/${kind}-words-${level}.json`)); } catch { return; }
  for (const w of words) if (/^[a-z]+('[a-z]+)?$/.test(w) && !/'s$/.test(w) && (w.length > 1 || /[ai]/.test(w)) && !common.has(w)) common.set(w, n + 1);
})));
// How singers write them.
for (const w of ["'bout", "'cause", 'gonna', 'wanna', 'gotta', "ain't", "y'all", 'yeah', 'baby', 'oh', 'ooh', 'hey']) if (dictionary[w]) common.set(w, 1);
// Nobody needs these offered to them.
const NOT = /^(nigg|fag|kike|spic$|spics$|chink|gook|wop$|wops$|dyke|tard|retard|cunt|fuck|shit|rape|rapi|raping|molest|whore|slut|cock$|cocks$|cocksuck|cum$|cumm|jizz|tits?$|pussy|pussies|dicks?$|piss|bastard|bitch|asshole|wetback|coon|negro|darky|darkie|halfbreed|tranny|homo$|homos$|porn|anal$|anus|penis|vagina|semen|sperm|genital|scrotum|rectum|rectal|turds?$|fart|nazi)/;
const groups = new Map();
for (const [word, level] of common) {
  if (NOT.test(word)) continue;
  const ways = [dictionary[word], ...[1, 2, 3].map(n => dictionary[`${word}(${n})`])].filter(Boolean), sounds = new Set();
  for (const way of ways) {
    const phones = way.split(' ');
    // From the last stressed vowel to the end.
    let from = phones.findLastIndex(p => /[12]$/.test(p));
    if (from < 0) from = phones.findLastIndex(p => /\d$/.test(p));
    // Past the stressed vowel, a short i and an uh are sung the same.
    if (from >= 0) sounds.add(phones.slice(from).map((p, i) => i && p === 'IH0' ? 'AH' : p.replace(/\d/, '')).join(' '));
  }
  for (const s of sounds) { if (!groups.has(s)) groups.set(s, [[], [], []]); groups.get(s)[level - 1].push(word); }
}
const out = [...groups].sort(([a], [b]) => a < b ? -1 : 1).map(([sound, levels]) => `${sound} ${levels.map((words, n) => words.length ? `${n + 1}${words.sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).join()}` : '').filter(Boolean).join(' ')}`).join('\n');
writeFileSync(new URL('../web/rhymes.txt', import.meta.url), out + '\n');
console.log(groups.size, 'sounds,', common.size, 'words,', out.length, 'bytes');
