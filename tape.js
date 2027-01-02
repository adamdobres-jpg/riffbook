// The tape machine: reels, a level meter, a counter and a row of keys.
const SVG = 'http://www.w3.org/2000/svg';
function draw(tag, attributes, ...children) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}
const ICONS = {
  record: () => draw('circle', { cx: 12, cy: 12, r: 8, class: 'red' }),
  stop: () => draw('rect', { x: 5, y: 5, width: 14, height: 14 }),
  play: () => draw('path', { d: 'M6 4l14 8-14 8z' }),
  pause: () => draw('path', { d: 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' }),
  rewind: () => draw('path', { d: 'M12 4v16L2 12zM22 4v16l-10-8z' }),
  loop: () => draw('path', { d: 'M4 13V11a4 4 0 0 1 4-4h8M13 3l4 4-4 4M20 11v2a4 4 0 0 1-4 4H8M11 21l-4-4 4-4', class: 'line' }),
};

// A key with a picture and its name printed underneath. Extra attributes go on the button.
export function key(icon, label, attributes = {}) {
  const el = document.createElement('button'), name = document.createElement('span');
  el.className = 'key ' + (attributes.class || '');
  if (ICONS[icon]) el.append(draw('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ICONS[icon]()));
  name.textContent = label;
  el.append(name);
  for (const [k, v] of Object.entries(attributes)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k !== 'class' && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  // A small knock under the finger, on phones that allow it.
  el.addEventListener('pointerdown', () => navigator.vibrate?.(8));
  el.press = down => el.classList.toggle('down', down);
  el.rename = text => { if (name.textContent !== text) name.textContent = text; };
  el.picture = next => { if (next !== icon) el.querySelector('svg').replaceChildren(ICONS[icon = next]()); };
  return el;
}

const art = name => new URL(`art/${name}.webp`, import.meta.url).href;
const artwork = inside => { const el = document.createElement('span'); el.setAttribute('aria-hidden', 'true'); el.innerHTML = `<svg viewBox="0 0 48 48">${inside}</svg>`; return el; };
// A wooden metronome, its pendulum pivoting near the foot with a brass weight part of the way up.
export const metronomeArt = () => artwork(`<image href="${art('metronome')}" x="7.9" y="1.5" width="32.2" height="46"/><g class="pendulum"><image href="${art('pendulum')}" x="21" y="3" width="6" height="35.5" preserveAspectRatio="none"/></g>`);
// A vintage snare drum in black pearl, and its sticks.
export const drumArt = () => artwork(`<image href="${art('drum')}" x="1.5" y="9" width="45" height="39.8"/>${[['left', 21, 133.3], ['right', 27, -133.3]].map(([side, x, turn]) => `<g class="stick ${side}"><image href="${art('stick')}" transform="translate(${x} 20.5) rotate(${turn})" x="-1.4" width="2.8" height="24" preserveAspectRatio="none"/></g>`).join('')}`);

// The mark of a favourite: a gold record.
export const goldRecord = () => draw('svg', { viewBox: '0 0 24 24', class: 'gold', 'aria-hidden': 'true' },
  draw('circle', { cx: 12, cy: 12, r: 11, fill: '#e3ac2b', stroke: '#8a5f0c', 'stroke-width': 1 }),
  draw('path', { d: 'M12 12L5.5 3.6A10.6 10.6 0 0 1 10 1.6zM12 12l6.5 8.4a10.6 10.6 0 0 1-4.5 2z', fill: '#fff0b0' }),
  ...[8.6, 6.4].map(r => draw('circle', { cx: 12, cy: 12, r, fill: 'none', stroke: '#94680f', 'stroke-width': .8 })),
  draw('circle', { cx: 12, cy: 12, r: 4, fill: '#b3261e' }), draw('circle', { cx: 12, cy: 12, r: 1.1, fill: '#fff6dc' }));

// ---- The machine's face ----

export const FINISHES = {
  cream: { label: 'Cream, 1960s', face: ['#f4ead2', '#e4d6b6', '#cbbb96'], grain: '#7a5c2a', ink: '#5a4527' },
  black: { label: 'Studio black', face: ['#3a3c3e', '#26282a', '#151617'], grain: '#ffffff', ink: '#c9c3b4' },
  silver: { label: 'Brushed silver, 1970s', face: ['#e9ebea', '#c3c7c8', '#989d9f'], grain: '#20282a', ink: '#33393b' },
};
const W = 360, H = 162, REELS = [{ x: 70, y: 74 }, { x: 290, y: 74 }], R = 60, METER = { x: 139, y: 14, w: 82, h: 58 };
const TAU = Math.PI * 2;

export function rounded(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
export function shades(gradient, stops) { stops.forEach((s, i) => gradient.addColorStop(i / (stops.length - 1), s)); return gradient; }
// Light catching turned metal: bright and dark wedges round a centre.
function sheen(c, x, y, stops) { return shades(c.createConicGradient ? c.createConicGradient(-0.7, x, y) : c.createLinearGradient(x - R, y - R, x + R, y + R), stops); }

function screw(c, x, y, turn) {
  c.fillStyle = shades(c.createRadialGradient(x - 1, y - 1.2, 0.3, x, y, 4.2), ['#ffffff', '#b9bcbd', '#5d6162']);
  c.beginPath(); c.arc(x, y, 3.8, 0, TAU); c.fill();
  c.strokeStyle = '#0009'; c.lineWidth = 0.6; c.stroke();
  c.save(); c.translate(x, y); c.rotate(turn); c.lineWidth = 1.1; c.strokeStyle = '#2a2c2d'; c.beginPath(); c.moveTo(-2.7, 0); c.lineTo(2.7, 0); c.stroke(); c.restore();
}
export function plate(c, f, W, H) {
  c.fillStyle = shades(c.createLinearGradient(0, 0, W * 0.25, H), f.face);
  c.fillRect(0, 0, W, H);
  // Brushing: fine lines, the same every time.
  let seed = 7;
  const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  c.strokeStyle = f.grain; c.lineWidth = 0.35;
  for (let i = 0; i < 260; i++) { const y = chance() * H, x = chance() * W - 60; c.globalAlpha = chance() * 0.13; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 60 + chance() * 200, y); c.stroke(); }
  c.globalAlpha = 1;
  [[9, 9, 0.5], [W - 9, 9, 1.9], [9, H - 9, 2.6], [W - 9, H - 9, 0.2]].forEach(s => screw(c, ...s));
}
// The machine is photographed in parts, and what moves is put together here: the tape, the windows through the reels, the needle and the counter.
// The light on turned metal stays put as it spins, so only the holes in each reel turn, which keeps it smooth and the pictures few.
const pictures = new Map();
const picture = name => pictures.get(name) || pictures.set(name, new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => { pictures.delete(name); reject(new Error(`No picture: ${name}`)); }; img.src = art(name); })).get(name);
const partsOf = finish => Promise.all([`face-${finish}`, `reels-${finish}`, 'pack', 'rotor'].map(picture)).then(([face, reels, pack, rotor]) => ({ face, reels, pack, rotor }));

// The part of a picture round a point, drawn where it belongs.
const piece = (c, img, x, y, w, h) => { const k = img.width / W; c.drawImage(img, x * k, y * k, w * k, h * k, x, y, w, h); };
let windows = null;
function reelHoles() {
  if (windows) return windows;
  const path = windows = new Path2D(), at = (angle, r) => [Math.cos(angle) * r, Math.sin(angle) * r], out = 52.5, near = 23.5, soft = 4.5;
  for (let i = 0; i < 3; i++) {
    const mid = i * TAU / 3, wide = 0.76, tight = 0.52, sides = [1, -1].map(s => { const [ax, ay] = at(mid + s * wide, out), [bx, by] = at(mid + s * tight, near), long = Math.hypot(bx - ax, by - ay), t = soft / long; return { corner: [ax, ay], foot: [bx, by], from: [ax + (bx - ax) * t, ay + (by - ay) * t], to: [bx - (bx - ax) * t, by - (by - ay) * t] }; }), [right, left] = sides;
    path.moveTo(...at(mid - wide + soft / out, out));
    path.arc(0, 0, out, mid - wide + soft / out, mid + wide - soft / out);
    path.quadraticCurveTo(...right.corner, ...right.from); path.lineTo(...right.to);
    path.quadraticCurveTo(...right.foot, ...at(mid + tight - soft / near, near));
    path.arc(0, 0, near, mid + tight - soft / near, mid - tight + soft / near, true);
    path.quadraticCurveTo(...left.foot, ...left.to); path.lineTo(...left.from);
    path.quadraticCurveTo(...left.corner, ...at(mid - wide + soft / out, out));
    path.closePath();
    const [hx, hy] = at(mid + TAU / 6, 43); path.moveTo(hx + 2.2, hy); path.arc(hx, hy, 2.2, 0, TAU); path.closePath();
  }
  return path;
}
let flange = null;
const metal = () => { if (!flange) { flange = new Path2D(reelHoles()); flange.moveTo(R + 1, 0); flange.arc(0, 0, R + 1, 0, TAU); } return flange; };
function drawReel(c, { x, y }, pack, angle, { pack: tape, reels, rotor }) {
  c.save(); c.beginPath(); c.arc(x, y, pack, 0, TAU); c.clip(); piece(c, tape, x - 57, y - 57, 114, 114); c.restore();
  c.strokeStyle = '#0008'; c.lineWidth = 0.8; c.beginPath(); c.arc(x, y, pack, 0, TAU); c.stroke();
  // The shadow of the metal on the tape behind it.
  c.fillStyle = '#0003';
  for (const by of [0.9, 1.8]) { c.save(); c.translate(x + by * 0.7, y + by); c.rotate(angle); c.fill(metal(), 'evenodd'); c.restore(); }
  c.save(); c.translate(x, y); c.rotate(angle); c.clip(metal(), 'evenodd'); c.rotate(-angle); c.translate(-x, -y); piece(c, reels, x - 61, y - 61, 122, 122); c.restore();
  c.save(); c.translate(x, y); c.rotate(angle);
  c.strokeStyle = '#0006'; c.lineWidth = 1.3; c.stroke(reelHoles()); c.strokeStyle = '#fffaf0c0'; c.lineWidth = 0.55; c.stroke(reelHoles());
  c.drawImage(rotor, -18, -18, 36, 36);
  c.restore();
}
// Where each mark sits on the arc: how far across the needle goes.
const across = vu => Math.min(1.04, 10 ** (vu / 20) * 0.708);
function drawNeedle(c, needle, lit) {
  const { x, y, w, h } = METER, cx = x + w / 2, cy = y + h + 14, a = (needle - 0.5) * 1.34 - Math.PI / 2, tip = [cx + Math.cos(a) * 58.5, cy + Math.sin(a) * 58.5];
  c.save(); rounded(c, x + 1.5, y + 1.5, w - 3, h - 3, 2); c.clip();
  if (!lit) { c.fillStyle = '#2a180a6b'; c.fillRect(x, y, w, h); }
  c.beginPath(); c.rect(x, y, w, h - 3.8); c.clip();
  c.strokeStyle = '#3a200040'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx + 1.6, cy + 2); c.lineTo(tip[0] + 1.6, tip[1] + 2); c.stroke();
  c.strokeStyle = '#15110c'; c.lineWidth = 1; c.beginPath(); c.moveTo(cx, cy); c.lineTo(...tip); c.stroke();
  c.restore();
}
function drawCounter(c, seconds) {
  const w = 13.2, x = 180 - w * 2, y = 87.4, h = 20.2, tenths = Math.max(0, seconds);
  c.font = '600 16px Jost, Futura, sans-serif'; c.textAlign = 'center';
  // Each drum starts to turn just before the one to its right comes round to nought.
  [1000, 100, 10, 1].forEach((unit, i) => {
    const value = tenths / unit, whole = Math.floor(value), part = value - whole, roll = unit === 1 ? part : Math.max(0, (part - (1 - 1 / unit)) * unit);
    c.save(); c.beginPath(); c.rect(x + i * w + 0.6, y, w - 1.2, h); c.clip();
    c.fillStyle = '#1a1918'; c.fillRect(x + i * w, y, w, h);
    c.fillStyle = '#f2ecdf';
    c.fillText(whole % 10, x + (i + 0.5) * w, y + 15.8 - roll * h);
    c.fillText((whole + 1) % 10, x + (i + 0.5) * w, y + 15.8 + h - roll * h);
    c.fillStyle = shades(c.createLinearGradient(0, y, 0, y + h), ['#000e', '#0003', '#0000', '#0000', '#0004', '#000e']); c.fillRect(x + i * w, y, w, h);
    c.restore();
  });
}

// show(seconds, progress, level, lit): the reels are placed by the time on the tape, so winding back turns them back.
// width: how wide to draw it in pixels, when it isn't on the page. ready: settled once its pictures are here.
export function machine(finish = 'cream', width = 0) {
  const el = document.createElement('canvas');
  el.className = 'reels';
  el.setAttribute('aria-hidden', 'true');
  let needle = 0, last = 0, parts = null, waiting = null;
  el.show = (seconds, progress, level = 0, lit = false) => {
    waiting = [seconds, progress, level, lit];
    if (!parts || !width && !el.clientWidth) return;
    const scale = width ? width / W : el.clientWidth / W * Math.min(3, devicePixelRatio || 1), c = el.getContext('2d');
    if (el.width !== Math.round(W * scale)) { el.width = Math.round(W * scale); el.height = Math.round(H * scale); }
    // A real needle is heavy: it takes about a third of a second to arrive.
    const now = performance.now(), gap = Math.min(100, now - last); last = now;
    needle += (across(20 * Math.log10(Math.max(1e-5, level)) + 14) - needle) * (1 - Math.exp(-gap / 90));
    c.setTransform(1, 0, 0, 1, 0, 0); c.imageSmoothingQuality = 'high'; c.drawImage(parts.face, 0, 0, el.width, el.height); c.setTransform(scale, 0, 0, scale, 0, 0);
    const p = Math.min(1, Math.max(0, progress)), size = amount => Math.sqrt(22 ** 2 + amount * (55 ** 2 - 22 ** 2)), packs = [size(1 - p), size(p)];
    // Tape runs from one reel, past the posts and heads, to the other.
    const [l, r] = REELS, tape = down => { c.beginPath(); c.moveTo(l.x - packs[0] * 0.3, l.y + packs[0] * 0.954 + down); c.lineTo(122.5, 148.4 + down); c.lineTo(127, 149.6 + down); c.lineTo(233, 149.6 + down); c.lineTo(237.5, 148.4 + down); c.lineTo(r.x + packs[1] * 0.3, r.y + packs[1] * 0.954 + down); c.stroke(); };
    c.lineJoin = 'round';
    for (const [ink, thick, down] of [['#0003', 2, 2.4], ['#24110a', 1.5, 0], ['#8a583a', 0.4, -0.4]]) { c.strokeStyle = ink; c.lineWidth = thick; tape(down); }
    c.save(); c.beginPath(); for (const x of [126, 234]) { c.moveTo(x + 7.6, 143); c.arc(x, 143, 7.6, 0, TAU); } c.rect(140, 120, 80, 36); c.clip(); piece(c, parts.face, 110, 118, 140, 40); c.restore();
    // A fuller reel turns more slowly, as on the real thing.
    REELS.forEach((reel, i) => drawReel(c, reel, packs[i], -seconds * 90 / packs[i] % TAU, parts));
    drawNeedle(c, needle, lit);
    drawCounter(c, seconds);
  };
  // True while the needle is still falling, so it can be let down gently.
  el.settling = () => needle > 0.01;
  el.ready = partsOf(FINISHES[finish] ? finish : 'cream').then(found => { parts = found; if (waiting) el.show(...waiting); }, console.error);
  return el;
}

// A sound wave as its real outline, with a lighter heart and a soft glow behind it. peaks fill wide pixels from x, and middle is the line it grows from.
// inks: [colour, from, to] stretches of it in pixels, for parts of the song marked in other colours.
export function wave(c, peaks, { x = 0, wide, middle, tall, ink, inks = [], top = Math.max(0.05, ...peaks) }) {
  if (!peaks.length || !(wide > 0)) return;
  const trace = size => { const path = new Path2D(), at = i => x + (i + 0.5) / peaks.length * wide, high = i => Math.max(0.5, (peaks[i] / top) ** 0.75 * tall / 2 * size); path.moveTo(x, middle - high(0)); for (let i = 0; i < peaks.length; i++) path.lineTo(at(i), middle - high(i)); path.lineTo(x + wide, middle - high(peaks.length - 1)); path.lineTo(x + wide, middle + high(peaks.length - 1)); for (let i = peaks.length - 1; i >= 0; i--) path.lineTo(at(i), middle + high(i)); path.lineTo(x, middle + high(0)); path.closePath(); return path; };
  const whole = trace(1), heart = trace(0.5), fill = colour => { c.fillStyle = colour; c.save(); c.globalAlpha *= 0.06; c.strokeStyle = colour; c.lineJoin = 'round'; for (const thick of [9, 6, 3.5, 1.5]) { c.lineWidth = thick; c.stroke(whole); } c.restore(); c.fill(whole); c.fillStyle = '#ffffff5c'; c.fill(heart); };
  fill(ink);
  for (const [colour, from, to] of inks) { c.save(); c.beginPath(); c.rect(from, middle - tall, to - from, tall * 2); c.clip(); fill(colour); c.restore(); }
}

// Little pictures for sharing: a record, a lyric sheet, or the sheet with the record sliding out from behind it.
const RECORD = `<g><circle r="17" fill="#1d1917" stroke="#000" stroke-width=".6"/><g fill="none" stroke="#fff" stroke-opacity=".17" stroke-width=".7"><circle r="14.6"/><circle r="12.4"/><circle r="10.2"/></g>
  <path d="M0 0L-7-15.4A17 17 0 0 1 1.5-16.9zM0 0L7 15.4A17 17 0 0 1-1.5 16.9z" fill="#fff" fill-opacity=".2"/><circle r="6.8" fill="#d3541b"/><circle r="6.8" fill="none" stroke="#f6d9a8" stroke-width=".8"/><circle r="1.5" fill="#f7ecd2"/></g>`;
const PAPER = `<g><path d="M-12-17H7l6 6V17H-12z" fill="#fffaf0" stroke="#7a5c39" stroke-width="1" stroke-linejoin="round"/><path d="M7-17v6h6z" fill="#e3d2ac" stroke="#7a5c39" stroke-width="1" stroke-linejoin="round"/>
  <g stroke-width="1.7" stroke-linecap="round"><path d="M-8-9.5h3M0-9.5h2.5M-8 1h3M2 1h3" stroke="#c4501a"/><path d="M-8-5.5H7M-8 5H8M-8 10H3" stroke="#5b4a38"/></g></g>`;
export function shareArt(kind) {
  const el = document.createElement('span');
  el.className = 'art'; el.setAttribute('aria-hidden', 'true');
  const inside = { record: `<g transform="translate(22 20)">${RECORD}</g>`, paper: `<g transform="translate(22 20)">${PAPER}</g>` }[kind]
    || `<g transform="translate(35 20)">${RECORD}</g><g transform="translate(16 20.5) rotate(-6)">${PAPER}</g>`;
  el.innerHTML = `<svg viewBox="0 0 ${kind ? 44 : 54} 41">${inside}</svg>`;
  return el;
}
