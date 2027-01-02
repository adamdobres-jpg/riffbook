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

// A wooden metronome, its pendulum pivoting near the foot with a brass weight part of the way up.
export function metronomeArt() {
  const el = document.createElement('span'), id = 'm' + Math.random().toString(36).slice(2);
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 48 48"><defs>
    <linearGradient id="${id}w"><stop offset="0" stop-color="#5a2b12"/><stop offset=".3" stop-color="#a8622f"/><stop offset=".65" stop-color="#8a4a22"/><stop offset="1" stop-color="#4a210d"/></linearGradient>
    <linearGradient id="${id}b"><stop offset="0" stop-color="#8a5f0c"/><stop offset=".4" stop-color="#ffe9a3"/><stop offset="1" stop-color="#b07d18"/></linearGradient></defs>
    <path d="M18.5 3.5h11L39 42H9z" fill="url(#${id}w)" stroke="#2c1206" stroke-linejoin="round"/>
    <path d="M20.6 7h6.8l5.8 24H14.8z" fill="#f3e6c4" stroke="#2c1206" stroke-width=".7"/>
    <g stroke="#7a5c39" stroke-width=".8"><path d="M22 11h4M21.4 15h5.2M20.8 19h6.4M20.2 23h7.6M19.6 27h8.8"/></g>
    <g class="pendulum"><path d="M24 34V5" stroke="#3b3f41" stroke-width="1.5" stroke-linecap="round"/><path d="M20.4 13h7.2l-1.2 6h-4.8z" fill="url(#${id}b)" stroke="#5c3f08" stroke-width=".7" stroke-linejoin="round"/></g>
    <path d="M13.9 31h20.2l2.4 10H11.5z" fill="url(#${id}w)" stroke="#2c1206" stroke-width=".5"/><circle cx="24" cy="36" r="2.3" fill="url(#${id}b)" stroke="#5c3f08" stroke-width=".6"/>
    <path d="M7 41.5h34v4H7z" fill="url(#${id}w)" stroke="#2c1206" stroke-linejoin="round"/></svg>`;
  return el;
}

// A snare drum and its sticks.
export function drumArt() {
  const el = document.createElement('span'), id = 'd' + Math.random().toString(36).slice(2);
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 48 48"><defs>
    <linearGradient id="${id}r"><stop offset="0" stop-color="#7c1712"/><stop offset=".3" stop-color="#d8402f"/><stop offset=".7" stop-color="#b3261e"/><stop offset="1" stop-color="#64110d"/></linearGradient>
    <linearGradient id="${id}c"><stop offset="0" stop-color="#7d8486"/><stop offset=".35" stop-color="#fff"/><stop offset="1" stop-color="#8b9294"/></linearGradient></defs>
    <path d="M6 23v15c0 4.2 8 7.5 18 7.5S42 42.200 42 38V23z" fill="url(#${id}r)" stroke="#2c0906"/>
    <path d="M6 36v3c0 4.200 8 7.500 18 7.500S42 43.200 42 39v-3c0 4.200-8 7.500-18 7.500S6 40.200 6 36z" fill="url(#${id}c)" stroke="#3b3f41" stroke-width=".6"/>
    <path d="M12.500 29.500v10M24 31.500v11M35.500 29.500v10" stroke="#e9eced" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="24" cy="23" rx="18.500" ry="7.500" fill="url(#${id}c)" stroke="#3b3f41" stroke-width=".8"/><ellipse cx="24" cy="22.500" rx="15.800" ry="5.800" fill="#f6efdf" stroke="#b9ab8c" stroke-width=".6"/>
    <g class="stick left"><path d="M4 5l17 16" stroke="#5c3a10" stroke-width="4" stroke-linecap="round"/><path d="M4 5l17 16" stroke="#e8b765" stroke-width="2.600" stroke-linecap="round"/></g>
    <g class="stick right"><path d="M44 5L27 21" stroke="#5c3a10" stroke-width="4" stroke-linecap="round"/><path d="M44 5L27 21" stroke="#e8b765" stroke-width="2.600" stroke-linecap="round"/></g></svg>`;
  return el;
}

// The mark of a favourite: a gold record.
export const goldRecord = () => draw('svg', { viewBox: '0 0 24 24', class: 'gold', 'aria-hidden': 'true' },
  draw('circle', { cx: 12, cy: 12, r: 11, fill: '#e3ac2b', stroke: '#8a5f0c', 'stroke-width': 1 }),
  draw('path', { d: 'M12 12L5.5 3.6A10.6 10.6 0 0 1 10 1.6zM12 12l6.5 8.4a10.6 10.6 0 0 1-4.5 2z', fill: '#fff0b0' }),
  ...[8.6, 6.4].map(r => draw('circle', { cx: 12, cy: 12, r, fill: 'none', stroke: '#94680f', 'stroke-width': .8 })),
  draw('circle', { cx: 12, cy: 12, r: 4, fill: '#b3261e' }), draw('circle', { cx: 12, cy: 12, r: 1.1, fill: '#fff6dc' }));

// ---- The machine's face ----

export const FINISHES = {
  cream: { label: 'Cream, 1960s', face: ['#f4ead2', '#e4d6b6', '#cbbb96'], grain: '#7a5c2a', ink: '#5a4527', head: ['#efe7d2', '#b9ab8a'], hub: '#b3261e' },
  black: { label: 'Studio black', face: ['#3a3c3e', '#26282a', '#151617'], grain: '#ffffff', ink: '#c9c3b4', head: ['#55595b', '#1e2021'], hub: '#1d1f20' },
  silver: { label: 'Brushed silver, 1970s', face: ['#e9ebea', '#c3c7c8', '#989d9f'], grain: '#20282a', ink: '#33393b', head: ['#f4f5f5', '#8b9193'], hub: '#23282a' },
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
function drawFace(c, f) {
  plate(c, f, W, H);
  // Wells the reels sit in.
  for (const { x, y } of REELS) {
    c.fillStyle = shades(c.createRadialGradient(x, y + 3, R - 4, x, y + 5, R + 9), ['#000a', '#0004', '#0000']);
    c.beginPath(); c.arc(x, y + 4, R + 9, 0, TAU); c.fill();
  }
  // The meter's bezel.
  const { x, y, w, h } = METER;
  c.shadowColor = '#000a'; c.shadowBlur = 5; c.shadowOffsetY = 2;
  c.fillStyle = shades(c.createLinearGradient(0, y - 4, 0, y + h + 4), ['#4b4e4f', '#0d0e0e', '#2c2e2f']);
  rounded(c, x - 4, y - 4, w + 8, h + 8, 6); c.fill();
  c.shadowColor = 'transparent'; c.shadowBlur = c.shadowOffsetY = 0;
}
function drawHeads(c, f) {
  for (const x of [128, 232]) {
    c.fillStyle = shades(c.createLinearGradient(x - 5, 0, x + 5, 0), ['#6b6f70', '#ffffff', '#8b9091', '#4b4f50']);
    c.beginPath(); c.arc(x, 145, 5.5, 0, TAU); c.fill(); c.strokeStyle = '#0008'; c.lineWidth = 0.6; c.stroke();
  }
  c.shadowColor = '#0009'; c.shadowBlur = 5; c.shadowOffsetY = 2;
  c.fillStyle = shades(c.createLinearGradient(0, 122, 0, 156), [f.head[0], f.head[1]]);
  rounded(c, 144, 122, 72, 32, 5); c.fill();
  c.shadowColor = 'transparent'; c.shadowBlur = c.shadowOffsetY = 0;
  c.strokeStyle = '#fff6'; c.lineWidth = 0.8; rounded(c, 145, 123, 70, 30, 4); c.stroke();
  c.fillStyle = f.ink; c.font = '700 7.5px Jost, Futura, sans-serif'; c.textAlign = 'center';
  c.fillText('H I · F I', 180, 141);
}
function drawReel(c, { x, y }, pack, angle, f) {
  // Wound tape, dark and faintly ridged, with a still highlight across it.
  c.fillStyle = '#1b0f0a'; c.beginPath(); c.arc(x, y, pack, 0, TAU); c.fill();
  c.fillStyle = sheen(c, x, y, ['#8a5a3a00', '#a8765288', '#5a341f22', '#1b0f0a00', '#8a5a3a77', '#5a341f11', '#8a5a3a00']);
  c.beginPath(); c.arc(x, y, pack, 0, TAU); c.fill();
  c.strokeStyle = '#0005'; c.lineWidth = 0.4;
  for (let r = 24; r < pack; r += 2.6) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); }
  // The metal flange, with three windows through it. The windows turn and the light stays put.
  c.beginPath(); c.arc(x, y, R, 0, TAU);
  for (let i = 0; i < 3; i++) {
    const mid = angle + i * TAU / 3, outer = 0.74, inner = 0.5, a = 52, b = 25;
    c.moveTo(x + Math.cos(mid - outer) * a, y + Math.sin(mid - outer) * a);
    c.arc(x, y, a, mid - outer, mid + outer);
    c.quadraticCurveTo(x + Math.cos(mid + outer) * b * 1.35, y + Math.sin(mid + outer) * b * 1.35, x + Math.cos(mid + inner) * b, y + Math.sin(mid + inner) * b);
    c.arc(x, y, b, mid + inner, mid - inner, true);
    c.quadraticCurveTo(x + Math.cos(mid - outer) * b * 1.35, y + Math.sin(mid - outer) * b * 1.35, x + Math.cos(mid - outer) * a, y + Math.sin(mid - outer) * a);
  }
  c.fillStyle = sheen(c, x, y, ['#f7f8f8', '#a4a9ab', '#dfe2e3', '#868c8e', '#f2f4f4', '#9a9fa1', '#e9ebec', '#7d8385', '#f7f8f8']);
  c.fill('evenodd');
  c.strokeStyle = '#0007'; c.lineWidth = 0.7; c.stroke();
  c.strokeStyle = '#fffc'; c.lineWidth = 0.9; c.beginPath(); c.arc(x, y, R - 1, 0, TAU); c.stroke();
  c.strokeStyle = '#0003'; c.lineWidth = 0.5; c.beginPath(); c.arc(x, y, R - 3.5, 0, TAU); c.stroke();
  // Hub and spindle.
  c.fillStyle = shades(c.createRadialGradient(x - 5, y - 6, 1, x, y, 18), ['#ffffff', '#c7cbcc', '#767c7e']);
  c.beginPath(); c.arc(x, y, 17, 0, TAU); c.fill(); c.strokeStyle = '#0006'; c.lineWidth = 0.6; c.stroke();
  c.fillStyle = f.hub; c.beginPath(); c.arc(x, y, 11, 0, TAU); c.fill();
  c.save(); c.translate(x, y); c.rotate(angle); c.fillStyle = '#e9ebec';
  for (let i = 0; i < 3; i++) { c.rotate(TAU / 3); rounded(c, -1.5, -10.4, 3, 6, 1.2); c.fill(); }
  c.restore();
  c.fillStyle = shades(c.createRadialGradient(x - 1.5, y - 1.5, 0.3, x, y, 4.5), ['#fff', '#9da2a4', '#4e5354']);
  c.beginPath(); c.arc(x, y, 4, 0, TAU); c.fill();
}
// Where each mark sits on the arc: the printed level and how far across the needle goes.
const across = vu => Math.min(1.04, 10 ** (vu / 20) * 0.708);
function drawMeter(c, needle, lit) {
  const { x, y, w, h } = METER, cx = x + w / 2, cy = y + h + 14, r = 54, at = p => -Math.PI / 2 + (p - 0.5) * 1.34;
  c.save(); rounded(c, x, y, w, h, 3); c.clip();
  c.fillStyle = shades(c.createRadialGradient(cx, y + h + 6, 4, cx, y + h * 0.6, w * 0.72), lit ? ['#fff3c9', '#fbdf98', '#d99f4a'] : ['#d9cda9', '#c3b58d', '#8f8260']);
  c.fillRect(x, y, w, h);
  c.lineWidth = 1; c.strokeStyle = '#2b241a'; c.beginPath(); c.arc(cx, cy, r, at(0), at(0.708)); c.stroke();
  c.lineWidth = 3; c.strokeStyle = '#c2261c'; c.beginPath(); c.arc(cx, cy, r + 1, at(0.708), at(1)); c.stroke();
  c.textAlign = 'center'; c.font = '600 6px Jost, Futura, sans-serif';
  for (const vu of [-20, -10, -7, -5, -3, -1, 0, 3]) {
    const a = at(across(vu)), cos = Math.cos(a), sin = Math.sin(a);
    c.strokeStyle = c.fillStyle = vu > 0 || vu === 0 ? '#b3201a' : '#2b241a'; c.lineWidth = 0.9;
    c.beginPath(); c.moveTo(cx + cos * r, cy + sin * r); c.lineTo(cx + cos * (r + 4), cy + sin * (r + 4)); c.stroke();
    if (vu !== -1 && vu !== -7) c.fillText(Math.abs(vu), cx + cos * (r + 8), cy + sin * (r + 8) + 2);
  }
  c.fillStyle = '#2b241a'; c.font = '700 11px Georgia, serif'; c.fillText('VU', cx, y + h - 15);
  const a = at(needle);
  c.strokeStyle = '#0003'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(cx + 2, cy + 2); c.lineTo(cx + 2 + Math.cos(a) * (r + 3), cy + 2 + Math.sin(a) * (r + 3)); c.stroke();
  c.strokeStyle = '#15110c'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4)); c.stroke();
  // Glass.
  c.fillStyle = shades(c.createLinearGradient(x, y, x + w * 0.55, y + h), ['#fff7', '#fff1', '#fff0']);
  c.beginPath(); c.moveTo(x, y); c.lineTo(x + w * 0.62, y); c.lineTo(x + w * 0.24, y + h); c.lineTo(x, y + h); c.fill();
  c.strokeStyle = '#0006'; c.lineWidth = 2; c.strokeRect(x, y, w, h);
  c.restore();
}
function drawCounter(c, seconds) {
  const x = 154, y = 88, w = 13, h = 19, tenths = Math.max(0, seconds);
  c.fillStyle = '#0c0d0d'; rounded(c, x - 3, y - 3, w * 4 + 6, h + 6, 3); c.fill();
  c.font = '600 14px ui-monospace, Menlo, monospace'; c.textAlign = 'center';
  // Each drum starts to turn just before the one to its right comes round to nought.
  [1000, 100, 10, 1].forEach((unit, i) => {
    const value = tenths / unit, whole = Math.floor(value), part = value - whole, roll = unit === 1 ? part : Math.max(0, (part - (1 - 1 / unit)) * unit);
    c.save(); c.beginPath(); c.rect(x + i * w + 0.5, y, w - 1, h); c.clip();
    c.fillStyle = '#1b1c1c'; c.fillRect(x + i * w, y, w, h);
    c.fillStyle = '#f4efe2';
    c.fillText(whole % 10, x + (i + 0.5) * w, y + 14.5 - roll * h);
    c.fillText((whole + 1) % 10, x + (i + 0.5) * w, y + 14.5 + h - roll * h);
    c.fillStyle = shades(c.createLinearGradient(0, y, 0, y + h), ['#000c', '#0000', '#0000', '#000c']); c.fillRect(x + i * w, y, w, h);
    c.restore();
  });
}

// show(seconds, progress, level, lit): the reels are placed by the time on the tape, so winding back turns them back.
// width: how wide to draw it in pixels, when it isn't on the page.
export function machine(finish = 'cream', width = 0) {
  const el = document.createElement('canvas'), still = document.createElement('canvas'), f = FINISHES[finish] || FINISHES.cream;
  el.className = 'reels';
  el.setAttribute('aria-hidden', 'true');
  let needle = 0, last = 0;
  el.show = (seconds, progress, level = 0, lit = false) => {
    if (!width && !el.clientWidth) return;
    const scale = width ? width / W : el.clientWidth / W * Math.min(3, devicePixelRatio || 1), c = el.getContext('2d');
    if (el.width !== Math.round(W * scale)) {
      for (const canvas of [el, still]) { canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale); }
      const s = still.getContext('2d'); s.scale(scale, scale); drawFace(s, f);
    }
    // A real needle is heavy: it takes about a third of a second to arrive.
    const now = performance.now(), gap = Math.min(100, now - last); last = now;
    needle += (across(20 * Math.log10(Math.max(1e-5, level)) + 14) - needle) * (1 - Math.exp(-gap / 90));
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(still, 0, 0); c.setTransform(scale, 0, 0, scale, 0, 0);
    const p = Math.min(1, Math.max(0, progress)), size = amount => Math.sqrt(22 ** 2 + amount * (55 ** 2 - 22 ** 2)), packs = [size(1 - p), size(p)];
    // Tape runs from one reel, past the posts and heads, to the other.
    const [l, r] = REELS;
    c.strokeStyle = '#4a2b1b'; c.lineWidth = 2.2; c.beginPath();
    c.moveTo(l.x - packs[0] * 0.3, l.y + packs[0] * 0.954); c.lineTo(128, 150.5); c.lineTo(232, 150.5); c.lineTo(r.x + packs[1] * 0.3, r.y + packs[1] * 0.954); c.stroke();
    // A fuller reel turns more slowly, as on the real thing.
    REELS.forEach((reel, i) => drawReel(c, reel, packs[i], -seconds * 90 / packs[i] % TAU, f));
    drawHeads(c, f);
    drawMeter(c, needle, lit);
    drawCounter(c, seconds);
  };
  // True while the needle is still falling, so it can be let down gently.
  el.settling = () => needle > 0.01;
  return el;
}

// A chrome studio microphone with an ON AIR sign.
export function studioMic(onclick) {
  const el = document.createElement('button'), id = 'g' + Math.random().toString(36).slice(2);
  el.className = 'airmic'; el.type = 'button';
  el.innerHTML = `<svg viewBox="0 0 60 84" aria-hidden="true"><defs>
    <linearGradient id="${id}a"><stop offset="0" stop-color="#6d7375"/><stop offset=".22" stop-color="#fff"/><stop offset=".45" stop-color="#b4babc"/><stop offset=".7" stop-color="#f3f5f5"/><stop offset="1" stop-color="#5b6163"/></linearGradient>
    <linearGradient id="${id}b" x2="0" y2="1"><stop offset="0" stop-color="#3a3e40"/><stop offset="1" stop-color="#111314"/></linearGradient></defs>
    <path d="M28 66h4v8h-4z" fill="url(#${id}a)"/><path d="M14 74h32l4 7H10z" fill="url(#${id}a)" stroke="#0006" stroke-width=".7"/>
    <path d="M9 30v14a21 21 0 0 0 42 0V30" fill="none" stroke="url(#${id}a)" stroke-width="3.4"/>
    <rect x="14" y="3" width="32" height="56" rx="16" fill="url(#${id}a)" stroke="#0007" stroke-width=".8"/>
    <rect class="grille" x="18" y="8" width="24" height="46" rx="12" fill="url(#${id}b)"/>
    ${[20, 24.4, 28.8, 33.2, 37.6].map(x => `<rect x="${x}" y="8" width="2" height="46" fill="url(#${id}a)"/>`).join('')}
    <rect x="12" y="28" width="36" height="7" rx="2" fill="url(#${id}a)" stroke="#0007" stroke-width=".6"/></svg>`;
  const sign = document.createElement('span'), label = document.createElement('span');
  sign.className = 'sign'; sign.textContent = 'ON AIR'; sign.setAttribute('aria-hidden', 'true');
  label.className = 'label';
  const words = document.createElement('span');
  words.className = 'words'; words.append(sign, label);
  el.append(words);
  el.addEventListener('click', onclick);
  el.set = on => { el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); label.textContent = on ? 'Listening. Tap to stop' : 'Sing your lyrics'; };
  el.set(false);
  return el;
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
