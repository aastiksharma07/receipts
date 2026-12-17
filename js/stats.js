// Turns a parsed chat into numbers and plain-language verdicts.

const GAP = 6 * 3600e3;        // a silence this long starts a new conversation
const DOUBLE = 20 * 60e3;      // sending again after this long with no reply = double text
const DAY = 86400e3;

const EMOJI = /\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier}|\u200d\p{Extended_Pictographic})*/gu;
const WORD = /[\p{L}\p{M}][\p{L}\p{M}'’]*/gu;
const LINK = /https?:\/\/\S+/gi;

const STOP = new Set([
  // English
  'the a an and or but if then so to of in on at for with from by as is are was were be been being am i im i\'m me my mine you your yours u ur he him his she her hers it its we us our they them their this that these those there here what which who whom whose when where why how all any both each few more most other some such no nor not only own same than too very can will just don dont don\'t should now do does did doing have has had having would could ok okay oh ya yes yeah yep no nah haan hmm hm k kk lol its it\'s thats that\'s get got go going gonna wanna also like one about up out into over again ill i\'ll ive i\'ve youre you\'re let lets let\'s im know think really well thing see make said say even still back much way want need time good right sure yea ye',
  // Hinglish fillers
  'hai hain ho hu hoon tha thi the ka ki ke ko se me mein main mai tu tum aap hum ye yeh wo woh vo kya kyu kyun na nahi nhi to bhi aur par pe ek kar kr karo kuch koi sab bas ab abhi phir fir toh jo ja raha rahi rhe rha hua hui lekin bhai yaar ha haa acha accha achha theek thik',
  // WhatsApp artefacts
  'media omitted image omitted video omitted sticker omitted deleted message edited null',
].join(' ').split(/\s+/));

const KEYS = {
  laugh: /\b(ha(ha)+|he(he)+|lol+|lmao+|rofl|xd)\b|😂|🤣|😆|😹/gi,
  love: /\b(love|luv|ily|ilu|pyaar)\b|❤️?|♥️|😍|🥰|😘|💕|💖|💗/gi,
  sorry: /\b(sorry|sry|sorryy+|apologi[sz]e|my bad|maaf)\b/gi,
  thanks: /\b(thanks|thank you|thx|ty|thnx|shukriya|dhanyavaad)\b/gi,
};

const median = a => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const dayKey = t => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n);

export function analyse(chat, { from = -Infinity, to = Infinity } = {}) {
  const inRange = chat.messages.filter(m => m.t >= from && m.t <= to);
  // Calls are logged in the chat but are not messages: keep them apart.
  const callList = inRange.filter(m => m.k === 'call');
  const msgs = inRange.filter(m => m.k !== 'call');
  if (!msgs.length) return null;

  const people = new Map();
  const P = a => {
    let p = people.get(a);
    if (!p) {
      p = { name: a, n: 0, words: 0, chars: 0, emoji: 0, media: 0, deleted: 0, links: 0, questions: 0,
            night: 0, starts: 0, lastWord: 0, doubles: 0, replies: [], longest: 0,
            wordMap: new Map(), emojiMap: new Map(), monthMap: new Map(), subs: {}, maxReply: 0, calls: 0, laugh: 0, love: 0, sorry: 0, thanks: 0, hours: new Array(24).fill(0) };
      people.set(a, p);
    }
    return p;
  };

  const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const months = new Map();
  const days = new Map();
  const words = new Map();
  const emojis = new Map();
  let convs = 0, longestGap = { ms: 0 }, prev = null;
  let conv = null, longestConv = null;
  const convSizes = [];
  const endConv = () => {
    if (!conv) return;
    convSizes.push(conv.n);
    if (!longestConv || conv.n > longestConv.n) longestConv = conv;
  };

  for (const m of msgs) {
    const p = P(m.a);
    const d = new Date(m.t);
    p.n++;
    p.hours[d.getHours()]++;
    heat[d.getDay()][d.getHours()]++;
    const mk = d.getFullYear() * 12 + d.getMonth();
    months.set(mk, (months.get(mk) || 0) + 1);
    p.monthMap.set(mk, (p.monthMap.get(mk) || 0) + 1);
    const dk = dayKey(m.t);
    days.set(dk, (days.get(dk) || 0) + 1);
    if (d.getHours() < 5) p.night++;

    if (m.k === 'media') { p.media++; const sub = m.sub || 'other'; p.subs[sub] = (p.subs[sub] || 0) + 1; }
    else if (m.k === 'deleted') p.deleted++;
    else {
      const x = m.x;
      p.chars += x.length;
      p.links += (x.match(LINK) || []).length;
      if (x.includes('?')) p.questions++;
      const clean = x.replace(LINK, ' ');
      const ws = clean.toLowerCase().match(WORD) || [];
      p.words += ws.length;
      if (ws.length > p.longest) p.longest = ws.length;
      for (const w of ws) {
        if (w.length < 3 || STOP.has(w) || /^\d/.test(w)) continue;
        words.set(w, (words.get(w) || 0) + 1);
        p.wordMap.set(w, (p.wordMap.get(w) || 0) + 1);
      }
      for (const e of clean.match(EMOJI) || []) {
        p.emoji++;
        emojis.set(e, (emojis.get(e) || 0) + 1);
        p.emojiMap.set(e, (p.emojiMap.get(e) || 0) + 1);
      }
      for (const k in KEYS) p[k] += (x.match(KEYS[k]) || []).length;
    }

    // Conversation flow
    if (!prev || m.t - prev.t > GAP) {
      endConv();
      conv = { n: 0, from: m.t, to: m.t, by: m.a };
      convs++;
      p.starts++;
      if (prev) people.get(prev.a).lastWord++;
    } else if (prev.a !== m.a) {
      p.replies.push(m.t - prev.t);
      if (m.t - prev.t > p.maxReply) p.maxReply = m.t - prev.t;
    } else if (m.t - prev.t > DOUBLE) {
      p.doubles++;
    }
    conv.n++; conv.to = m.t;
    if (prev && m.t - prev.t > longestGap.ms) longestGap = { ms: m.t - prev.t, from: prev.t, to: m.t, by: m.a };
    prev = m;
  }
  people.get(prev.a).lastWord++;
  endConv();

  // Reply speed buckets, for everyone together and per person.
  const BUCKETS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, Infinity];
  const bucket = arr => { const b = new Array(BUCKETS.length).fill(0); for (const r of arr) b[BUCKETS.findIndex(x => r <= x)]++; return b; };
  const allReplies = [...people.values()].flatMap(p => p.replies);
  const replyBuckets = bucket(allReplies);

  const total = msgs.length;
  const list = [...people.values()].sort((a, b) => b.n - a.n);
  for (const p of list) {
    p.share = p.n / total;
    p.replyMedian = median(p.replies);
    p.replyBuckets = bucket(p.replies);
    p.quick = p.replies.length ? p.replies.filter(r => r <= 5 * 60e3).length / p.replies.length : 0;
    p.avgWords = p.n - p.media - p.deleted ? p.words / (p.n - p.media - p.deleted) : 0;
    p.topEmoji = top(p.emojiMap, 5);
    // Signature words: used a lot by this person, rarely by others.
    p.signature = [...p.wordMap]
      .filter(([w, c]) => c >= 3)
      .map(([w, c]) => [w, c, c / (words.get(w) || 1) * Math.log(1 + c)])
      .sort((a, b) => b[2] - a[2]).slice(0, 5).map(([w, c]) => [w, c]);
    delete p.wordMap; delete p.emojiMap; delete p.replies;
  }

  // Streaks and busiest day
  const dayList = [...days.keys()].sort((a, b) => a - b);
  const toDate = k => new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100);
  let streak = { len: 0 }, run = 0, runStart = null, last = null;
  for (const k of dayList) {
    const dt = toDate(k);
    if (last && Math.round((dt - last) / DAY) === 1) run++; else { run = 1; runStart = dt; }
    if (run > streak.len) streak = { len: run, from: runStart, to: dt };
    last = dt;
  }
  const busiest = top(days, 1)[0];

  const first = msgs[0].t, lastT = msgs[msgs.length - 1].t;
  const spanDays = Math.max(1, Math.round((lastT - first) / DAY) + 1);

  // Fill months so the chart has no holes.
  const monthArr = [];
  const m0 = Math.min(...months.keys()), m1 = Math.max(...months.keys());
  for (let k = m0; k <= m1; k++) monthArr.push({ y: Math.floor(k / 12), m: k % 12, n: months.get(k) || 0 });
  for (const p of list) {
    p.months = monthArr.map(({ y, m }) => p.monthMap.get(y * 12 + m) || 0);
    delete p.monthMap;
  }

  const sum = key => list.reduce((s, p) => s + p[key], 0);

  // Calls
  for (const c of callList) if (people.has(c.a)) people.get(c.a).calls++;
  const calls = {
    total: callList.length,
    missed: callList.filter(c => c.missed).length,
    video: callList.filter(c => c.video).length,
    voice: callList.filter(c => !c.video).length,
    seconds: callList.reduce((t, c) => t + (c.dur || 0), 0),
    videoSeconds: callList.filter(c => c.video).reduce((t, c) => t + (c.dur || 0), 0),
    voiceSeconds: callList.filter(c => !c.video).reduce((t, c) => t + (c.dur || 0), 0),
    longest: callList.reduce((a, c) => (!a || (c.dur || 0) > a.dur ? c : a), null),
  };

  // Media by type
  const mediaSubs = {};
  for (const p of list) for (const k in p.subs) mediaSubs[k] = (mediaSubs[k] || 0) + p.subs[k];

  // Weekdays (Mon first) and hours, from the heatmap
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map(d => heat[d].reduce((a, b) => a + b, 0));
  const hoursAll = new Array(24).fill(0);
  heat.forEach(row => row.forEach((v, h) => (hoursAll[h] += v)));
  const busiestHour = hoursAll.indexOf(Math.max(...hoursAll));
  const weekend = (weekdays[5] + weekdays[6]) / total;

  // Trend: the latest stretch against everything before it
  let trend = null;
  if (spanDays >= 60) {
    const cut = lastT - Math.min(90, Math.floor(spanDays / 3)) * DAY;
    const recent = msgs.filter(m => m.t > cut).length / ((lastT - cut) / DAY);
    const before = msgs.filter(m => m.t <= cut).length / Math.max(1, (cut - first) / DAY);
    if (before > 0) trend = { change: recent / before - 1, days: Math.round((lastT - cut) / DAY), recent, before };
  }

  // Activity over time: days for short chats, weeks for medium, months for long
  const unit = spanDays <= 62 ? 'day' : spanDays <= 730 ? 'week' : 'month';
  const startOf = t => {
    const d = new Date(t);
    if (unit === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    d.setHours(0, 0, 0, 0);
    if (unit === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
  };
  const next = t => { const d = new Date(t); if (unit === 'month') d.setMonth(d.getMonth() + 1); else d.setDate(d.getDate() + (unit === 'week' ? 7 : 1)); return d.getTime(); };
  const topNames = list.length === 2 ? list.map(p => p.name) : [];
  const buckets = new Map();
  for (let t = startOf(first); t <= lastT; t = next(t)) buckets.set(t, { t, n: 0, per: topNames.map(() => 0) });
  for (const m of msgs) {
    const b = buckets.get(startOf(m.t));
    if (!b) continue;
    b.n++;
    const i = topNames.indexOf(m.a);
    if (i >= 0) b.per[i]++;
  }
  const series = { unit, names: topNames, points: [...buckets.values()] };

  const firstText = msgs.find(m => m.k === 'text' && m.x);

  const stats = {
    title: chat.title, source: chat.source, total, people: list, convs,
    first, last: lastT, spanDays, activeDays: days.size, perDay: total / spanDays,
    words: sum('words'), media: sum('media'), deleted: sum('deleted'), links: sum('links'), emoji: sum('emoji'),
    heat, months: monthArr, streak, busiest: busiest && { date: toDate(busiest[0]), n: busiest[1] },
    longestGap, topWords: top(words, 24), topEmoji: top(emojis, 12),
    calls, mediaSubs, weekdays, hoursAll, busiestHour, weekend, trend, series, replyBuckets,
    replyMedian: median(allReplies), longestConv, avgConv: convSizes.length ? total / convSizes.length : 0,
    firstMessage: firstText && { t: firstText.t, a: firstText.a, x: firstText.x.slice(0, 140) },
  };
  stats.verdicts = verdicts(stats);
  stats.lede = lede(stats);
  return stats;
}

/* ---------- Verdicts: the plain-language findings ---------- */

const pct = x => Math.round(x * 100) + '%';
export function dur(ms) {
  if (ms == null) return '—';
  const s = ms / 1000;
  if (s < 60) return Math.max(1, Math.round(s)) + ' sec';
  if (s < 3600) return Math.round(s / 60) + ' min';
  if (s < 86400) { const h = s / 3600; return (h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h)) + ' hr'; }
  const d = Math.round(s / 86400);
  return d + (d === 1 ? ' day' : ' days');
}
const fmtDate = (t, withYear = true) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }) });
const n = x => Math.round(x).toLocaleString('en-IN');

function leader(list, key, min = 1) {
  const s = [...list].sort((a, b) => b[key] - a[key]);
  return s[0] && s[0][key] >= min ? s[0] : null;
}

function verdicts(s) {
  const L = s.people, out = [];
  const duo = L.length === 2;
  const sumOf = k => L.reduce((t, p) => t + p[k], 0);
  if (L.length < 2) {
    out.push({ id: 'solo', title: 'Only one person here', line: `Every message is from ${L[0].name}. Notes to self?` });
    return out;
  }

  // Who carries it
  const [a, b] = L;
  out.push({
    id: 'carry', title: 'Who carries the chat',
    line: duo ? `${a.name} sends ${pct(a.share)} of messages. ${b.name} sends ${pct(b.share)}.`
              : `${a.name} sends ${pct(a.share)} of all messages. ${b.name} is next with ${pct(b.share)}.`,
    who: a.name,
  });

  // Starts conversations
  const starts = sumOf('starts');
  const st = leader(L, 'starts', 2);
  if (st && starts >= 4) out.push({ id: 'starts', title: 'Who texts first', who: st.name,
    line: `${st.name} starts ${pct(st.starts / starts)} of conversations (${n(st.starts)} of ${n(starts)}).` });

  // Reply speed
  const rs = L.filter(p => p.replyMedian != null && p.n >= 10).sort((x, y) => x.replyMedian - y.replyMedian);
  if (rs.length >= 2) {
    const f = rs[0], sl = rs[rs.length - 1];
    out.push({ id: 'reply', title: 'Who replies faster', who: f.name,
      line: `${f.name} usually replies in ${dur(f.replyMedian)}. ${sl.name} takes ${dur(sl.replyMedian)}.` });
  }

  // Last word
  const lw = leader(L, 'lastWord', 2);
  if (lw && s.convs >= 4) out.push({ id: 'last', title: 'Who gets the last word', who: lw.name,
    line: `${lw.name} sends the final message in ${pct(lw.lastWord / s.convs)} of conversations.` });

  // Double texter
  const dt = leader(L, 'doubles', 3);
  if (dt) out.push({ id: 'double', title: 'Double texter', who: dt.name,
    line: `${dt.name} texted again with no reply ${n(dt.doubles)} times.` });

  // Essay writer
  const ew = L.filter(p => p.n >= 10).sort((x, y) => y.avgWords - x.avgWords);
  if (ew.length >= 2 && ew[0].avgWords > ew[ew.length - 1].avgWords * 1.25) {
    const ratio = ew[0].avgWords / ew[ew.length - 1].avgWords;
    out.push({ id: 'essay', title: 'Writes the essays', who: ew[0].name,
      line: `${ew[0].name}'s messages are ${ratio.toFixed(1)}× longer than ${ew[ew.length - 1].name}'s, at ${ew[0].avgWords.toFixed(1)} words each.` });
  }

  // Night owl
  const no = L.filter(p => p.n >= 10).sort((x, y) => y.night / y.n - x.night / x.n)[0];
  if (no && no.night / no.n >= 0.03) out.push({ id: 'night', title: 'Night owl', who: no.name,
    line: `${pct(no.night / no.n)} of ${no.name}'s messages are sent between midnight and 5 am.` });

  // Feelings
  const feel = [
    ['laugh', 'Laughs the most', p => `${p.name} laughed ${n(p.laugh)} times. Haha, lol and 😂 all count.`],
    ['love', 'Says love the most', p => `${p.name} sent ${n(p.love)} loves and hearts.`],
    ['sorry', 'Says sorry the most', p => `${p.name} apologised ${n(p.sorry)} times.`],
    ['thanks', 'Most polite', p => `${p.name} said thanks ${n(p.thanks)} times.`],
  ];
  for (const [k, title, line] of feel) {
    const p = leader(L, k, 3);
    if (p) out.push({ id: k, title, who: p.name, line: line(p) });
  }

  // Questions
  const q = leader(L, 'questions', 5);
  if (q) out.push({ id: 'q', title: 'Asks the questions', who: q.name, line: `${q.name} asked ${n(q.questions)} questions.` });

  // Lurker (groups)
  if (L.length >= 4) {
    const lk = L[L.length - 1];
    out.push({ id: 'lurk', title: 'The quiet one', who: lk.name, line: `${lk.name} sent just ${n(lk.n)} messages. Reading everything, saying little.` });
  }

  // Calls
  if (s.calls.total >= 2) {
    const caller = leader(L, 'calls', 1);
    const mins = Math.round(s.calls.seconds / 60);
    out.push({ id: 'calls', title: 'Calls the most', who: caller?.name,
      line: `${caller ? caller.name + ' started ' + n(caller.calls) + ' of ' + n(s.calls.total) + ' calls' : n(s.calls.total) + ' calls'}${mins ? `, ${mins >= 120 ? (mins / 60).toFixed(1).replace(/\.0$/, '') + ' hours' : mins + ' minutes'} on the phone in all` : ''}.` });
  }

  // Media habits
  const subLead = (sub, min) => {
    const p = [...L].sort((a, b) => (b.subs[sub] || 0) - (a.subs[sub] || 0))[0];
    return p && (p.subs[sub] || 0) >= min ? p : null;
  };
  const vn = subLead('voice', 3);
  if (vn) out.push({ id: 'voice', title: 'Voice note person', who: vn.name, line: `${vn.name} sent ${n(vn.subs.voice)} voice notes.` });
  const ph = subLead('photo', 5);
  if (ph) out.push({ id: 'photo', title: 'Sends the photos', who: ph.name, line: `${ph.name} shared ${n(ph.subs.photo)} photos.` });
  const vo = subLead('viewonce', 2);
  if (vo) out.push({ id: 'viewonce', title: 'Likes view once', who: vo.name, line: `${vo.name} sent ${n(vo.subs.viewonce)} view-once photos or videos.` });

  // Slowest single reply
  const gh = L.filter(p => p.n >= 10).sort((a, b) => b.maxReply - a.maxReply)[0];
  if (gh && gh.maxReply >= 60 * 60e3) out.push({ id: 'ghost', title: 'Slowest reply', who: gh.name,
    line: `${gh.name} once took ${dur(gh.maxReply)} to answer in the middle of a conversation.` });

  // Trend
  if (s.trend && Math.abs(s.trend.change) >= 0.15) {
    const up = s.trend.change > 0;
    out.push({ id: 'trend', title: up ? 'Talking more lately' : 'Talking less lately',
      line: `${Math.round(Math.abs(s.trend.change) * 100)}% ${up ? 'more' : 'fewer'} messages a day in the last ${s.trend.days} days than before.` });
  }

  // Silence and streak
  if (s.longestGap.ms > 2 * DAY) out.push({ id: 'silence', title: 'Longest silence',
    line: `${dur(s.longestGap.ms)} of nothing from ${fmtDate(s.longestGap.from)}. ${s.longestGap.by} broke it.`, who: s.longestGap.by });
  if (s.streak.len >= 3) out.push({ id: 'streak', title: 'Longest streak',
    line: `${n(s.streak.len)} days in a row, from ${fmtDate(s.streak.from, false)} to ${fmtDate(s.streak.to)}.` });

  // A headline number for each verdict, and in two-person chats the counts behind it for a split bar.
  const sub = k => p => p.subs[k] || 0;
  const GET = { carry: p => p.n, starts: p => p.starts, last: p => p.lastWord, double: p => p.doubles,
    night: p => (p.n ? p.night / p.n : 0), laugh: p => p.laugh, love: p => p.love, sorry: p => p.sorry, thanks: p => p.thanks,
    q: p => p.questions, calls: p => p.calls, voice: sub('voice'), photo: sub('photo'), viewonce: sub('viewonce'), essay: p => p.avgWords };
  const by = name => L.find(p => p.name === name);
  for (const v of out) {
    const p = v.who && by(v.who);
    const share = (get) => { const t = L.reduce((x, q) => x + get(q), 0); return t ? pct(get(p) / t) : ''; };
    v.stat =
      v.id === 'reply' ? dur(p.replyMedian) :
      v.id === 'ghost' ? dur(p.maxReply) :
      v.id === 'silence' ? dur(s.longestGap.ms) :
      v.id === 'streak' ? `${n(s.streak.len)} days` :
      v.id === 'trend' ? `${s.trend.change > 0 ? '+' : '−'}${Math.round(Math.abs(s.trend.change) * 100)}%` :
      v.id === 'essay' ? `${(p.avgWords / Math.max(0.1, Math.min(...L.filter(q => q.n >= 10).map(q => q.avgWords)))).toFixed(1)}×` :
      v.id === 'night' ? pct(p.night / p.n) :
      v.id === 'lurk' ? n(p.n) :
      ['carry', 'starts', 'last'].includes(v.id) ? share(GET[v.id]) :
      p && GET[v.id] ? n(GET[v.id](p)) : '';
    if (duo && GET[v.id]) v.split = L.map(q => GET[v.id](q));
    // A short note that names who it is and adds context, without repeating the big number.
    const other = L.find(q => q !== p) || L[1];
    const slowest = [...L].filter(q => q.replyMedian != null && q.n >= 10).sort((x, y) => y.replyMedian - x.replyMedian)[0];
    const NOTE = {
      carry: () => duo ? `${p.name}, to ${other.name}'s ${pct(other.share)}` : `${p.name}. ${L[1].name} is next at ${pct(L[1].share)}`,
      starts: () => `${p.name}, ${n(p.starts)} of ${n(s.convs)} conversations`,
      reply: () => `${p.name}. ${slowest.name} takes ${dur(slowest.replyMedian)}`,
      last: () => `${p.name}, in ${n(p.lastWord)} conversations`,
      double: () => `${p.name} texted again with no reply`,
      essay: () => `${p.name}, ${p.avgWords.toFixed(1)} words a message`,
      night: () => `of ${p.name}'s messages, midnight to 5 am`,
      laugh: () => `${p.name}. Haha, lol and 😂 all count`,
      love: () => `${p.name}, loves and hearts`,
      sorry: () => `${p.name}, sorrys and my bads`,
      thanks: () => `${p.name}, thanks and thank yous`,
      q: () => `${p.name}, questions asked`,
      lurk: () => `${p.name}, messages in all`,
      calls: () => `${p.name}, of ${n(s.calls.total)} calls`,
      voice: () => `${p.name}, voice notes sent`,
      photo: () => `${p.name}, photos shared`,
      viewonce: () => `${p.name}, view-once photos and videos`,
      ghost: () => `${p.name}, in the middle of a conversation`,
      trend: () => `messages a day, last ${s.trend.days} days against before`,
      silence: () => `from ${fmtDate(s.longestGap.from)}. ${s.longestGap.by} broke it`,
      streak: () => `${fmtDate(s.streak.from, false)} to ${fmtDate(s.streak.to)}`,
    };
    v.note = NOTE[v.id] && (p || !v.who) ? NOTE[v.id]() : v.line;
  }
  return out;
}

// One sentence for the top of the report.
function lede(s) {
  const L = s.people;
  if (L.length < 2) return 'A chat with yourself.';
  if (L.length > 2) {
    const a = L[0];
    if (a.share > 0.4) return `${a.name} runs this group.`;
    return `${L.length} people, ${n(s.total)} messages.`;
  }
  const effort = effortSplit(s);
  const lead = effort[0] >= effort[1] ? L[0] : L[1];
  const big = Math.max(...effort);
  if (big < 56) return 'This one is pretty even.';
  if (big < 66) return `${lead.name} tries a little harder.`;
  return `${lead.name} is doing most of the work.`;
}

// Effort split for two people, from message share, starts and reply speed.
export function effortSplit(s) {
  const [a, b] = s.people;
  if (!b) return [100, 0];
  const msg = a.n / (a.n + b.n);
  const st = a.starts + b.starts ? a.starts / (a.starts + b.starts) : 0.5;
  const ra = a.replyMedian, rb = b.replyMedian;
  const sp = ra && rb ? rb / (ra + rb) : 0.5; // faster replier gets more effort
  const w = s.people[0].words + s.people[1].words ? a.words / (a.words + b.words) : 0.5;
  const x = Math.round((msg * 0.3 + st * 0.3 + sp * 0.2 + w * 0.2) * 100);
  return [x, 100 - x];
}
