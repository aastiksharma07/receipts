// Draws the shareable image: one flat sheet, light theme, one accent colour.
// Top to bottom: the headline, three numbers, who sends what, six verdicts, and where it came from.

const C = { bg: '#ffffff', ink: '#14171c', muted: '#5d6676', line: '#e1e4ea', accent: '#7c3aed' };
// The accent and lighter mixes of it, as in the app, then greys for anyone past the fourth.
const SHADES = ['#7c3aed', '#bda0f6', '#ddd0fb', '#9aa3b0', '#c9ced6'];
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif";
// The verdicts worth sharing, in order of interest. "Who carries the chat" is already the split bar.
const PICK = ['starts', 'reply', 'last', 'night', 'double', 'essay', 'laugh', 'love', 'calls', 'voice', 'silence', 'streak'];

export async function drawCard(s, { headline, numbers, range }) {
  const W = 1080, H = 1350, P = 80, R = W - P;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const font = (w, px) => (g.font = `${w} ${px}px ${FONT}`);
  const text = (t, x, y, align = 'left') => { g.textAlign = align; g.fillText(t, x, y); g.textAlign = 'left'; };
  const rule = (y, dashed = false) => {
    g.strokeStyle = C.line; g.lineWidth = 2; g.setLineDash(dashed ? [8, 8] : []);
    g.beginPath(); g.moveTo(P, y); g.lineTo(R, y); g.stroke(); g.setLineDash([]);
  };

  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);

  // Header: the chat and its dates
  font(600, 30); g.fillStyle = C.ink; text(trim(g, s.title, 520), P, P + 24);
  font(400, 28); g.fillStyle = C.muted; text(range, R, P + 24, 'right');

  // Headline
  font(700, 66); g.fillStyle = C.ink;
  let y = wrap(g, headline, P, P + 150, R - P, 78);

  // Three numbers
  y += 70; rule(y); y += 26;
  const colW = (R - P) / numbers.length;
  numbers.forEach(([value, label], i) => {
    const x = P + i * colW;
    font(700, 56); g.fillStyle = C.ink; text(value, x, y + 56);
    font(400, 26); g.fillStyle = C.muted; text(label, x, y + 98);
  });
  y += 132; rule(y);

  // Who sends what: one bar, then a key
  y += 56;
  const shown = s.people.slice(0, 4);
  const others = s.people.slice(4).reduce((t, p) => t + p.share, 0);
  const parts = [...shown.map(p => [p.name, p.share]), ...(others > 0.005 ? [['Others', others]] : [])];
  font(400, 26); g.fillStyle = C.muted; text('Who sends what', P, y);
  y += 26;
  let x = P;
  const barW = R - P;
  parts.forEach(([, share], i) => {
    const w = Math.max(4, barW * share);
    g.fillStyle = SHADES[Math.min(i, SHADES.length - 1)];
    g.beginPath(); g.roundRect(x, y, Math.min(w, R - x) - (i < parts.length - 1 ? 4 : 0), 22, 6); g.fill();
    x += w;
  });
  y += 66;
  let kx = P;
  font(500, 28);
  for (const [i, [nm, share]] of parts.entries()) {
    const label = `${trim(g, nm, 260)} ${Math.round(share * 100)}%`;
    const w = g.measureText(label).width + 30;
    if (kx + w > R) break;
    g.fillStyle = SHADES[Math.min(i, SHADES.length - 1)];
    g.beginPath(); g.arc(kx + 8, y - 10, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = C.ink; text(label, kx + 24, y);
    kx += w + 28;
  }

  // Verdicts: the question, then who and how much
  y += 50; rule(y, true);
  const rowH = 80;
  const room = Math.floor((H - P - 110 - y) / rowH); // stop above the footer
  const picks = PICK.map(id => s.verdicts.find(v => v.id === id)).filter(v => v && v.stat).slice(0, Math.min(6, room));
  // Numbers right-aligned in one column, as wide as the widest, so the names line up.
  font(700, 32);
  const statCol = Math.max(130, ...picks.map(v => g.measureText(v.stat).width)) + 36;
  for (const v of picks) {
    const mid = y + rowH / 2 + 11;
    font(700, 32); g.fillStyle = C.ink; text(v.stat, R, mid, 'right');
    font(600, 32); g.fillStyle = C.accent;
    const ans = trim(g, v.answer, 330);
    text(ans, R - statCol, mid, 'right');
    const ansW = g.measureText(ans).width;
    font(400, 30); g.fillStyle = C.muted;
    text(trim(g, v.title, R - statCol - ansW - 40 - P), P, mid);
    y += rowH;
  }
  rule(y, true);

  // Footer
  font(400, 26); g.fillStyle = C.muted;
  text('Worked out on-device with Receipts. Nothing was uploaded.', P, H - P - 40);
  font(600, 26); g.fillStyle = C.ink;
  text('aastikz.me/receipts', P, H - P);

  return new Promise(res => cv.toBlob(res, 'image/png'));
}

function wrap(g, text, x, y, max, lh) {
  let line = '';
  for (const w of text.split(' ')) {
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
