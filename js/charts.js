// Hand-drawn SVG charts. Colours come from CSS classes, never hard-coded.
// Any element with data-tip shows a tooltip on hover or tap (see tooltips() in app.js).

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = n => Math.round(n).toLocaleString('en-IN');
export const hourName = h => (h === 0 ? '12 am' : h === 12 ? '12 pm' : h < 12 ? h + ' am' : h - 12 + ' pm');

// Picks a tidy gridline step so three or four lines just cover v.
function niceStep(v) {
  const raw = Math.max(1, v / 4);
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map(m => m * p).find(m => m >= raw);
}

// Smooth path through points (monotone-ish Catmull-Rom → Bézier, clamped so it never overshoots below 0).
function smooth(pts, floor) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1] || pts[i], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[i + 2] || pts[i + 1];
    const t = 0.18;
    const c1y = Math.min(floor, y1 + (y2 - y0) * t), c2y = Math.min(floor, y2 - (y3 - y1) * t);
    d += ` C${(x1 + (x2 - x0) * t).toFixed(1)},${c1y.toFixed(1)} ${(x2 - (x3 - x1) * t).toFixed(1)},${c2y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}

function label(p, unit) {
  const d = new Date(p.t);
  if (unit === 'month') return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const s = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return unit === 'week' ? `Week of ${s}` : `${s} ${d.getUTCFullYear()}`;
}

/* ---------- Activity over time: the big chart ---------- */
export function activity(series, narrow = false) {
  const { points, unit, names } = series;
  const W = narrow ? 360 : 720, H = narrow ? 210 : 250, L = 32, R = 6, T = 18, B = 24;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'activity', role: 'img', 'aria-label': `Messages per ${unit} over time` });
  const peakN = Math.max(...points.map(p => p.n));
  const step = niceStep(peakN);
  const lines = Math.max(2, Math.ceil(peakN / step));
  const max = step * lines;
  const x = i => L + (points.length === 1 ? (W - L - R) / 2 : (i / (points.length - 1)) * (W - L - R));
  const y = v => T + (1 - v / max) * (H - T - B);
  const base = H - B;

  // Grid and y labels
  for (let g = 0; g <= lines; g++) {
    const v = step * g, gy = y(v);
    svg.append(el('line', { x1: L, x2: W - R, y1: gy, y2: gy, class: g ? 'grid' : 'axis' }));
    if (g) svg.append(el('text', { x: L - 6, y: gy + 4, 'text-anchor': 'end' }, fmt(v)));
  }

  // Stacked: the top person's share as a deeper band, everyone else above it, one line on the total
  const tot = points.map((p, i) => [x(i), y(p.n)]);
  const close = d => `${d} L${x(points.length - 1)},${base} L${x(0)},${base} Z`;
  svg.append(el('path', { d: close(smooth(tot, base)), class: 'area' }));
  if (names.length === 2) {
    const mine = points.map((p, i) => [x(i), y(p.per[0])]);
    svg.append(el('path', { d: close(smooth(mine, base)), class: 'area deep' }));
    svg.append(el('path', { d: smooth(mine, base), class: 'line inner' }));
  }
  svg.append(el('path', { d: smooth(tot, base), class: 'line' }));

  // Peak marker
  const pi = points.reduce((b, p, i) => (p.n > points[b].n ? i : b), 0);
  svg.append(el('circle', { cx: x(pi), cy: y(points[pi].n), r: 4, class: 'peak' }));
  const anchor = x(pi) > W - 90 ? 'end' : x(pi) < L + 60 ? 'start' : 'middle';
  svg.append(el('text', { x: x(pi), y: Math.max(11, y(points[pi].n) - 9), 'text-anchor': anchor, class: 'peak-label' }, `Peak ${fmt(points[pi].n)}`));

  // X labels: about six, evenly spaced
  const every = Math.max(1, Math.ceil(points.length / (narrow ? 4 : 6)));
  points.forEach((p, i) => {
    if (i % every && i !== points.length - 1) return;
    if (i !== points.length - 1 && points.length - 1 - i < every * 0.7) return;
    const d = new Date(p.t);
    const t = unit === 'day' ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
    svg.append(el('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle' }, t));
  });

  // Hover columns: a guide line, dots and a tooltip per point
  const colW = (W - L - R) / Math.max(1, points.length - 1);
  points.forEach((p, i) => {
    const g = el('g', { class: 'col', 'data-tip': [label(p, unit), `${fmt(p.n)} messages`, ...(names.length === 2 ? names.map((nm, k) => `${nm}: ${fmt(p.per[k])}`) : [])].join('\n') });
    if (names.length === 2) g.append(el('circle', { cx: x(i), cy: y(p.per[0]), r: 3, class: 'dot inner' }));
    g.append(el('rect', { x: x(i) - colW / 2, y: T, width: colW, height: base - T, class: 'hit' }));
    g.append(el('line', { x1: x(i), x2: x(i), y1: T, y2: base, class: 'guide' }));
    g.append(el('circle', { cx: x(i), cy: y(p.n), r: 3.5, class: 'dot' }));
    svg.append(g);
  });
  return svg;
}

/* ---------- Weekday × hour heatmap ---------- */
export function heatmap(heat, narrow = false) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const cw = narrow ? 11 : 22, ch = narrow ? 15 : 18, gap = narrow ? 2 : 3, left = 30, top = 2;
  const w = left + 24 * (cw + gap), h = top + 7 * (ch + gap) + 16;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, class: 'heat', role: 'img', 'aria-label': 'Messages by day of week and hour' });
  const max = Math.max(1, ...heat.flat());
  let peak = { v: -1 };
  order.forEach((d, row) => {
    const y = top + row * (ch + gap);
    svg.append(el('text', { x: 0, y: y + ch - 4 }, DAYS[d]));
    for (let hr = 0; hr < 24; hr++) {
      const v = heat[d][hr];
      const x = left + hr * (cw + gap);
      const r = el('rect', {
        x, y, width: cw, height: ch, rx: narrow ? 2.5 : 3.5,
        class: v ? 'cell' : 'cell zero', 'fill-opacity': v ? (0.14 + 0.86 * Math.sqrt(v / max)).toFixed(2) : 1,
        'data-tip': `${DAYS[d]}, ${hourName(hr)}\n${fmt(v)} messages`,
      });
      svg.append(r);
      if (v > peak.v) peak = { v, x, y };
    }
  });
  if (peak.v > 0) svg.append(el('rect', { x: peak.x - 1.5, y: peak.y - 1.5, width: cw + 3, height: ch + 3, rx: 4.5, class: 'ring' }));
  for (const hr of [0, 6, 12, 18]) svg.append(el('text', { x: left + hr * (cw + gap), y: h - 2 }, hourName(hr).replace(' ', '')));
  return svg;
}

/* ---------- 24-hour clock ---------- */
export function clock(hours) {
  const S = 230, c = S / 2, r0 = 54, r1 = 96;
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'clock', role: 'img', 'aria-label': 'Messages by hour of day' });
  const max = Math.max(1, ...hours);
  const peak = hours.indexOf(Math.max(...hours));
  svg.append(el('circle', { cx: c, cy: c, r: r1, class: 'ring-bg' }));
  svg.append(el('circle', { cx: c, cy: c, r: r0, class: 'ring-bg inner' }));
  const arc = (a0, a1, ra, rb) => {
    const p = (a, r) => [c + r * Math.sin(a), c - r * Math.cos(a)];
    const [x0, y0] = p(a0, ra), [x1, y1] = p(a1, ra), [x2, y2] = p(a1, rb), [x3, y3] = p(a0, rb);
    return `M${x0},${y0} A${ra},${ra} 0 0 1 ${x1},${y1} L${x2},${y2} A${rb},${rb} 0 0 0 ${x3},${y3} Z`;
  };
  hours.forEach((v, h) => {
    const a0 = (h / 24) * 2 * Math.PI + 0.05, a1 = ((h + 1) / 24) * 2 * Math.PI - 0.05;
    const rb = r0 + 6 + (r1 - r0 - 6) * (v / max);
    svg.append(el('path', { d: arc(a0, a1, r0 + 3, v ? rb : r0 + 6), class: h === peak ? 'wedge top' : v ? 'wedge' : 'wedge zero', 'data-tip': `${hourName(h)}–${hourName((h + 1) % 24)}\n${fmt(v)} messages` }));
  });
  [['12am', 0], ['6am', 6], ['12pm', 12], ['6pm', 18]].forEach(([t, h]) => {
    const a = (h / 24) * 2 * Math.PI, r = r1 + 12;
    svg.append(el('text', { x: c + r * Math.sin(a), y: c - r * Math.cos(a) + 4, 'text-anchor': 'middle', class: 'tick' }, t));
  });
  svg.append(el('text', { x: c, y: c - 2, 'text-anchor': 'middle', class: 'big' }, hourName(peak)));
  svg.append(el('text', { x: c, y: c + 15, 'text-anchor': 'middle', class: 'small' }, 'busiest hour'));
  return svg;
}

/* ---------- Weekdays ---------- */
export function weekdays(counts) {
  const W = 300, H = 210, B = 22, T = 20;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'week', role: 'img', 'aria-label': 'Messages by day of week' });
  const max = Math.max(1, ...counts);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const bw = W / 7, pad = 10;
  const top = counts.indexOf(Math.max(...counts));
  counts.forEach((v, i) => {
    const bh = (v / max) * (H - B - T);
    const x = i * bw + pad / 2;
    svg.append(el('rect', { x, y: H - B - bh, width: bw - pad, height: Math.max(2, bh), rx: 5, class: i === top ? 'bar top' : 'bar', 'data-tip': `${names[i]}\n${fmt(v)} messages · ${Math.round(v / total * 100)}%` }));
    svg.append(el('text', { x: x + (bw - pad) / 2, y: H - 5, 'text-anchor': 'middle', class: i === top ? 'strong' : '' }, names[i]));
    if (i === top) svg.append(el('text', { x: x + (bw - pad) / 2, y: H - B - bh - 6, 'text-anchor': 'middle', class: 'strong' }, Math.round(v / total * 100) + '%'));
  });
  return svg;
}
