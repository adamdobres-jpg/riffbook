// The effects under a channel of the mixer: three lit buttons, each opening its controls just below.
import { BANDS, FLAT, GRAPHICS, HIGHEST, LOWEST, PRESETS, START, THIRDS, centers, graphic, hertz, regraph, response } from './effects.js';
import { makeFFT } from './music.js';

const KINDS = { eq: ['EQ', 'Equalizer'], comp: ['Comp', 'Compressor'], reverb: ['Reverb', 'Reverb'] };
const COLORS = ['#ff8a5c', '#ffc94f', '#7fd6a8', '#8fbcff'], RANGE = 15;
const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;
const named = pitch => { const f = hertz(pitch); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`; };
const COMP = [['Threshold', 'threshold', -60, 0, 1, v => `${v} dB`.replace('-', '−')], ['Ratio', 'ratio', 1, 20, 0.5, v => `${v}:1`], ['Attack', 'attack', 1, 100, 1, v => `${v} ms`], ['Release', 'release', 20, 800, 10, v => `${v} ms`], ['Make-up', 'makeup', 0, 20, 0.5, signed]];
const REVERB = [['Amount', 'amount', 0, 100, 1, v => `${v}%`], ['Size', 'size', 0, 100, 1, v => `${v}%`], ['Brightness', 'tone', 0, 100, 1, v => `${v}%`]];
const ABOUT = { comp: 'Evens out loud and quiet. Lower the threshold for more.', reverb: 'Puts it in a room. A little goes a long way.' };

// turning(fx) runs all the while a control moves, with the effects as they would be.
// track: what the effects are kept on, as track.fx. changed() runs once a setting has settled. state.rack is which one is open.
export function rack({ h, fit, dial }, track, state, changed, more, turning = () => {}) {
  const el = h('div.rack');
  const fx = kind => track.fx?.[kind] || START[kind];
  const put = (kind, change) => { track.fx = { ...track.fx, [kind]: { ...structuredClone(fx(kind)), ...change } }; };
  const isOpen = kind => state.rack === `${track.id} ${kind}`;
  const buttons = () => h('div.sends', {}, Object.entries(KINDS).map(([kind, [short, long]]) => h(`button.send${fx(kind).on ? '.lit' : ''}`, { 'aria-expanded': String(isOpen(kind)), 'aria-label': `${long}, ${fx(kind).on ? 'on' : 'off'}`, onclick: () => show(kind) }, h('i'), short)),
    more && h('button.send.etc', { 'aria-expanded': String(isOpen('more')), 'aria-label': 'Timing and more', onclick: () => show('more') }, '•••'));
  function show(kind) { state.rack = isOpen(kind) ? null : `${track.id} ${kind}`; document.querySelectorAll('.rack').forEach(other => other.redraw()); if (state.rack) el.lastChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  function draw() {
    const kind = Object.keys(KINDS).find(isOpen);
    el.replaceChildren(buttons(), ...(kind ? [panel(kind)] : more && isOpen('more') ? [h('div.unit', {}, more())] : []));
  }
  // Using a control switches its effect on.
  const settle = (kind, change) => { put(kind, { ...change, on: true }); light(kind); turning(track.fx); changed(); };
  const turn = (kind, change) => turning({ ...track.fx, [kind]: { ...fx(kind), ...change, on: true } });
  const light = kind => { const at = Object.keys(KINDS).indexOf(kind), on = fx(kind).on; el.querySelectorAll('.send')[at].classList.toggle('lit', on); if (!isOpen(kind)) return; const power = el.querySelector('.power'); power.setAttribute('aria-pressed', String(on)); power.textContent = on ? 'On' : 'Off'; el.querySelectorAll('.presets button').forEach(b => b.classList.toggle('on', on && suits(kind, b.textContent))); };
  const suits = (kind, name) => Object.entries(PRESETS[kind][name]).every(([k, v]) => JSON.stringify(fx(kind)[k]) === JSON.stringify(v));
  function panel(kind) {
    const on = fx(kind).on;
    return h('div.unit', { role: 'group', 'aria-label': KINDS[kind][1] },
      h('div.row', {}, h('b.grow', {}, KINDS[kind][1]), h('button.power', { 'aria-pressed': String(on), 'aria-label': `${KINDS[kind][1]} on`, onclick: () => { put(kind, { on: !fx(kind).on }); light(kind); turning(track.fx); changed(); } }, on ? 'On' : 'Off')),
      h('div.presets', {}, Object.keys(PRESETS[kind]).map(name => h(`button${on && suits(kind, name) ? '.on' : ''}`, { onclick: () => { settle(kind, structuredClone(PRESETS[kind][name])); draw(); } }, name))),
      kind === 'eq' ? equalizer() : [h('div.knobs', {}, (kind === 'comp' ? COMP : REVERB).map(([label, name, min, max, step, format]) => knob(label, fx(kind)[name], { min, max, step, home: START[kind][name], format, turn: v => turn(kind, { [name]: v }), settle: v => settle(kind, { [name]: v }) }))),
        h('p.soft', {}, ABOUT[kind])]);
  }
  const knob = (label, value, options) => h('div.slot', {}, h('small', { 'aria-hidden': 'true' }, label), dial(label, value, { ...options, always: true }));

  // The graph shows what the four bands do together. Each has a point to drag: across for its frequency, up and down for its gain.
  function equalizer() {
    let band = state.band ?? 2, drag = null;
    const live = structuredClone(fx('eq').bands), canvas = h('canvas.curve', { 'aria-hidden': 'true' }), dials = h('div.knobs'), picks = h('div.bands', { role: 'group', 'aria-label': 'Band' });
    const save = () => { settle('eq', { bands: structuredClone(live) }); }, moved = () => { curve(); turn('eq', { bands: live }); };
    const pitchAt = (x, w) => LOWEST - 0.3 + x / w * (HIGHEST - LOWEST + 0.6), xOf = (pitch, w) => (pitch - LOWEST + 0.3) / (HIGHEST - LOWEST + 0.6) * w, yOf = (gain, hgt) => hgt / 2 - gain / (RANGE + 3) * hgt / 2;
    function curve() {
      if (!canvas.isConnected) return;
      const [c, w, hgt] = fit(canvas);
      c.font = '600 10px Jost, sans-serif';
      c.textAlign = 'center';
      for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const x = xOf(Math.log2(f), w); c.fillStyle = '#ffffff18'; c.fillRect(x, 0, 1, hgt); if (![50, 200, 2000].includes(f)) { c.fillStyle = '#ffffff80'; c.fillText(f < 1000 ? f : `${f / 1000}k`, x, hgt - 5); } }
      for (const g of [-12, 0, 12]) { c.fillStyle = g ? '#ffffff14' : '#ffffff45'; c.fillRect(0, yOf(g, hgt), w, 1); }
      const gains = response({ bands: live }, Array.from({ length: Math.ceil(w / 2) + 1 }, (_, i) => hertz(pitchAt(i * 2, w))));
      c.beginPath();
      gains.forEach((g, i) => c.lineTo(i * 2, yOf(g, hgt)));
      c.strokeStyle = '#ffb65c'; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke();
      c.lineTo(w, yOf(0, hgt)); c.lineTo(0, yOf(0, hgt)); c.fillStyle = '#ffb65c2e'; c.fill();
      live.forEach((b, i) => {
        c.beginPath(); c.arc(xOf(b.pitch, w), yOf(b.gain, hgt), i === band ? 11 : 8.5, 0, 7);
        c.fillStyle = COLORS[i]; c.fill();
        c.lineWidth = i === band ? 2.5 : 1.5; c.strokeStyle = i === band ? '#fff' : '#0009'; c.stroke();
        c.fillStyle = '#1d140d'; c.font = '700 11px Jost, sans-serif'; c.fillText(i + 1, xOf(b.pitch, w), yOf(b.gain, hgt) + 4);
      });
    }
    function controls() {
      const b = live[band], home = BANDS[band];
      picks.replaceChildren(...BANDS.map(({ name }, i) => h('button', { style: `--c:${COLORS[i]}`, 'aria-pressed': String(i === band), onclick: () => choose(i) }, name)));
      dials.replaceChildren(
        knob('Frequency', b.pitch, { min: LOWEST, max: HIGHEST, step: 1 / 12, home: home.pitch, format: named, turn: v => { b.pitch = v; moved(); }, settle: save }),
        knob('Gain', b.gain, { min: -RANGE, max: RANGE, step: 0.5, home: 0, format: signed, turn: v => { b.gain = v; moved(); }, settle: save }),
        ...(home.type === 'peak' ? [knob('Width', +(Math.log2(1 / b.q)).toFixed(4), { min: -3, max: 2, step: 0.25, home: 0, format: v => v === 0 ? 'Normal' : v < 0 ? `Narrow ${-v * 4}` : `Wide ${v * 4}`, turn: v => { b.q = 2 ** -v; moved(); }, settle: save })] : []));
    }
    function choose(i) { band = state.band = i; controls(); curve(); }
    canvas.addEventListener('pointerdown', e => {
      const box = canvas.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top, far = b => Math.hypot(xOf(b.pitch, box.width) - x, yOf(b.gain, box.height) - y);
      const near = live.reduce((best, b, i) => far(b) < far(live[best]) ? i : best, 0);
      if (far(live[near]) > 44) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x, y, pitch: live[near].pitch, gain: live[near].gain, moved: false };
      choose(near);
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const box = canvas.getBoundingClientRect(), x = e.clientX - box.left - drag.x, y = e.clientY - box.top - drag.y, b = live[band];
      if (!drag.moved && Math.hypot(x, y) < 4) return;
      drag.moved = true;
      b.pitch = +(Math.round(Math.min(HIGHEST, Math.max(LOWEST, drag.pitch + x / box.width * (HIGHEST - LOWEST + 0.6))) * 12) / 12).toFixed(4);
      b.gain = Math.round(Math.min(RANGE, Math.max(-RANGE, drag.gain - y / (box.height / 2) * (RANGE + 3))) * 2) / 2;
      controls(); moved();
    });
    const drop = () => { if (drag?.moved) save(); drag = null; };
    canvas.addEventListener('pointerup', drop);
    canvas.addEventListener('pointercancel', drop);
    new ResizeObserver(curve).observe(canvas);
    controls();
    return [canvas, picks, dials];
  }
  el.redraw = draw;
  draw();
  return el;
}

// How strong each third of an octave is at a moment, from 0 to 1 over 60 dB.
export function analyzer() {
  const size = 8192, fft = makeFFT(size), piece = new Float32Array(size);
  return (samples, rate, at) => {
    const from = Math.round(at * rate - size / 2);
    for (let i = 0; i < size; i++) piece[i] = (samples[from + i] || 0) / 32768;
    const mags = fft(piece, 0), wide = rate / size;
    return THIRDS.map(f => {
      const low = f * 2 ** (-1 / 6) / wide, high = Math.min(mags.length - 1, f * 2 ** (1 / 6) / wide);
      let sum = 0;
      for (let i = Math.max(1, Math.ceil(low)); i <= high; i++) sum += mags[i] ** 2;
      // Down low a band can be narrower than one step of the sums.
      if (high - low < 1.5) sum = Math.max(sum, mags[Math.round(f / wide)] ** 2);
      return Math.max(0, Math.min(1, 1 + 10 * Math.log10(sum / (size / 4) ** 2 / 1.5 + 1e-12) / 60));
    });
  };
}
// The graphic equalizer on the whole mix. The sliders stand under the curve they make together. Two taps on one put it back to the middle.
// prefs.bands: how many sliders. prefs.rta: whether to show what is playing behind the curve. hear() gives { samples, rate, at }, or null while nothing plays.
const MOST = 12;
export function graphicEQ({ h, fit, prefs, save, hear, turning = () => {} }, take, changed) {
  const get = () => take.finish?.graphic || { on: false, gains: prefs.bands === 31 ? THIRDS.map(() => 0) : FLAT }, gains = [...get().gains], levels = THIRDS.map(() => 0), tops = THIRDS.map(() => 0);
  let starts, analyze = null, looking = false;
  const power = h('button.power', { 'aria-label': 'Graphic EQ on', onclick: () => put(!get().on) }), canvas = h('canvas.curve.short', { 'aria-hidden': 'true' }), sliders = [], octaves = h('div.octaves');
  const presets = h('div.presets', { role: 'group', 'aria-label': 'Starting points' }, Object.keys(GRAPHICS).map((name, i) => h('button', { onclick: () => { gains.splice(0, gains.length, ...starts[i]); put(true); } }, name)));
  const sizes = [10, 31].map(n => h('button', { onclick: () => { if (gains.length === n) return; prefs.bands = n; save(); gains.splice(0, gains.length, ...regraph(gains, n)); build(); if (take.finish?.graphic) put(get().on); } }, `${n} bands`));
  const rta = h('button', { 'aria-label': 'RTA. Shows the frequencies as it plays', onclick: () => { prefs.rta = !prefs.rta; save(); show(); look(); } }, 'RTA');
  const put = on => { take.finish = { ...take.finish, graphic: { on, gains: [...gains] } }; show(); turning(take.finish.graphic); changed(); };
  const named = f => f < 1000 ? String(Math.floor(f)) : `${+(f / 1000).toFixed(1)}k`;
  function curve() {
    if (!canvas.isConnected) return;
    const [c, w, hgt] = fit(canvas), y = gain => hgt / 2 - gain / (MOST + 4) * hgt / 2;
    const list = centers(gains), step = list.length === 10 ? 1 : 1 / 3, span = list.length * step, xOf = f => (Math.log2(f / list[0]) + step / 2) / span * w;
    if (prefs.rta) {
      const wide = w / span / 3;
      THIRDS.forEach((f, i) => {
        const x = xOf(f) - wide / 2 + 0.75, tall = levels[i] * (hgt - 14);
        c.fillStyle = '#4fb3a5'; c.globalAlpha = 0.75; c.fillRect(x, hgt - 14 - tall, wide - 1.5, tall);
        c.globalAlpha = 1; if (tops[i] > 0.01) { c.fillStyle = '#a5efe2'; c.fillRect(x, hgt - 15 - tops[i] * (hgt - 14), wide - 1.5, 1.5); }
      });
      c.font = '600 10px Jost, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffffff90';
      for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) c.fillText(f < 1000 ? f : `${f / 1000}k`, xOf(f), hgt - 3);
    }
    for (const g of [-MOST, 0, MOST]) { c.fillStyle = g ? '#ffffff14' : '#ffffff45'; c.fillRect(0, y(g), w, 1); }
    // Each slider stands right under its own place on the curve.
    const made = response(graphic(gains), Array.from({ length: Math.ceil(w / 2) + 1 }, (_, i) => list[0] * 2 ** (i * 2 / w * span - step / 2)));
    c.beginPath();
    made.forEach((g, i) => c.lineTo(i * 2, y(g)));
    c.strokeStyle = get().on ? '#ffb65c' : '#8d7f6a'; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke();
    c.lineTo(w, y(0)); c.lineTo(0, y(0)); if (!prefs.rta) { c.fillStyle = get().on ? '#ffb65c2e' : '#ffffff10'; c.fill(); }
  }
  // Real time: what is being heard at this moment, as a bar for each third of an octave. They rise at once and fall slowly, and a line stays at the top for a while.
  function look() {
    if (looking || !prefs.rta) return;
    looking = true;
    const frame = () => {
      if (!canvas.isConnected || !prefs.rta) { looking = false; levels.fill(0); tops.fill(0); return; }
      const heard = hear(), now = heard && (analyze ||= analyzer())(heard.samples, heard.rate, heard.at);
      if (now || tops.some(v => v > 0.001)) { levels.forEach((was, i) => { const v = Math.max(now ? now[i] : 0, was - 0.022); levels[i] = v < 0.001 ? 0 : v; tops[i] = Math.max(v, tops[i] - 0.005, 0); }); curve(); }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function build() {
    starts = Object.values(GRAPHICS).map(all => regraph(all, gains.length));
    sliders.length = 0;
    octaves.classList.toggle('many', gains.length === 31);
    octaves.replaceChildren(...centers(gains).map(slider));
  }
  function show() {
    const { on } = get();
    power.textContent = on ? 'On' : 'Off'; power.setAttribute('aria-pressed', String(on));
    [...presets.children].forEach((b, i) => b.classList.toggle('on', on && starts[i].every((g, n) => g === gains[n])));
    sizes.forEach((b, i) => { const mine = gains.length === [10, 31][i]; b.classList.toggle('on', mine); b.setAttribute('aria-pressed', String(mine)); });
    rta.classList.toggle('on', !!prefs.rta); rta.setAttribute('aria-pressed', String(!!prefs.rta)); canvas.classList.toggle('tall', !!prefs.rta);
    for (const s of sliders) s();
    curve();
  }
  const slider = (f, i) => {
    const cap = h('i.cap'), text = h('b.nums'), rail = h('div.rail', { role: 'slider', tabIndex: 0, 'aria-label': f < 1000 ? `${Math.floor(f)} hertz` : `${f / 1000} kilohertz`, 'aria-orientation': 'vertical', 'aria-valuemin': -MOST, 'aria-valuemax': MOST }, cap);
    let drag = null, tapped = 0, wait;
    sliders.push(() => {
      const g = gains[i];
      rail.style.setProperty('--at', (g + MOST) / (2 * MOST));
      text.textContent = g ? `${g > 0 ? '+' : '−'}${Math.abs(g)}` : '0'; text.classList.toggle('moved', !!g);
      rail.setAttribute('aria-valuenow', g); rail.setAttribute('aria-valuetext', `${g} dB`);
    });
    const set = g => { g = Math.round(Math.min(MOST, Math.max(-MOST, g)) * 2) / 2; if (Math.abs(g) < 0.75 && drag) g = 0; if (g !== gains[i]) { gains[i] = g; show(); turning({ on: true, gains }); } };
    const settle = () => { clearTimeout(wait); wait = setTimeout(() => put(true), 60); };
    rail.addEventListener('pointerdown', e => { rail.setPointerCapture(e.pointerId); drag = { y: e.clientY, from: gains[i], moved: false }; });
    rail.addEventListener('pointermove', e => { if (!drag) return; const by = drag.y - e.clientY; if (Math.abs(by) > 3) drag.moved = true; if (drag.moved) set(drag.from + by / (rail.clientHeight - cap.offsetHeight) * 2 * MOST); });
    const drop = e => {
      if (!drag) return;
      const { moved } = drag;
      drag = null;
      if (moved) settle(); else if (e.timeStamp - tapped < 350) { set(0); settle(); } else tapped = e.timeStamp;
    };
    rail.addEventListener('pointerup', drop);
    rail.addEventListener('pointercancel', drop);
    rail.addEventListener('keydown', e => { const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (by) { e.preventDefault(); set(gains[i] + by * 0.5); settle(); } });
    return h('div.octave10', {}, text, rail, h('small', { 'aria-hidden': 'true' }, named(f)));
  };
  const el = h('div.unit', { role: 'group', 'aria-label': 'Graphic EQ' }, h('div.row', {}, h('div.presets.grow.views', {}, sizes, rta), power), canvas, octaves, presets,
    h('p.soft', {}, 'Slide up for more, down for less. Two taps put a slider back. Lows are on the left and highs on the right. RTA shows what you’re hearing while it plays, with the EQ on it. With 31 bands, swipe sideways between the sliders for the rest.'));
  new ResizeObserver(curve).observe(canvas);
  build();
  show();
  look();
  return el;
}

// The upright fader of a channel. Even steps of it sound even, and it is at 0 dB four fifths of the way up.
const TOP = 1.5, gainAt = place => TOP * place * place, placeOf = gain => Math.sqrt(gain / TOP), decibels = gain => gain < 0.002 ? '−∞' : `${gain > 1.005 ? '+' : gain < 0.995 ? '−' : ''}${Math.abs(20 * Math.log10(gain)).toFixed(1)}`;
export function fader(label, gain, change, turn) {
  const make = (tag, name) => { const el = document.createElement(tag); el.className = name; return el; };
  const el = make('div', 'slot-fader'), cap = make('i', 'cap'), text = make('span', 'decibels nums');
  let place = placeOf(gain), drag = null, wait, tapped = 0;
  Object.assign(el, { tabIndex: 0 });
  for (const [k, v] of Object.entries({ role: 'slider', 'aria-label': label, 'aria-orientation': 'vertical', 'aria-valuemin': 0, 'aria-valuemax': 100 })) el.setAttribute(k, v);
  el.style.setProperty('--unity', placeOf(1));
  el.append(cap);
  const show = () => { el.style.setProperty('--at', place); text.textContent = decibels(gainAt(place)); el.setAttribute('aria-valuenow', Math.round(place * 100)); el.setAttribute('aria-valuetext', `${text.textContent} dB`); };
  const set = to => { place = Math.min(1, Math.max(0, to)); if (Math.abs(place - placeOf(1)) < 0.012) place = placeOf(1); show(); turn?.(gainAt(place)); };
  const settle = () => { clearTimeout(wait); wait = setTimeout(() => change(+gainAt(place).toFixed(4)), 60); };
  // It moves by as much as the finger does, so touching it never makes it jump. Two taps put it back to 0 dB.
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); drag = { y: e.clientY, from: place, moved: false }; });
  el.addEventListener('pointermove', e => { if (!drag) return; const by = drag.y - e.clientY; if (Math.abs(by) > 3) drag.moved = true; if (drag.moved) set(drag.from + by / (el.clientHeight - cap.offsetHeight)); });
  const drop = e => {
    if (!drag) return;
    if (drag.moved) settle();
    else if (e.timeStamp - tapped < 350) { set(placeOf(1)); settle(); } else tapped = e.timeStamp;
    drag = null;
  };
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);
  el.addEventListener('keydown', e => { const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (by) { e.preventDefault(); set(place + by * 0.02); settle(); } });
  show();
  return { el, text };
}
// A level meter, from -45 dB at the foot to 0 dB at the top.
export function meter() {
  const el = document.createElement('div');
  el.className = 'level';
  el.setAttribute('aria-hidden', 'true');
  el.append(document.createElement('i'));
  el.show = level => { el.firstChild.style.clipPath = `inset(${(100 - Math.min(1, Math.max(0, 1 + (20 * Math.log10(level + 1e-6) + 3) / 45)) * 100).toFixed(1)}% 0 0 0)`; };
  el.show(0);
  return el;
}
