import { parseFiles } from './parse.js';
import { analyse, effortSplit, dur } from './stats.js';
import { activity, heatmap, clock, weekdays, hourName } from './charts.js';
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

// A report section. order sets its place on phones, where both columns merge into one.
function block(title, { wide = false, order = 0, hint } = {}, ...kids) {
  const sec = h('section', { class: 'blk' + (wide ? ' wide' : '') },
    title && h('h2', { class: 'group-h', text: title }), ...kids, hint && h('p', { class: 'hint', text: hint }));
  sec.style.order = order;
  return sec;
}

const fmtNum = x => (Number.isInteger(x) ? n(x) : x < 1 ? Math.round(x * 100) + '%' : x.toFixed(1));
const MEDIA_NAMES = { photo: 'Photos', video: 'Videos', voice: 'Voice notes', sticker: 'Stickers', gif: 'GIFs', document: 'Documents', contact: 'Contacts', location: 'Locations', viewonce: 'View-once photos and videos', other: 'Other media' };
const DAY_NAMES = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const minsText = sec => { const m = Math.round(sec / 60); return m >= 120 ? `${(m / 60).toFixed(1).replace(/\.0$/, '')} hr` : `${m} min`; };

// Phones get charts drawn for their width, so the text stays readable.
const narrow = matchMedia('(max-width: 599px)');
narrow.addEventListener('change', () => { if (stats && document.body.dataset.view === 'report') render(); });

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
  const rest = s.people.slice(6);

  const main = h('div', { class: 'rep-main' });
  const side = h('div', { class: 'rep-side' });

  /* ---- Headline ---- */
  main.append(block(null, { order: 0 },
    h('p', { class: 'lede report-lede', text: s.lede }),
    h('p', { class: 'meta', text: `${s.source} · ${fmtDate(s.first)} to ${fmtDate(s.last)} · ${n(s.spanDays)} ${s.spanDays === 1 ? 'day' : 'days'}` }),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', { text: n(s.total) }), h('span', { text: 'Messages' })),
      h('div', { class: 'stat' }, h('b', { text: n(s.activeDays) }), h('span', { text: 'Days talked' })),
      h('div', { class: 'stat hi' }, h('b', { text: s.perDay < 10 ? s.perDay.toFixed(1) : n(s.perDay) }), h('span', { text: 'A day' })))));

  /* ---- Activity: the big chart, up front ---- */
  if (s.series.points.length > 1) {
    const two = s.series.names.length === 2;
    side.append(block('Activity', { wide: true, order: 10 },
      h('div', { class: 'card chart big' },
        h('div', { class: 'chart-head' },
          h('span', { class: 'meta', text: `Messages per ${s.series.unit}` }),
          two && h('div', { class: 'legend area-key' }, s.series.names.map((nm, k) => h('span', { class: k ? 'light' : 'deep' }, h('i'), nm)))),
        activity(s.series, narrow.matches))));
  }

  /* ---- At a glance: compact facts ---- */
  const tiles = [
    ['Busiest hour', hourName(s.busiestHour), `${Math.round(s.hoursAll[s.busiestHour] / s.total * 100)}% of messages`],
    ['Favourite day', DAY_NAMES[s.weekdays.indexOf(Math.max(...s.weekdays))], `${Math.round(s.weekend * 100)}% on weekends`],
    ['Typical reply', dur(s.replyMedian), `${Math.round((s.replyBuckets[0] + s.replyBuckets[1]) / Math.max(1, s.replyBuckets.reduce((a, b) => a + b)) * 100)}% within 5 min`],
    s.longestConv && ['Longest conversation', `${n(s.longestConv.n)} messages`, `${fmtDate(s.longestConv.from)} · ${dur(s.longestConv.to - s.longestConv.from)}`],
    ['A conversation', `${s.avgConv.toFixed(0)} messages`, `on average, ${n(s.convs)} in all`],
    s.trend && ['Lately', `${s.trend.change >= 0 ? '+' : '−'}${Math.round(Math.abs(s.trend.change) * 100)}%`, `last ${s.trend.days} days vs before`],
    s.calls.total > 0 && ['Calls', n(s.calls.total), `${s.calls.seconds ? minsText(s.calls.seconds) + ' talking · ' : ''}${n(s.calls.missed)} missed`],
    (s.mediaSubs.voice || 0) > 0 && ['Voice notes', n(s.mediaSubs.voice), `${n(s.media)} media in all`],
    (s.mediaSubs.viewonce || 0) > 0 && ['View once', n(s.mediaSubs.viewonce), 'photos and videos'],
  ].filter(Boolean);
  side.append(block('At a glance', { wide: true, order: 12 },
    h('div', { class: 'tiles' }, tiles.map(([l, v, sub]) => h('div', { class: 'tile' }, h('span', { text: l }), h('b', { text: v }), sub && h('small', { text: sub }))))));

  /* ---- Who sends what ---- */
  const share = h('ul', { class: 'people card' },
    s.people.slice(0, 6).map(p => {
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
  main.append(block(s.people.length > 2 ? "Who's here" : 'Who sends what', { order: 20 }, share));

  if (duo) {
    const e = effortSplit(s);
    const [a, b] = s.people;
    const bar = h('div', { class: 'split-bar', role: 'img', 'aria-label': `${a.name} ${e[0]}%, ${b.name} ${e[1]}%` }, h('i', { class: 'c1' }), h('i', { class: 'c2' }));
    bar.children[0].style.width = e[0] + '%';
    bar.children[1].style.width = e[1] + '%';
    main.append(block('Effort split', { order: 30, hint: 'A mix of who sends more, who texts first, who replies faster and who writes more.' },
      h('div', { class: 'card split' },
        h('div', { class: 'split-names' },
          h('span', {}, h('b', { text: e[0] + '%' }), ' ' + a.name),
          h('span', {}, b.name + ' ', h('b', { text: e[1] + '%' }))),
        bar)));
  }

  /* ---- When ---- */
  side.append(block('Day and hour', { wide: true, order: 40, hint: 'Each square is an hour of the week. The outlined one is the busiest.' },
    h('div', { class: 'card chart' }, heatmap(s.heat, narrow.matches))));
  side.append(block('Around the clock', { order: 41 }, h('div', { class: 'card chart center' }, clock(s.hoursAll))));
  side.append(block('Reply speed', { wide: true, order: 50, hint: 'How long replies take within a conversation.' }, replySpeed(s)));
  side.append(block('Day of the week', { order: 42 }, h('div', { class: 'card chart' }, weekdays(s.weekdays))));

  /* ---- Verdicts: top 8, the rest behind a button ---- */
  const LIMIT = 8;
  const rows = s.verdicts.map((v, i) => {
    let bar = null;
    if (v.split) {
      const [x, y] = v.split, t = x + y || 1;
      bar = h('div', { class: 'vsplit', 'data-tip': `${s.people[0].name}: ${fmtNum(x)}\n${s.people[1].name}: ${fmtNum(y)}` },
        h('i', { class: 'c1' }), h('i', { class: 'c2' }));
      bar.children[0].style.flexGrow = Math.max(0.02, x / t);
      bar.children[1].style.flexGrow = Math.max(0.02, y / t);
    }
    const row = h('li', { class: 'verdict' },
      v.who ? avatar(v.who) : h('span', { class: 'avatar vicon', 'aria-hidden': 'true' }, h('span', { text: '•' })),
      h('div', { class: 'vbody' },
        h('div', { class: 'vtop' }, h('strong', { text: v.title }), v.stat && h('b', { class: 'vstat', text: v.stat })),
        h('p', { text: v.line }),
        bar));
    if (i >= LIMIT) row.hidden = true;
    return row;
  });
  const more = s.verdicts.length > LIMIT && h('button', { class: 'more-btn', type: 'button', text: `Show all ${s.verdicts.length} verdicts` });
  if (more) more.addEventListener('click', () => { rows.forEach(r => (r.hidden = false)); more.remove(); });
  main.append(block('The verdicts', { order: 70 }, h('ul', { class: 'verdicts card' }, rows), more));

  /* ---- Receipt: printed like a till slip ---- */
  const subs = Object.entries(s.mediaSubs).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const line = (label, val, sub) => h('li', { class: 'rline' },
    h('span', { class: 'rl' }, label, sub && h('small', { text: sub })), h('span', { class: 'dots' }), h('span', { class: 'rv', text: val }));
  const section = (title, items) => { items = items.filter(Boolean); return items.length ? h('div', { class: 'rsec' }, h('h3', { text: title }), h('ul', {}, items)) : null; };
  const restN = rest.reduce((t, p) => t + p.n, 0);
  const slip = h('div', { class: 'card receipt' },
    h('div', { class: 'rhead' },
      h('span', { class: 'rbrand', text: 'Receipts' }),
      h('strong', { text: s.title }),
      h('small', { text: `${fmtDate(s.first)} – ${fmtDate(s.last)}` }),
      h('small', { text: `${s.source} · printed ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` })),
    section('Messages', [
      ...s.people.slice(0, 6).map(p => line(p.name, n(p.n), `${Math.round(p.share * 100)}%`)),
      rest.length && line(`${rest.length} others`, n(restN)),
    ]),
    section('What was sent', [
      line('Words', n(s.words)),
      line('Emojis', n(s.emoji)),
      line('Links', n(s.links)),
      ...(subs.length ? subs.map(([k, v]) => line(MEDIA_NAMES[k] || k, n(v))) : [line('Media', n(s.media))]),
      s.deleted > 0 && line('Deleted', n(s.deleted)),
    ]),
    s.calls.total > 0 && section('Calls', [
      line('Calls', n(s.calls.total)),
      s.calls.seconds > 0 && line('Talk time', minsText(s.calls.seconds)),
      s.calls.video > 0 && line('Video calls', n(s.calls.video)),
      line('Missed', n(s.calls.missed)),
    ]),
    section('Time', [
      line('Conversations', n(s.convs)),
      line('Days talked', n(s.activeDays), `of ${n(s.spanDays)}`),
      s.busiest && line('Busiest day', n(s.busiest.n), fmtDate(s.busiest.date)),
      s.streak.len > 1 && line('Longest streak', `${n(s.streak.len)} days`),
    ]),
    h('div', { class: 'rtotal' }, h('span', { text: 'Total messages' }), h('b', { text: n(s.total) })),
    h('div', { class: 'rfoot' }, h('div', { class: 'barcode', 'aria-hidden': 'true' }), h('small', { text: 'Read on this device. Nothing uploaded.' })));
  main.append(block('The receipt', { order: 80 }, slip));

  side.append(block(s.people.length > 3 ? 'Everyone' : 'Side by side', { wide: true, order: 60 }, sideBySide(s)));

  /* ---- Words ---- */
  if (s.topWords.length || s.topEmoji.length) {
    side.append(block('Most used', { wide: true, order: 90 },
      h('div', { class: 'card pad words' },
        s.topWords.length > 0 && h('div', { class: 'chips' }, s.topWords.slice(0, 16).map(([w, c]) => h('span', { class: 'chip' }, w, h('span', { text: n(c) })))),
        s.topEmoji.length > 0 && h('div', { class: 'chips' }, s.topEmoji.slice(0, 10).map(([e, c]) => h('span', { class: 'chip emo' }, e, h('span', { text: n(c) })))))));
  }
  const sig = s.people.slice(0, 8).filter(p => p.signature.length || p.topEmoji.length);
  const lone = !(sig.length && s.firstMessage);
  if (sig.length) {
    const sigWide = lone || sig.length > 3;
    side.append(block('Signature words', { wide: sigWide, order: 92, hint: sigWide && 'Words each person uses far more than anyone else.' },
      h('ul', { class: 'people card' }, sig.map(p => h('li', { class: 'person' }, avatar(p.name),
        h('div', { class: 'who' },
          h('strong', { text: p.name }),
          h('small', { text: [p.signature.map(([w]) => w).join(', '), p.topEmoji.slice(0, 3).map(([e]) => e).join(' ')].filter(Boolean).join(' · ') || '—' })))))));
  }
  if (s.firstMessage) {
    side.append(block('Where it started', { wide: lone || sig.length > 3, order: 93 },
      h('blockquote', { class: 'card first' },
        h('p', { text: `“${s.firstMessage.x}”` }),
        h('small', { text: `${s.firstMessage.a} · ${fmtDate(s.firstMessage.t)}` }))));
  }

  const tools = h('div', { class: 'tools' },
    h('button', { class: 'link', type: 'button', 'data-share': '', text: 'Save as image' }),
    h('button', { class: 'link', type: 'button', 'data-open': '', text: 'Open another chat' }),
    h('button', { class: 'link', type: 'button', 'data-opts': '', text: opts.anon ? 'Show names' : 'Hide names' }));
  tools.querySelector('[data-share]').addEventListener('click', share);
  tools.querySelector('[data-open]').addEventListener('click', () => fileInput.click());
  tools.querySelector('[data-opts]').addEventListener('click', () => { $('#anon').click(); });
  tools.style.order = 100;
  main.append(tools);

  root.append(h('div', { class: 'rep' }, main, side), h('p', { class: 'foot', text: 'Read on this device. Nothing was uploaded.' }));
}

// Reply speed as rows of bars, one bar per person (top two) per speed band.
function replySpeed(s) {
  const bands = ['Under a minute', '1 to 5 min', '5 to 30 min', '30 min to 2 hr', 'Longer'];
  const who = s.people.filter(p => p.replyBuckets.some(Boolean)).slice(0, 2);
  const pctOf = (b, i) => { const t = b.reduce((a, c) => a + c, 0) || 1; return b[i] / t; };
  const max = Math.max(...who.flatMap(p => p.replyBuckets.map((_, i) => pctOf(p.replyBuckets, i))), 0.01);
  return h('div', { class: 'card speed' },
    who.length > 1 && h('div', { class: 'legend' }, who.map(p => h('span', { class: cls(p.name) }, h('i'), p.name))),
    bands.map((band, i) => h('div', { class: 'speed-row' },
      h('span', { class: 'speed-label', text: band }),
      h('div', { class: 'speed-bars' }, who.map(p => {
        const v = pctOf(p.replyBuckets, i);
        const bar = h('i', { class: cls(p.name), 'data-tip': `${p.name}\n${Math.round(v * 100)}% of replies ${band.toLowerCase()}` });
        bar.style.width = Math.max(1.5, (v / max) * 100) + '%';
        return h('div', { class: 'speed-track' }, bar, h('b', { text: Math.round(v * 100) + '%' }));
      })))));
}

function sideBySide(s) {
  const L = s.people.slice(0, 12);
  // [label, value, text, lower is better]
  const metrics = [
    ['Messages', p => p.n, p => n(p.n)],
    ['Words', p => p.words, p => n(p.words)],
    ['Words a message', p => p.avgWords, p => p.avgWords.toFixed(1)],
    ['Usual reply time', p => p.replyMedian ?? Infinity, p => dur(p.replyMedian), true],
    ['Replies within 5 min', p => p.quick, p => Math.round(p.quick * 100) + '%'],
    ['Texted first', p => p.starts, p => n(p.starts)],
    ['Last word', p => p.lastWord, p => n(p.lastWord)],
    ['Double texts', p => p.doubles, p => n(p.doubles)],
    ['Late night', p => p.night, p => n(p.night)],
    ['Questions', p => p.questions, p => n(p.questions)],
    ['Emojis', p => p.emoji, p => n(p.emoji)],
    ['Media', p => p.media, p => n(p.media)],
    ['Calls started', p => p.calls, p => n(p.calls)],
    ['Longest message', p => p.longest, p => n(p.longest) + ' words'],
  ].filter(([l, get]) => l !== 'Calls started' || L.some(p => get(p) > 0));
  // The best value in a row, or null when everyone ties.
  const best = (get, low) => {
    const vals = L.map(get).filter(Number.isFinite);
    if (vals.length < 2 || vals.every(v => v === vals[0])) return null;
    return low ? Math.min(...vals) : Math.max(...vals);
  };

  if (L.length === 2) {
    // Mirrored bars from the middle: the longer side wins.
    const [a, b] = L;
    return h('div', { class: 'card mirror' },
      h('div', { class: 'mhead' },
        h('span', { class: 'mwho' }, avatar(a.name, 'xs'), h('span', { class: 'ellip', text: a.name })),
        h('span', { class: 'mwho right' }, h('span', { class: 'ellip', text: b.name }), avatar(b.name, 'xs'))),
      metrics.map(([label, get, text, low]) => {
        let va = get(a), vb = get(b);
        const fin = Number.isFinite(va) && Number.isFinite(vb);
        // For reply time the faster one gets the longer bar.
        let wa = va, wb = vb;
        if (low && fin) { wa = vb; wb = va; }
        const m = Math.max(wa, wb) || 1;
        const win = !fin || va === vb ? -1 : (low ? va < vb : va > vb) ? 0 : 1;
        const barA = h('i', { class: 'c1' }), barB = h('i', { class: 'c2' });
        barA.style.width = (fin ? (wa / m) * 100 : 0) + '%';
        barB.style.width = (fin ? (wb / m) * 100 : 0) + '%';
        return h('div', { class: 'mrow' },
          h('b', { class: 'mv' + (win === 0 ? ' win' : ''), text: text(a) }),
          h('span', { class: 'ml', text: label }),
          h('b', { class: 'mv right' + (win === 1 ? ' win' : ''), text: text(b) }),
          h('div', { class: 'mbars' }, h('div', { class: 'mbar left' }, barA), h('div', { class: 'mbar' }, barB)));
      }));
  }
  if (L.length === 3) {
    const table = h('table', { class: 'fit three' },
      h('colgroup', {}, h('col', { class: 'col-label' }), L.map(() => h('col'))),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: '' }),
        L.map(p => h('th', { scope: 'col', title: p.name }, h('span', { class: 'th-who' }, avatar(p.name, 'xs'), h('span', { class: 'ellip', text: p.name })))))),
      h('tbody', {}, metrics.map(([label, get, text, low]) => {
        const top = best(get, low);
        return h('tr', {}, h('th', { scope: 'row', text: label }), L.map(p => h('td', { class: top !== null && get(p) === top ? 'win' : '', text: text(p) })));
      })));
    return h('div', { class: 'history' }, table);
  }
  // Groups: one row per person with their numbers wrapped underneath. Nothing scrolls sideways.
  const pick = ['Messages', 'Usual reply time', 'Texted first', 'Late night', 'Words a message', 'Emojis'];
  const cols = metrics.filter(([l]) => pick.includes(l));
  return h('ul', { class: 'people card everyone' }, L.map(p => h('li', { class: 'person' }, avatar(p.name),
    h('div', { class: 'who' },
      h('div', { class: 'who-top' }, h('strong', { text: p.name }), h('b', { text: Math.round(p.share * 100) + '%' })),
      h('dl', { class: 'facts' }, cols.map(([l, get, text, low]) =>
        h('div', { class: best(get, low) !== null && get(p) === best(get, low) ? 'win' : '' }, h('dt', { text: l }), h('dd', { text: text(p) }))))))));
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

/* ---------- Tooltips: hover with a mouse, tap on a phone ---------- */

const tip = h('div', { class: 'tip', role: 'tooltip', hidden: '' });
document.body.append(tip);
let tipFor = null;
function showTip(target, x, y) {
  tipFor = target;
  tip.replaceChildren(...target.dataset.tip.split('\n').map((line, i) => h(i ? 'span' : 'b', { text: line })));
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  const left = Math.min(Math.max(8, x - r.width / 2), innerWidth - r.width - 8);
  const top = y - r.height - 14 < 8 ? y + 18 : y - r.height - 14;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}
function hideTip() { tip.hidden = true; tipFor?.classList.remove('on'); tipFor = null; }
document.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  const t = e.target.closest?.('[data-tip]');
  if (!t) { if (tipFor) hideTip(); return; }
  if (t !== tipFor) { tipFor?.classList.remove('on'); t.classList.add('on'); }
  showTip(t, e.clientX, e.clientY);
});
document.addEventListener('click', e => {
  const t = e.target.closest?.('[data-tip]');
  if (!t || t === tipFor) { hideTip(); return; }
  hideTip(); t.classList.add('on');
  showTip(t, e.clientX, e.clientY);
});
addEventListener('scroll', () => { if (tipFor) hideTip(); }, { passive: true });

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
