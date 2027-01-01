// The page where a whole song is finished: mastering, and the sound of an old machine.
import { STYLES, START_FINISH, TAPES, TARGETS } from './master.js';

const number = v => v.toFixed(1).replace('-', '−');
// What the mastering did, in plain words.
export function inWords({ tone: [low, mud, edge, air], evened, turned, aim, after }) {
  const did = [];
  if (low <= -1 || mud <= -1) did.push('cleared some boom'); else if (low >= 1 || mud >= 1) did.push('added warmth');
  if (edge >= 1) did.push('brought the voice forward'); else if (edge <= -1) did.push('softened the harsh edge');
  if (air >= 1) did.push('added sparkle'); else if (air <= -1) did.push('smoothed the top');
  if (evened) did.push('evened out loud and quiet');
  if (turned > 1) did.push('tamed the peaks');
  const list = did.length > 1 ? `${did.slice(0, -1).join(', ')} and ${did.at(-1)}` : did[0];
  return `${list ? `It ${list}.` : 'The balance was already good, so it only set the loudness.'}${after < aim - 0.5 ? ' It stopped a little short of the target, because any louder would sound squashed.' : ''}`;
}
// changed() runs when a setting has changed. report() gives the latest result of the mastering, if there is one.
export function finishUnits({ h, dial }, take, changed, report) {
  const el = h('div'), get = kind => take.finish?.[kind] || START_FINISH[kind];
  const set = (kind, change) => { take.finish = { ...take.finish, [kind]: { ...get(kind), on: true, ...change } }; draw(); changed(); };
  const power = (kind, label) => h('button.power', { 'aria-pressed': String(get(kind).on), 'aria-label': `${label} on`, onclick: () => set(kind, { on: !get(kind).on }) }, get(kind).on ? 'On' : 'Off');
  const choices = (kind, key, label, all) => h('div.presets.wrap', { role: 'group', 'aria-label': label }, Object.entries(all).map(([id, name]) => h(`button${get(kind).on && get(kind)[key] === id ? '.on' : ''}`, { 'aria-pressed': String(get(kind).on && get(kind)[key] === id), onclick: () => set(kind, { [key]: id }) }, name)));
  const names = all => Object.fromEntries(Object.entries(all).map(([id, v]) => [id, v.label || v[0]]));
  const result = h('div', { role: 'status' });
  el.show = () => {
    const r = get('master').on && report(), box = (label, value, unit) => h('span', {}, h('small', {}, label), h('b.nums', {}, value), h('small', {}, unit));
    result.replaceChildren(...(r ? [h('div.pair2', {}, box('Before', number(r.before), 'LUFS'), box('Now', number(r.after), 'LUFS'), box('Peak', number(r.peak), 'dB')), h('p.soft', {}, inWords(r)), h('p.soft', {}, 'While this is on, it sets the loudness, not the master fader.')]
      : [h('p.soft', {}, get('master').on ? '' : 'Measures your song, balances the tone, evens it out and sets it to the right loudness. It is a careful set of rules, not AI.')]));
  };
  function draw() {
    const tape = get('tape'), target = TARGETS[get('master').target];
    el.replaceChildren(
      h('div.unit', { role: 'group', 'aria-label': 'Smart master' }, h('div.row', {}, h('b.grow', {}, 'Smart master'), power('master', 'Smart master')),
        h('span.label', {}, `Where it’s going${get('master').on ? `: ${number(target[1])} LUFS` : ''}`), choices('master', 'target', 'Where it’s going', names(TARGETS)),
        h('span.label', {}, 'Style'), choices('master', 'style', 'Style', names(STYLES)), result),
      h('div.unit', { role: 'group', 'aria-label': 'Tape sound' }, h('div.row', {}, h('b.grow', {}, 'Tape sound'), power('tape', 'Tape sound')),
        choices('tape', 'kind', 'Machine', names(TAPES)),
        h('div.slot', {}, h('small', { 'aria-hidden': 'true' }, 'Amount'), dial('Amount', tape.amount, { min: 0, max: 100, step: 5, home: START_FINISH.tape.amount, format: v => `${v}%`, always: true, settle: v => set('tape', { amount: v }) }))));
    el.show();
  }
  draw();
  return el;
}
