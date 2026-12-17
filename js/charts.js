// Small hand-drawn SVG charts. Colours come from CSS classes, never hard-coded.

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = n => n.toLocaleString('en-IN');

// Weekday × hour grid. Week starts on Monday.
export function heatmap(heat) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const cw = 13, ch = 18, gap = 2, left = 30, top = 4;
  const w = left + 24 * (cw + gap), h = top + 7 * (ch + gap) + 18;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Messages by day of week and hour' });
  const max = Math.max(1, ...heat.flat());
  order.forEach((d, row) => {
    const y = top + row * (ch + gap);
    svg.append(el('text', { x: 0, y: y + ch - 5 }, DAYS[d]));
    for (let hr = 0; hr < 24; hr++) {
      const v = heat[d][hr];
      const r = el('rect', {
        x: left + hr * (cw + gap), y, width: cw, height: ch, rx: 3,
        class: v ? 'cell' : 'cell zero', 'fill-opacity': v ? (0.12 + 0.88 * Math.sqrt(v / max)).toFixed(2) : 1,
      });
      r.append(el('title', {}, `${DAYS[d]} ${hr}:00 · ${fmt(v)} messages`));
      svg.append(r);
    }
  });
  for (const hr of [0, 6, 12, 18]) {
    svg.append(el('text', { x: left + hr * (cw + gap), y: h - 2 }, hr === 0 ? '12am' : hr === 12 ? '12pm' : hr < 12 ? hr + 'am' : hr - 12 + 'pm'));
  }
  return svg;
}

// Draws one bar, stacked by person when series is given.
function stack(svg, x, w, baseY, scale, total, parts, rx, tip) {
  if (!parts) {
    const bh = total * scale;
    const r = el('rect', { x, y: baseY - bh, width: w, height: Math.max(total ? 1 : 0, bh), rx, class: 'bar-r' });
    r.append(el('title', {}, tip));
    svg.append(r);
    return;
  }
  let y = baseY;
  const g = el('g');
  parts.forEach(({ v, cls }) => {
    if (!v) return;
    const bh = v * scale;
    y -= bh;
    g.append(el('rect', { x, y, width: w, height: bh, class: 'seg ' + cls }));
  });
  // Round only the top of the stack by clipping the group.
  const id = 'c' + Math.random().toString(36).slice(2, 8);
  const clip = el('clipPath', { id });
  clip.append(el('rect', { x, y: baseY - total * scale, width: w, height: total * scale + rx, rx }));
  svg.append(clip);
  g.setAttribute('clip-path', `url(#${id})`);
  g.append(el('title', {}, tip));
  svg.append(g);
}

// Messages per month. series: [{ cls, values }] to stack by person.
export function monthly(months, series) {
  const w = 360, h = 140, left = 0, bottom = 18, top = 14;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Messages per month' });
  const max = Math.max(1, ...months.map(m => m.n));
  const bw = (w - left) / months.length;
  const pad = Math.min(4, bw * 0.25);
  svg.append(el('line', { x1: 0, x2: w, y1: h - bottom + 0.5, y2: h - bottom + 0.5, class: 'axis' }));
  const peak = months.reduce((a, b) => (b.n > a.n ? b : a));
  months.forEach((m, i) => {
    const scale = (h - bottom - top) / max, bh = m.n * scale;
    const x = left + i * bw + pad / 2;
    const parts = series && series.map(s => ({ v: s.values[i], cls: s.cls }));
    stack(svg, x, Math.max(1, bw - pad), h - bottom, scale, m.n, parts, Math.min(3, (bw - pad) / 2), `${MONTHS[m.m]} ${m.y} · ${fmt(m.n)} messages`);
    if (m === peak) svg.append(el('text', { x: x + (bw - pad) / 2, y: h - bottom - bh - 4, 'text-anchor': 'middle' }, fmt(m.n)));
  });
  // Label the first month, last month and each January in between.
  const every = Math.ceil(months.length / 6);
  months.forEach((m, i) => {
    if (i % every && i !== months.length - 1) return;
    if (i !== 0 && i !== months.length - 1 && (months.length - 1 - i) < every * 0.8) return;
    const anchor = i === 0 ? 'start' : i === months.length - 1 ? 'end' : 'middle';
    const x = i === 0 ? left : i === months.length - 1 ? w : left + i * bw + bw / 2;
    svg.append(el('text', { x, y: h - 3, 'text-anchor': anchor }, `${MONTHS[m.m]} ${String(m.y).slice(2)}`));
  });
  return svg;
}

// Messages by hour, one row of bars, stacked by person when series is given.
export function hours(hrs, series) {
  const w = 360, h = 80, bottom = 16;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Messages by hour of day' });
  const max = Math.max(1, ...hrs);
  const bw = w / 24;
  hrs.forEach((v, i) => {
    const parts = series && series.map(s => ({ v: s.values[i], cls: s.cls }));
    stack(svg, i * bw + 1, bw - 2, h - bottom, (h - bottom - 4) / max, v, parts, 2, `${i}:00 · ${fmt(v)} messages`);
  });
  svg.append(el('line', { x1: 0, x2: w, y1: h - bottom + 0.5, y2: h - bottom + 0.5, class: 'axis' }));
  [['12am', 0, 'start'], ['6am', 6, 'middle'], ['12pm', 12, 'middle'], ['6pm', 18, 'middle'], ['11pm', 23, 'end']]
    .forEach(([t, i, a]) => svg.append(el('text', { x: a === 'end' ? w : a === 'start' ? 0 : i * bw + bw / 2, y: h - 2, 'text-anchor': a }, t)));
  return svg;
}
