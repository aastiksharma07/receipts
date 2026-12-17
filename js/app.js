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

  // Lede and meta line
  root.append(
    h('p', { class: 'lede report-lede', text: s.lede }),
    h('p', { class: 'meta', text: `${s.source} · ${fmtDate(s.first)} to ${fmtDate(s.last)} · ${n(s.spanDays)} days` }),
  );

  // Effort split
  if (duo) {
    const e = effortSplit(s);
    const [a, b] = s.people;
    const bar = h('div', { class: 'split-bar', role: 'img', 'aria-label': `${a.name} ${e[0]}%, ${b.name} ${e[1]}%` }, h('i'));
    bar.firstChild.style.width = e[0] + '%';
    root.append(
      h('h2', { class: 'group-h', text: 'Effort split' }),
      h('div', { class: 'card split' },
        h('div', { class: 'split-names' },
          h('span', {}, a.name + ' ', h('b', { text: e[0] + '%' })),
          h('span', {}, h('b', { text: e[1] + '%' }), ' ' + b.name)),
        bar),
      h('p', { class: 'hint', text: 'A mix of who sends more, who texts first, who replies faster and who writes more.' }),
    );
  }

  // Verdicts
  root.append(
    h('h2', { class: 'group-h', text: 'The verdicts' }),
    h('div', { class: 'verdicts' }, s.verdicts.map(v => h('div', { class: 'verdict' }, h('strong', { text: v.title }), h('p', { text: v.line })))),
  );

  // Receipt
  const rows = [
    ...s.people.slice(0, 6).map(p => [`Messages from ${p.name}`, n(p.n), `${Math.round(p.share * 100)}% · ${n(p.words)} words`]),
    s.people.length > 6 && ['Everyone else', n(s.people.slice(6).reduce((t, p) => t + p.n, 0)), `${s.people.length - 6} more people`],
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
  root.append(
    h('h2', { class: 'group-h', text: 'The receipt' }),
    h('div', { class: 'card receipt' },
      h('div', { class: 'receipt-h' },
        h('span', {}, h('strong', { text: s.title }), h('small', { text: `${s.people.length} people · ${s.source}` })),
        h('time', { text: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) })),
      h('table', {}, h('tbody', {},
        rows.map(([label, val, sub]) => h('tr', {}, h('th', { scope: 'row' }, label, sub && h('small', { text: sub })), h('td', { text: val }))),
        h('tr', { class: 'total' }, h('th', { scope: 'row', text: 'Total messages' }), h('td', { text: n(s.total) }))))),
  );

  // Side by side
  root.append(h('h2', { class: 'group-h', text: s.people.length > 3 ? 'Everyone' : 'Side by side' }), sideBySide(s));

  // When
  const allHours = new Array(24).fill(0);
  s.people.forEach(p => p.hours.forEach((v, i) => (allHours[i] += v)));
  root.append(
    h('h2', { class: 'group-h', text: 'When you talk' }),
    h('div', { class: 'card chart' }, heatmap(s.heat)),
    h('p', { class: 'hint', text: 'Darker squares mean more messages at that hour.' }),
    h('div', { class: 'card chart', id: 'hoursChart' }, hours(allHours)),
  );
  root.lastChild.style.marginTop = '12px';
  if (s.months.length > 1) {
    root.append(h('h2', { class: 'group-h', text: 'Month by month' }), h('div', { class: 'card chart' }, monthly(s.months)));
  }

  // Words and emojis
  if (s.topWords.length) {
    root.append(
      h('h2', { class: 'group-h', text: 'Most used words' }),
      h('div', { class: 'chips' }, s.topWords.slice(0, 18).map(([w, c]) => h('span', { class: 'chip' }, w, h('span', { text: n(c) })))),
    );
  }
  if (s.topEmoji.length) {
    root.append(
      h('h2', { class: 'group-h', text: 'Most used emojis' }),
      h('div', { class: 'chips' }, s.topEmoji.slice(0, 10).map(([e, c]) => h('span', { class: 'chip' }, e, h('span', { text: n(c) })))),
    );
  }
  const sig = s.people.slice(0, 8).filter(p => p.signature.length || p.topEmoji.length);
  if (sig.length) {
    root.append(
      h('h2', { class: 'group-h', text: 'Signature words' }),
      h('div', { class: 'card' }, sig.map(p => h('div', { class: 'who' },
        h('strong', { text: p.name }),
        h('p', { text: [p.signature.map(([w]) => w).join(', '), p.topEmoji.slice(0, 3).map(([e]) => e).join(' ')].filter(Boolean).join(' · ') || '—' })))),
      h('p', { class: 'hint', text: 'Words each person uses far more than anyone else.' }),
    );
  }

  // Tools
  const tools = h('div', { class: 'tools' },
    h('button', { class: 'link', type: 'button', 'data-share': '', text: 'Save as image' }),
    h('button', { class: 'link', type: 'button', 'data-open': '', text: 'Open another chat' }),
    h('button', { class: 'link', type: 'button', 'data-opts': '', text: opts.anon ? 'Show names' : 'Hide names' }));
  tools.querySelector('[data-share]').addEventListener('click', share);
  tools.querySelector('[data-open]').addEventListener('click', () => fileInput.click());
  tools.querySelector('[data-opts]').addEventListener('click', () => { $('#anon').click(); });
  root.append(tools, h('p', { class: 'footer', text: 'Read on this device. Nothing was uploaded.' }));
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
  let table;
  if (L.length <= 3) {
    table = h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: '' }), L.map(p => h('th', { scope: 'col', text: p.name, title: p.name })))),
      h('tbody', {}, metrics.map(([label, f]) => h('tr', {}, h('th', { scope: 'row', text: label }), L.map(p => h('td', { text: f(p) }))))));
  } else {
    const cols = metrics.filter(([l]) => ['Messages', 'Share', 'Words each', 'Usual reply time', 'Texted first', 'Late night'].includes(l));
    table = h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Name' }), cols.map(([l]) => h('th', { scope: 'col', text: l })))),
      h('tbody', {}, L.map(p => h('tr', {}, h('th', { scope: 'row', text: p.name }), cols.map(([, f]) => h('td', { text: f(p) }))))));
  }
  return h('div', { class: 'history' }, table);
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
