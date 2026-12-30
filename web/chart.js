// Lays a song out as a chord chart and turns it into a PDF. The pages are drawn as pictures, so any
// language and every accent comes out as it looks on screen.
import { keyName, parseLyrics } from './music.js';

const SCALE = 2.6, MARGIN = 54, INK = '#2b2118', SOFT = '#6d5c48', ACCENT = '#a33f0c';
const BODY = '15px ui-serif, "New York", Georgia, serif', CHORD = '700 12.5px Jost, Futura, sans-serif';

export const facts = song => [song.key && `Key of ${keyName(song.key)}`, song.bpm && `${song.bpm} BPM`, song.capo && `Capo ${song.capo}`].filter(Boolean).join('   ·   ');

function draw(song, { chords, size: [W, H] }) {
  const pages = [];
  let c, y;
  const bottom = H - MARGIN;
  function page() {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * SCALE); canvas.height = Math.round(H * SCALE);
    c = canvas.getContext('2d'); c.scale(SCALE, SCALE);
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    pages.push(canvas);
    y = MARGIN;
  }
  const room = height => { if (y + height > bottom) page(); };
  // Splits text into lines no wider than the page.
  const wrap = (text, width) => text.split(/\s+/).reduce((lines, word) => { const long = `${lines.at(-1)} ${word}`.trim(); if (lines.at(-1) && c.measureText(long).width > width) lines.push(word); else lines[lines.length - 1] = long; return lines; }, ['']);
  page();
  c.fillStyle = INK; c.font = '700 27px ui-serif, "New York", Georgia, serif';
  for (const line of wrap(song.title, W - MARGIN * 2)) { y += 24; c.fillText(line, MARGIN, y); y += 8; }
  if (facts(song)) { y += 10; c.fillStyle = SOFT; c.font = '500 12.5px Jost, Futura, sans-serif'; c.fillText(facts(song), MARGIN, y); }
  y += 14; c.fillStyle = ACCENT; c.fillRect(MARGIN, y, W - MARGIN * 2, 1.6); y += 14;

  for (const line of parseLyrics(song.lyrics)) {
    if (line.blank) { y += 11; continue; }
    if (line.heading) {
      room(70);
      y += 22; c.fillStyle = ACCENT; c.font = '600 12px Jost, Futura, sans-serif'; c.fillText(line.heading.toUpperCase(), MARGIN, y); y += 4;
      continue;
    }
    const hasChords = chords && line.segments.some(s => s.chord);
    if (!chords && !line.segments.some(s => s.text.trim())) continue;
    // Pieces that must stay together: a word, with any chords that fall inside it.
    const words = [];
    let joined = false;
    for (const { chord, text } of line.segments) {
      const parts = text.match(/\S*\s*/g).filter(Boolean);
      (parts.length ? parts : [' ']).forEach((part, i) => {
        const name = hasChords && i === 0 ? chord : null;
        c.font = BODY; let width = c.measureText(part).width;
        if (name) { c.font = CHORD; width = Math.max(width, c.measureText(name).width + 7); }
        const piece = { chord: name, text: part, width };
        if (joined) words.at(-1).push(piece); else words.push([piece]);
        joined = !/\s$/.test(part);
      });
    }
    const rows = [[]];
    let x = 0;
    for (const word of words) {
      const width = word.reduce((n, p) => n + p.width, 0);
      if (x && x + width > W - MARGIN * 2) { rows.push([]); x = 0; }
      rows.at(-1).push(...word); x += width;
    }
    for (const row of rows) {
      const tall = row.some(p => p.chord);
      room(tall ? 41 : 21);
      y += tall ? 35 : 20;
      let at = MARGIN;
      for (const piece of row) {
        if (piece.chord) { c.fillStyle = ACCENT; c.font = CHORD; c.fillText(piece.chord, at, y - 16); }
        c.fillStyle = INK; c.font = BODY; c.fillText(piece.text, at, y);
        at += piece.width;
      }
      // Chords on their own need no empty line of words beneath them.
      if (tall && !row.some(p => p.text.trim())) y -= 14;
    }
  }
  if (pages.length > 1) pages.forEach((canvas, i) => { const p = canvas.getContext('2d'); p.fillStyle = SOFT; p.font = '500 11px Jost, Futura, sans-serif'; p.textAlign = 'right'; p.fillText(`${i + 1} of ${pages.length}`, W - MARGIN, H - 28); });
  return pages;
}

export function chartPDF(song, { chords = true } = {}) {
  // Letter paper where it is used, A4 everywhere else.
  const size = /-(US|CA|MX|PH)$/.test(navigator.language) ? [612, 792] : [595, 842], pages = draw(song, { chords, size });
  const parts = [], offsets = [], text = new TextEncoder();
  let length = 0;
  const add = data => { const bytes = typeof data === 'string' ? text.encode(data) : data; parts.push(bytes); length += bytes.length; };
  const object = (id, ...body) => { offsets[id] = length; add(`${id} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  // A PDF title in UTF-16, so any language survives.
  const title = 'FEFF' + [...Array(song.title.length)].map((_, i) => song.title.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  add('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  object(3, `<< /Title <${title}> >>`);
  pages.forEach((canvas, i) => {
    const id = 4 + i * 3, jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.9).split(',')[1]), ch => ch.charCodeAt(0)), paint = `q ${size[0]} 0 0 ${size[1]} 0 0 cm /P Do Q`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.join(' ')}] /Contents ${id + 1} 0 R /Resources << /XObject << /P ${id + 2} 0 R >> >> >>`);
    object(id + 1, `<< /Length ${paint.length} >>\nstream\n${paint}\nendstream`);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
    canvas.width = 0;
  });
  const start = length;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

// Plain words for a message. Chords stay in brackets, where they can't slide out of place.
export function chartText(song, { chords = true } = {}) {
  const words = chords ? song.lyrics : parseLyrics(song.lyrics).map(l => l.blank ? '' : l.heading ? `[${l.heading}]` : l.segments.map(s => s.text).join('').trimEnd()).join('\n');
  return [song.title, facts(song), '', words.trim()].filter((l, i) => l || i === 2).join('\n');
}
