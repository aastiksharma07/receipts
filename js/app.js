import * as engine from './engine.js';
import { activity, heatmap, clock, weekdays, hourName } from './charts.js';
import { drawCard } from './card.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const store = {
  get: (k, d) => { try { return localStorage.getItem('receipts_' + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('receipts_' + k, v); } catch {} },
};
const n = x => Math.round(x).toLocaleString('en-IN');
// The Python engine keeps each message's clock time as written in the export, stored as if it
// were UTC, so dates are always read back in UTC.
const fmtDate = t => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function dur(ms) {
  if (ms == null) return '—';
  const s = ms / 1000;
  if (s < 60) return Math.max(1, Math.round(s)) + ' sec';
  if (s < 3600) return Math.round(s / 60) + ' min';
  if (s < 86400) { const h = s / 3600; return (h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h)) + ' hr'; }
  const d = Math.round(s / 86400);
  return d + (d === 1 ? ' day' : ' days');
}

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

let chat = null;       // { title, source, count } of the chat open in the Python engine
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

$('#sampleBtn').addEventListener('click', () => load(() => engine.openSample()));

// Start Python as soon as someone looks like they're about to open a chat.
const warmUp = () => { engine.prepare().catch(() => {}); };
['pointerenter', 'focusin', 'touchstart'].forEach(ev => $('.home-act').addEventListener(ev, warmUp, { once: true, passive: true }));

async function openFiles(list) {
  await load(async () => {
    // Go by the file's bytes, not its name: Android often drops the extension.
    // The bytes go straight to Python, which tells zips from text by their first bytes.
    const files = await Promise.all(list.map(async f => ({ name: f.name, buffer: await f.arrayBuffer() })));
    return engine.openFiles(files);
  });
}

async function load(get) {
  $('#error').hidden = true;
  toast(engine.isWarm() ? 'Reading the chat…' : 'Starting Python (first time only)…');
  try {
    const opened = await get();
    if (opened.error) throw new Error(opened.error);
    chat = opened;
    toast('Reading the chat…');
    await render();
    if (location.hash === '#report') route(); else location.hash = 'report';
    toast(`${n(stats?.total ?? chat.count)} messages read`);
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
  syncOpts(); render().catch(console.error);
});
$('#anon').addEventListener('change', e => {
  opts.anon = e.target.checked; store.set('anon', opts.anon ? '1' : '0');
  render().then(route).catch(console.error);
});
syncOpts();

/* ---------- The report ---------- */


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
const MEDIA_NAMES = { photo: 'Photos', video: 'Videos', voice: 'Voice notes', sticker: 'Stickers', gif: 'GIFs', document: 'Documents', contact: 'Contacts', location: 'Locations', viewonce: 'View once', other: 'Other media' };
const DAY_NAMES = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const minsText = sec => { const m = Math.round(sec / 60); return m >= 120 ? `${(m / 60).toFixed(1).replace(/\.0$/, '')} hr` : `${m} min`; };

// Phones get charts drawn for their width, so the text stays readable.
const narrow = matchMedia('(max-width: 599px)');
narrow.addEventListener('change', () => { if (stats && document.body.dataset.view === 'report') render().catch(console.error); });

let renderSeq = 0;
async function render() {
  const mine = ++renderSeq;
  const result = await engine.report(opts.period === 'all' ? null : +opts.period, opts.anon);
  if (mine !== renderSeq) return; // a newer render started while Python was working
  if (result?.error) throw new Error(result.error);
  stats = result;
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
    h('p', { class: 'meta' }, `${s.source} · ${fmtDate(s.first)} to ${fmtDate(s.last)} · ${n(s.spanDays)} ${s.spanDays === 1 ? 'day' : 'days'} · `,
      h('a', { href: '#method', class: 'how-link', text: 'How this is worked out' })),
    h('div', { class: 'stats' }, topStats(s).map(([v, l, hi]) => h('div', { class: hi ? 'stat hi' : 'stat' }, h('b', { text: v }), h('span', { text: l }))))));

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
    s.trend ? ['Lately', `${s.trend.change >= 0 ? '+' : '−'}${Math.round(Math.abs(s.trend.change) * 100)}%`, `last ${s.trend.days} days vs before`]
            : ['Longest streak', `${n(s.streak.len)} ${s.streak.len === 1 ? 'day' : 'days'}`, 'in a row'],
  ].filter(Boolean);
  side.append(block('At a glance', { wide: true, order: 12 },
    tileGrid(tiles, 'three')));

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
    const e = s.effort;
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
  main.append(block('Reply speed', { order: 50, hint: 'How long replies take within a conversation.' }, replySpeed(s)));
  side.append(block('Day of the week', { order: 42 }, h('div', { class: 'card chart' }, weekdays(s.weekdays))));

  /* ---- Verdicts: question, who, context on the left; the number and what it means on the right ---- */
  side.append(block('The verdicts', { wide: true, order: 35 }, verdictList(s.verdicts)));

  /* ---- Receipt: everything counted, like a till receipt ---- */
  main.append(block('The receipt', { order: 80 }, receipt(s, rest)));

  main.append(block(s.people.length > 3 ? 'Everyone' : 'Side by side', { order: 60 }, sideBySide(s)));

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

  root.append(h('div', { class: 'rep' }, main, side), method(), h('p', { class: 'foot', text: 'Read on this device. Nothing was uploaded.' }));
  // The page uses the hash for routing, so scroll instead of changing it.
  root.querySelector('.how-link').addEventListener('click', e => { e.preventDefault(); $('#method').scrollIntoView({ behavior: 'smooth' }); });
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

// One row per verdict. Reads left to right: the question, who, some context, then the number.
function verdictList(verdicts) {
  return h('ul', { class: 'card rows verdicts' }, verdicts.map(v => h('li', {},
    h('div', { class: 'row-q' },
      h('span', { text: v.title }),
      h('strong', { class: v.who ? cls(v.who) : '' }, v.who && h('i', { class: 'dot' }), v.answer),
      v.note && h('small', { text: v.note })),
    h('div', { class: 'row-a' }, h('b', { text: v.stat || '—' }), v.unit && h('small', { text: v.unit })))));
}

// Counts only, one per line, with the total at the bottom.
function receipt(s, rest) {
  const line = (label, value, extra = '') => h('li', { class: extra }, h('span', { text: label }), h('b', { text: value }));
  const subs = Object.entries(s.mediaSubs).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const restN = rest.reduce((t, p) => t + p.n, 0);
  return h('ul', { class: 'card rows receipt' },
    s.people.slice(0, 6).map(p => line(p.name, n(p.n))),
    rest.length > 0 && line(`${rest.length} others`, n(restN)),
    line('Words', n(s.words), 'cut'),
    s.emoji > 0 && line('Emojis', n(s.emoji)),
    subs.map(([k, v]) => line(MEDIA_NAMES[k] || k, n(v))),
    s.links > 0 && line('Links', n(s.links)),
    s.deleted > 0 && line('Deleted', n(s.deleted)),
    s.calls.total > 0 && line('Calls', n(s.calls.total)),
    line('Total messages', n(s.total), 'total'));
}

// How every number is worked out, in plain words, at the end of the report.
const METHOD = [
  ['Messages', 'Every text, photo, voice note, sticker and deleted message counts as one. Calls, group notices and "Waiting for this message" lines do not. View-once notices count as a photo or video, never as text.'],
  ['Conversations', 'A new conversation starts after 6 hours with no messages.'],
  ['Texted first and last word', 'Who sent the first and the last message of each conversation.'],
  ['Reply time', 'The time between a message and the next one from someone else, inside a conversation. The usual reply time is the median, so one slow reply does not skew it.'],
  ['Double texts', 'Sending again after 20 minutes or more with no reply in between.'],
  ['Effort split', 'A mix of four shares: messages (30%), texting first (30%), replying faster (20%) and words written (20%).'],
  ['Late night', 'Messages sent between midnight and 5 am.'],
  ['Times and days', 'Taken as written in the export, which uses the time zone of the phone that exported it.'],
  ['Words', 'Text split into words with links removed. Most used words skip short words and common English and Hinglish ones like "the" and "hai".'],
  ['Signature words', 'Words someone uses at least three times that mostly come from them rather than anyone else.'],
  ['Laughs, love, sorry, thanks', 'Counted from words and emojis such as haha, lol, 😂, love, ❤️, sorry, my bad, thanks and thx.'],
  ['Lately', 'Messages a day in the most recent stretch (up to 90 days) against the time before it. Shown for chats longer than 60 days.'],
  ['Activity', 'Messages per day for chats up to two months, per week up to two years, and per month after that.'],
  ['Streak', 'The most days in a row with at least one message.'],
  ['Calls', 'Read from the call lines in the export. Missed calls have no duration. Not every app writes call lines.'],
  ['Verdicts', 'Each one needs a minimum amount of data, so short chats show fewer.'],
];
function method() {
  return h('section', { class: 'method', id: 'method' },
    h('h2', { class: 'group-h', text: 'How this is worked out' }),
    h('dl', { class: 'method-list' }, METHOD.map(([t, d]) => h('div', {}, h('dt', { text: t }), h('dd', { text: d })))));
}

function tileGrid(items, cols = 'two') {
  const grid = h('div', { class: `tiles ${cols}` }, items.map(([l, v, sub]) => h('div', { class: 'tile' }, h('span', { text: l }), h('b', { text: v }), sub && h('small', { text: sub }))));
  const per = cols === 'three' ? 3 : 2;
  const extra = items.length % per;
  if (extra) grid.lastElementChild.classList.add(extra === 1 ? 'span' : 'span2');
  return grid;
}

// The top row: messages, days and pace, plus calls when there are any. Always rows of three.
function topStats(s) {
  const out = [[n(s.total), 'Messages'], [n(s.activeDays), 'Days talked'], [s.perDay < 10 ? s.perDay.toFixed(1) : n(s.perDay), 'A day', true]];
  const c = s.calls;
  if (c.total > 0) {
    if (c.voice && c.video) out.push([n(c.voice), 'Voice calls'], [n(c.video), 'Video calls']);
    else out.push([n(c.total), c.video ? 'Video calls' : 'Voice calls'], [n(c.missed), 'Missed']);
    out.push([c.seconds ? minsText(c.seconds) : '—', 'On calls']);
  }
  return out;
}

function sideBySide(s) {
  const L = s.people.slice(0, 12);
  // [label, value, text, lower is better]
  const metrics = [
    ['Messages', p => p.n, p => n(p.n)],
    ['Words a message', p => p.avgWords, p => p.avgWords.toFixed(1)],
    ['Usual reply', p => p.replyMedian ?? Infinity, p => dur(p.replyMedian), true],
    ['Texted first', p => p.starts, p => n(p.starts)],
    ['Last word', p => p.lastWord, p => n(p.lastWord)],
    ['Double texts', p => p.doubles, p => n(p.doubles)],
    ['Late night', p => p.n ? p.night / p.n : 0, p => Math.round(p.n ? p.night / p.n * 100 : 0) + '%'],
    ['Questions', p => p.questions, p => n(p.questions)],
    ['Emojis', p => p.emoji, p => n(p.emoji)],
    ['Media', p => p.media, p => n(p.media)],
    ['Calls started', p => p.calls, p => n(p.calls)],
  ].filter(([l, get]) => l !== 'Calls started' || L.some(p => get(p) > 0));
  // The best value in a row, or null when everyone ties.
  const best = (get, low) => {
    const vals = L.map(get).filter(Number.isFinite);
    if (vals.length < 2 || vals.every(v => v === vals[0])) return null;
    return low ? Math.min(...vals) : Math.max(...vals);
  };

  if (L.length <= 3) {
    const table = h('table', { class: L.length === 3 ? 'fit three' : 'fit' },
      h('colgroup', {}, h('col', { class: 'col-label' }), L.map(() => h('col'))),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: '' }),
        L.map(p => h('th', { scope: 'col', title: p.name, class: cls(p.name) }, h('span', { class: 'th-who' }, h('i', { class: 'dot' }), h('span', { class: 'ellip', text: p.name })))))),
      h('tbody', {}, metrics.map(([label, get, text, low]) => {
        const top = best(get, low);
        return h('tr', {}, h('th', { scope: 'row', text: label }), L.map(p => h('td', { class: top !== null && get(p) === top ? 'win' : '', text: text(p) })));
      })));
    return h('div', { class: 'history' }, table, h('p', { class: 'table-key', text: 'Highlighted: who leads each row.' }));
  }
  // Groups: one row per person with their numbers wrapped underneath. Nothing scrolls sideways.
  const pick = ['Messages', 'Usual reply', 'Texted first', 'Late night', 'Words a message', 'Emojis'];
  const cols = metrics.filter(([l]) => pick.includes(l));
  return h('ul', { class: 'people card everyone' }, L.map(p => h('li', { class: 'person' },
    h('div', { class: 'who' },
      h('div', { class: 'who-top' }, h('strong', { text: p.name }), h('b', { text: Math.round(p.share * 100) + '%' })),
      h('dl', { class: 'facts' }, cols.map(([l, get, text, low]) =>
        h('div', { class: best(get, low) !== null && get(p) === best(get, low) ? 'win' : '' }, h('dt', { text: l }), h('dd', { text: text(p) }))))))));
}

/* ---------- Share image ---------- */

async function share() {
  if (!stats) return;
  const s = stats;
  const range = `${new Date(s.first).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })} – ${new Date(s.last).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
  const c = s.calls;
  const numbers = [
    // A group's headline already gives the total, so show the pace instead.
    s.lede.includes(n(s.total)) ? [s.perDay < 10 ? s.perDay.toFixed(1) : n(Math.round(s.perDay)), 'a day'] : [n(s.total), 'messages'],
    [n(s.activeDays), 'days talked'],
    c.seconds > 0 ? [minsText(c.seconds), 'on calls'] : [dur(s.replyMedian), 'usual reply'],
  ];
  const blob = await drawCard(s, { headline: s.lede, numbers, range });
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
