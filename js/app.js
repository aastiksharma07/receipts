import { parseFiles } from './parse.js';
import { analyse, effortSplit, dur } from './stats.js';
import { heatmap, monthly, hours } from './charts.js';
import { makeSample } from './sample.js';
import { drawCard } from './card.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const store = {
  get: (k, d) => { try { return localStorage.getItem('receipts_' + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('receipts_' + k, v); } catch {} },
};
const n = x => Math.round(x).toLocaleString('en-IN');
const fmtDate = t => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

// Build DOM safely: names and messages are untrusted, so text only ever goes in via textContent.
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    if (k === 'class') e.className = props[k];
    else if (k === 'text') e.textContent = props[k];
    else e.setAttribute(k, props[k]);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}

let chat = null;       // parsed chat, memory only
let stats = null;
let opts = { period: store.get('period', 'all'), anon: store.get('anon', '0') === '1' };

/* ---------- Theme ---------- */

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('meta[name="theme-color"]').content = t === 'dark' ? '#0e1013' : '#f5f6f8';
  const btn = $('#themeBtn');
  btn.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  btn.querySelector('use').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon');
}
applyTheme(document.documentElement.dataset.theme);
$('#themeBtn').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  store.set('theme', t);
  applyTheme(t);
});

/* ---------- Routing ---------- */

const TITLES = { help: 'How to export a chat', privacy: 'Privacy' };
function route() {
  let v = location.hash.slice(1) || 'home';
  if (!['home', 'report', 'help', 'privacy'].includes(v)) v = 'home';
  if (v === 'report' && !chat) { history.replaceState('root', '', location.pathname); v = 'home'; }
  document.body.dataset.view = v;
  const title = $('#title [data-brand]');
  title.textContent = v === 'report' ? (opts.anon ? 'Chat report' : chat.title) : TITLES[v] || 'Receipts';
  document.title = v === 'home' ? 'Receipts' : `${title.textContent} · Receipts`;
  if (v !== 'report') togglePanel(false);
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
$('#back').addEventListener('click', () => {
  if (history.state !== 'root') history.back();
  else location.hash = '';
});

/* ---------- Opening files ---------- */

const fileInput = $('#file');
$$('[data-open]').forEach(b => b.addEventListener('click', () => fileInput.click()));
fileInput.addEventListener('change', () => { if (fileInput.files.length) openFiles([...fileInput.files]); fileInput.value = ''; });

$('#sampleBtn').addEventListener('click', () => load(() => parseFiles([{ name: 'WhatsApp Chat with Kabir.txt', text: makeSample() }])));

async function openFiles(list) {
  await load(async () => {
    // Go by the file's bytes, not its name: Android often drops the extension.
    const files = await Promise.all(list.map(async f => {
      const buffer = await f.arrayBuffer();
      const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
      const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;
      return isZip ? { name: f.name, buffer } : { name: f.name, text: new TextDecoder().decode(buffer) };
    }));
    return parseFiles(files);
  });
}

async function load(get) {
  $('#error').hidden = true;
  toast('Reading the chat…');
  try {
    chat = await get();
    if (!chat) throw new Error("That file doesn't look like a chat export we can read.");
    render();
    if (location.hash === '#report') route(); else location.hash = 'report';
    toast(`${n(chat.messages.length)} messages read`);
  } catch (e) {
    console.error(e);
    $('#errorText').textContent = `We couldn't read that file. ${e.message || ''}`.trim();
    $('#error').hidden = false;
    toast('');
    if (location.hash) location.hash = '';
  }
}

// Drag and drop anywhere
let dragDepth = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) openFiles(files);
});

/* ---------- Options panel ---------- */

function togglePanel(open = $('#opts').hidden) {
  $('#opts').hidden = !open;
  $('#optsBtn').setAttribute('aria-expanded', String(open));
}
$('#optsBtn').addEventListener('click', () => togglePanel());

function syncOpts() {
  $$('#period button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.p === opts.period)));
  $('#anon').checked = opts.anon;
}
$('#period').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  opts.period = b.dataset.p; store.set('period', opts.period);
  syncOpts(); render();
});
$('#anon').addEventListener('change', e => {
  opts.anon = e.target.checked; store.set('anon', opts.anon ? '1' : '0');
  render(); route();
});
syncOpts();

/* ---------- The report ---------- */

function viewChat() {
  if (!opts.anon) return chat;
  const counts = new Map();
  for (const m of chat.messages) counts.set(m.a, (counts.get(m.a) || 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1]).map(([a]) => a);
  const label = i => 'Person ' + (i < 26 ? String.fromCharCode(65 + i) : i + 1);
  const map = new Map(ranked.map((a, i) => [a, label(i)]));
  return { ...chat, title: 'Chat report', messages: chat.messages.map(m => ({ ...m, a: map.get(m.a) })) };
}

// Person colour classes: c1…c6 by rank, then grey for everyone else.
const colourOf = new Map();
const cls = name => colourOf.get(name) || 'c0';

function avatar(name, extra = '') {
  const letter = [...(name || '?').replace(/^[^\p{L}\p{N}]+/u, '')][0] || '?';
  return h('span', { class: `avatar ${cls(name)} ${extra}`, 'aria-hidden': 'true' }, h('span', { text: letter }));
}

function block(title, wide, ...kids) {
  return h('section', { class: 'blk' + (wide ? ' wide' : '') }, title && h('h2', { class: 'group-h', text: title }), ...kids);
}

function render() {
  const c = viewChat();
  const last = c.messages[c.messages.length - 1].t;
  const from = opts.period === 'all' ? -Infinity : last - +opts.period * 86400e3;
  stats = analyse(c, { from });
  const root = $('#report');
  root.replaceChildren();
  if (!stats) { root.append(h('p', { class: 'meta', text: 'No messages in this period.' })); return; }
  const s = stats;
  const duo = s.people.length === 2;
  colourOf.clear();
  s.people.slice(0, 6).forEach((p, i) => colourOf.set(p.name, 'c' + (i + 1)));

  /* ---- Summary column ---- */
  const main = h('div', { class: 'rep-main' });

  main.append(
    h('p', { class: 'lede report-lede', text: s.lede }),
    h('p', { class: 'meta', text: `${s.source} · ${fmtDate(s.first)} to ${fmtDate(s.last)} · ${n(s.spanDays)} ${s.spanDays === 1 ? 'day' : 'days'}` }),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', { text: n(s.total) }), h('span', { text: 'Messages' })),
      h('div', { class: 'stat' }, h('b', { text: n(s.activeDays) }), h('span', { text: 'Days talked' })),
      h('div', { class: 'stat hi' }, h('b', { text: s.perDay < 10 ? s.perDay.toFixed(1) : n(s.perDay) }), h('span', { text: 'A day' }))),
  );

  // Who's here: doubles as the colour legend for the charts.
  const shown = s.people.slice(0, 6);
  const rest = s.people.slice(6);
  const share = h('ul', { class: 'people card' },
    shown.map(p => {
      const fill = h('i');
      fill.style.width = (p.share * 100).toFixed(1) + '%';
      return h('li', { class: 'person ' + cls(p.name) }, avatar(p.name),
        h('div', { class: 'who' },
          h('div', { class: 'who-top' }, h('strong', { text: p.name }), h('b', { text: Math.round(p.share * 100) + '%' })),
          h('div', { class: 'track' }, fill),
          h('small', { text: `${n(p.n)} messages · ${n(p.words)} words` })));
    }),
    rest.length > 0 && h('li', { class: 'person c0' }, avatar('+'),
      h('div', { class: 'who' }, h('strong', { text: `${rest.length} more people` }),
        h('small', { text: `${n(rest.reduce((t, p) => t + p.n, 0))} messages between them` }))));
  main.append(block(s.people.length > 2 ? "Who's here" : 'Who sends what', false, share));

  if (duo) {
    const e = effortSplit(s);
    const [a, b] = s.people;
    const bar = h('div', { class: 'split-bar', role: 'img', 'aria-label': `${a.name} ${e[0]}%, ${b.name} ${e[1]}%` }, h('i', { class: 'c1' }), h('i', { class: 'c2' }));
    bar.children[0].style.width = e[0] + '%';
    bar.children[1].style.width = e[1] + '%';
    main.append(block('Effort split', false,
      h('div', { class: 'card split' },
        h('div', { class: 'split-names' },
          h('span', { class: 'c1' }, h('b', { text: e[0] + '%' }), ' ' + a.name),
          h('span', { class: 'c2' }, b.name + ' ', h('b', { text: e[1] + '%' }))),
        bar),
      h('p', { class: 'hint', text: 'A mix of who sends more, who texts first, who replies faster and who writes more.' })));
  }

  main.append(block('The verdicts', false,
    h('div', { class: 'verdicts' }, s.verdicts.map(v => h('div', { class: 'verdict' },
      h('div', {}, h('strong', { text: v.title }), h('p', { text: v.line })))))));

  /* ---- Detail column ---- */
  const side = h('div', { class: 'rep-side' });

  const rows = [
    ...s.people.slice(0, 6).map(p => [`Messages from ${p.name}`, n(p.n), `${Math.round(p.share * 100)}% · ${n(p.words)} words`]),
    rest.length && ['Everyone else', n(rest.reduce((t, p) => t + p.n, 0)), `${rest.length} more people`],
    ['Words', n(s.words)],
    ['Photos, videos and files', n(s.media)],
    ['Links shared', n(s.links)],
    ['Emojis', n(s.emoji)],
    ['Deleted messages', n(s.deleted)],
    ['Conversations', n(s.convs), 'A new one starts after 6 hours of quiet'],
    ['Days you talked', n(s.activeDays), `${Math.round(s.activeDays / s.spanDays * 100)}% of all days`],
    ['Messages a day', s.perDay.toFixed(1)],
    s.busiest && ['Busiest day', n(s.busiest.n), fmtDate(s.busiest.date)],
  ].filter(Boolean);
  side.append(block('The receipt', false,
    h('div', { class: 'card receipt' },
      h('div', { class: 'receipt-h' },
        h('span', {}, h('strong', { text: s.title }), h('small', { text: `${s.people.length} people · ${s.source}` })),
        h('time', { text: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) })),
      h('table', {}, h('tbody', {},
        rows.map(([label, val, sub]) => h('tr', {}, h('th', { scope: 'row' }, label, sub && h('small', { text: sub })), h('td', { text: val }))),
        h('tr', { class: 'total' }, h('th', { scope: 'row', text: 'Total messages' }), h('td', { text: n(s.total) })))))));

  side.append(block(s.people.length > 3 ? 'Everyone' : 'Side by side', s.people.length >= 3, sideBySide(s)));

  // Series for stacked charts: top five people, then everyone else.
  const top5 = s.people.slice(0, 5);
  const others = s.people.slice(5);
  const series = key => [
    ...top5.map(p => ({ cls: cls(p.name), values: p[key] })),
    others.length && { cls: 'c0', values: others.reduce((acc, p) => acc.map((v, i) => v + p[key][i]), new Array(others[0][key].length).fill(0)) },
  ].filter(Boolean);
  const legend = () => h('div', { class: 'legend' },
    top5.map(p => h('span', { class: cls(p.name) }, h('i'), p.name)),
    others.length > 0 && h('span', { class: 'c0' }, h('i'), 'Everyone else'));

  const allHours = new Array(24).fill(0);
  s.people.forEach(p => p.hours.forEach((v, i) => (allHours[i] += v)));
  side.append(block('When you talk', false,
    h('div', { class: 'card chart' }, heatmap(s.heat)),
    h('p', { class: 'hint', text: 'Stronger colour means more messages at that hour.' })));
  side.append(block('By hour', false, h('div', { class: 'card chart' }, hours(allHours, series('hours')), legend())));
  if (s.months.length > 1) {
    side.append(block('Month by month', true, h('div', { class: 'card chart' }, monthly(s.months, series('months')), legend())));
  }

  if (s.topWords.length) {
    side.append(block('Most used words', false,
      h('div', { class: 'chips' }, s.topWords.slice(0, 18).map(([w, c]) => h('span', { class: 'chip' }, w, h('span', { text: n(c) }))))));
  }
  if (s.topEmoji.length) {
    side.append(block('Most used emojis', false,
      h('div', { class: 'chips' }, s.topEmoji.slice(0, 12).map(([e, c]) => h('span', { class: 'chip emo' }, e, h('span', { text: n(c) }))))));
  }
  const sig = s.people.slice(0, 8).filter(p => p.signature.length || p.topEmoji.length);
  if (sig.length) {
    side.append(block('Signature words', true,
      h('ul', { class: 'people card' }, sig.map(p => h('li', { class: 'person' }, avatar(p.name),
        h('div', { class: 'who' },
          h('strong', { text: p.name }),
          h('small', { text: [p.signature.map(([w]) => w).join(', '), p.topEmoji.slice(0, 3).map(([e]) => e).join(' ')].filter(Boolean).join(' · ') || '—' }))))),
      h('p', { class: 'hint', text: 'Words each person uses far more than anyone else.' })));
  }

  const tools = h('div', { class: 'tools' },
    h('button', { class: 'link', type: 'button', 'data-share': '', text: 'Save as image' }),
    h('button', { class: 'link', type: 'button', 'data-open': '', text: 'Open another chat' }),
    h('button', { class: 'link', type: 'button', 'data-opts': '', text: opts.anon ? 'Show names' : 'Hide names' }));
  tools.querySelector('[data-share]').addEventListener('click', share);
  tools.querySelector('[data-open]').addEventListener('click', () => fileInput.click());
  tools.querySelector('[data-opts]').addEventListener('click', () => { $('#anon').click(); });
  main.append(tools);

  root.append(h('div', { class: 'rep' }, main, side), h('p', { class: 'foot', text: 'Read on this device. Nothing was uploaded.' }));
}

function sideBySide(s) {
  const L = s.people.slice(0, 12);
  const metrics = [
    ['Messages', p => n(p.n)],
    ['Share', p => Math.round(p.share * 100) + '%'],
    ['Words', p => n(p.words)],
    ['Words each', p => p.avgWords.toFixed(1)],
    ['Usual reply time', p => dur(p.replyMedian)],
    ['Texted first', p => n(p.starts)],
    ['Double texts', p => n(p.doubles)],
    ['Late night', p => n(p.night)],
    ['Questions', p => n(p.questions)],
    ['Emojis', p => n(p.emoji)],
    ['Media', p => n(p.media)],
    ['Longest message', p => n(p.longest) + ' words'],
  ];
  if (L.length <= 3) {
    // Fixed columns that wrap, so the table always fits its card.
    const table = h('table', { class: L.length === 3 ? 'fit three' : 'fit' },
      h('colgroup', {}, h('col', { class: 'col-label' }), L.map(() => h('col'))),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: '' }),
        L.map(p => h('th', { scope: 'col', title: p.name }, h('span', { class: 'th-who' }, avatar(p.name, 'xs'), h('span', { class: 'ellip', text: p.name })))))),
      h('tbody', {}, metrics.map(([label, f]) => h('tr', {}, h('th', { scope: 'row', text: label }), L.map(p => h('td', { text: f(p) }))))));
    return h('div', { class: 'history' }, table);
  }
  // Groups: one row per person with their numbers wrapped underneath. Nothing scrolls sideways.
  const pick = ['Messages', 'Share', 'Usual reply time', 'Texted first', 'Late night', 'Words each'];
  const cols = metrics.filter(([l]) => pick.includes(l));
  return h('ul', { class: 'people card everyone' }, L.map(p => h('li', { class: 'person' }, avatar(p.name),
    h('div', { class: 'who' },
      h('strong', { text: p.name }),
      h('dl', { class: 'facts' }, cols.map(([l, f]) => h('div', {}, h('dt', { text: l }), h('dd', { text: f(p) }))))))));
}

/* ---------- Share image ---------- */

async function share() {
  if (!stats) return;
  const s = stats;
  const range = `${new Date(s.first).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })} – ${new Date(s.last).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`;
  const blob = await drawCard({ ...s, ledeNamed: s.lede }, { effort: s.people.length === 2 ? effortSplit(s) : null, range });
  const file = new File([blob], 'chat-receipt.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file], title: 'Chat receipt' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: 'chat-receipt.png' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Image saved');
}
$('#shareBtn').addEventListener('click', share);

/* ---------- Toast and keys ---------- */

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  if (!msg) { t.classList.remove('show'); return; }
  t.textContent = msg;
  t.classList.add('show');
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#opts').hidden) togglePanel(false);
  else if (document.body.dataset.view !== 'home') location.hash = '';
});

/* ---------- Offline ---------- */

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

history.replaceState('root', '');
route();
