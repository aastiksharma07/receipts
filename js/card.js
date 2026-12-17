// Draws a shareable image of the report. Always light theme, like a paper receipt.

const C = { bg: '#f5f6f8', surface: '#ffffff', ink: '#14171c', muted: '#5d6676', line: '#e1e4ea', accent: '#7c3aed', tint: '#f3eefe' };
const PEOPLE = ['#7c3aed', '#ea580c', '#db2777', '#0891b2', '#16a34a', '#ca8a04'];
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif";

export async function drawCard(s, { name = x => x, effort, range }) {
  const W = 1080, H = 1350, P = 72;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const font = (w, px) => (g.font = `${w} ${px}px ${FONT}`);
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);

  // Header
  g.fillStyle = C.accent; rr(P, P, 56, 56, 14); g.fill();
  g.fillStyle = '#fff'; rr(P + 16, P + 12, 24, 30, 4); g.fill();
  PEOPLE.slice(0, 3).forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(P + 22 + i * 6, P + 22, 2.4, 0, 7); g.fill(); });
  g.fillStyle = C.ink; font(600, 34); g.textBaseline = 'middle'; g.fillText('Receipts', P + 76, P + 29);
  g.fillStyle = C.muted; font(400, 28); g.textAlign = 'right'; g.fillText(range, W - P, P + 29); g.textAlign = 'left';

  // Lede
  g.textBaseline = 'alphabetic';
  g.fillStyle = C.ink; font(600, 64);
  let y = wrap(g, s.ledeNamed, P, P + 170, W - 2 * P, 78);

  // Effort split
  if (effort) {
    const [a, b] = s.people;
    y += 40;
    g.fillStyle = C.surface; rr(P, y, W - 2 * P, 176, 28); g.fill(); g.strokeStyle = C.line; g.lineWidth = 2; g.stroke();
    font(400, 30); g.fillStyle = C.muted; g.fillText('Effort split', P + 32, y + 56);
    font(700, 34);
    const left = `${name(a.name)} ${effort[0]}%`, right = `${effort[1]}% ${name(b.name)}`;
    g.fillStyle = PEOPLE[0]; g.fillText(trim(g, left, 420), P + 32, y + 108);
    g.fillStyle = PEOPLE[1]; g.textAlign = 'right'; g.fillText(trim(g, right, 420), W - P - 32, y + 108); g.textAlign = 'left';
    const bw = W - 2 * P - 64;
    g.fillStyle = C.line; rr(P + 32, y + 134, bw, 14, 7); g.fill();
    g.fillStyle = PEOPLE[1]; rr(P + 32, y + 134, bw, 14, 7); g.fill();
    g.fillStyle = PEOPLE[0]; rr(P + 32, y + 134, bw * effort[0] / 100 - 2, 14, 7); g.fill();
    y += 176;
  }

  // Verdicts as a receipt table
  y += 40;
  const rows = s.verdicts.filter(v => v.who && v.id !== 'carry').slice(0, 7);
  const rowH = 80, tableH = rows.length * rowH + 96;
  g.fillStyle = C.surface; rr(P, y, W - 2 * P, tableH, 28); g.fill(); g.strokeStyle = C.line; g.stroke();
  let ry = y;
  for (const v of rows) {
    font(400, 32); g.fillStyle = C.muted; g.fillText(v.title, P + 32, ry + 51);
    const rank = s.people.findIndex(p => p.name === v.who);
    font(600, 32); g.fillStyle = PEOPLE[rank] || C.ink; g.textAlign = 'right';
    g.fillText(trim(g, name(v.who), 380), W - P - 32, ry + 51); g.textAlign = 'left';
    ry += rowH;
    g.fillStyle = C.line; g.fillRect(P, ry, W - 2 * P, 2);
  }
  // Total row, the only tinted thing
  g.save(); rr(P + 1, ry + 1, W - 2 * P - 2, 94, [0, 0, 27, 27]); g.clip();
  g.fillStyle = C.tint; g.fillRect(P, ry, W - 2 * P, 96); g.restore();
  font(700, 36); g.fillStyle = C.ink; g.fillText('Total messages', P + 32, ry + 60);
  g.textAlign = 'right'; g.fillText(s.total.toLocaleString('en-IN'), W - P - 32, ry + 60); g.textAlign = 'left';

  // Footer
  font(400, 26); g.fillStyle = C.muted;
  g.fillText('Read on-device. Nothing was uploaded.', P, H - P - 36);
  g.fillText('github.com/aastiksharma07/receipts', P, H - P);

  return new Promise(res => cv.toBlob(res, 'image/png'));
}

function wrap(g, text, x, y, max, lh) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > max && line) { g.fillText(line, x, y); line = w; y += lh; } else line = t;
  }
  g.fillText(line, x, y);
  return y;
}
function trim(g, t, max) {
  if (g.measureText(t).width <= max) return t;
  while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
