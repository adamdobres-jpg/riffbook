// The tape machine: two reels and a row of keys.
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
  el.press = down => el.classList.toggle('down', down);
  el.rename = text => { name.textContent = text; };
  return el;
}

function reel(x) {
  const hole = angle => draw('path', { d: 'M-7 -21 L-13 -44 A46 46 0 0 1 13 -44 L7 -21 A22 22 0 0 0 -7 -21z', transform: `rotate(${angle})`, class: 'hole' });
  const pack = draw('circle', { r: 50, class: 'tape' });
  const spinning = draw('g', {}, draw('circle', { r: 58, class: 'flange' }), hole(0), hole(120), hole(240),
    draw('circle', { r: 17, class: 'hub' }), ...[0, 120, 240].map(a => draw('rect', { x: -2, y: -15, width: 4, height: 8, class: 'slot', transform: `rotate(${a})` })), draw('circle', { r: 4, class: 'slot' }));
  return { el: draw('g', { transform: `translate(${x} 64)` }, draw('circle', { r: 59, class: 'shade', cy: 2 }), pack, spinning), pack, spinning };
}

// show(seconds, progress): the reels are placed by the time on the tape, so winding back turns them back.
export function reels() {
  const left = reel(66), right = reel(254);
  const threads = [draw('path', { class: 'thread' }), draw('path', { class: 'thread' })];
  const el = draw('svg', { viewBox: '0 0 320 150', class: 'reels', 'aria-hidden': 'true' }, ...threads, left.el, right.el,
    draw('rect', { x: 134, y: 122, width: 52, height: 24, rx: 4, class: 'head' }), draw('circle', { cx: 122, cy: 138, r: 5, class: 'post' }), draw('circle', { cx: 198, cy: 138, r: 5, class: 'post' }));
  el.show = (seconds, progress) => {
    const p = Math.min(1, Math.max(0, progress)), size = amount => Math.sqrt(20 ** 2 + amount * (54 ** 2 - 20 ** 2));
    const a = size(1 - p), b = size(p);
    left.pack.setAttribute('r', a);
    right.pack.setAttribute('r', b);
    // A fuller reel turns more slowly, as on the real thing.
    left.spinning.setAttribute('transform', `rotate(${-seconds * 5200 / a % 360})`);
    right.spinning.setAttribute('transform', `rotate(${-seconds * 5200 / b % 360})`);
    threads[0].setAttribute('d', `M${66 - a * 0.5} ${64 + a * 0.866} L122 143 L160 143`);
    threads[1].setAttribute('d', `M${254 + b * 0.5} ${64 + b * 0.866} L198 143 L160 143`);
  };
  el.show(0, 0);
  return el;
}
