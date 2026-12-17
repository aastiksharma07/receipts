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
  const msgs = chat.messages.filter(m => m.t >= from && m.t <= to);
  if (!msgs.length) return null;

  const people = new Map();
  const P = a => {
    let p = people.get(a);
    if (!p) {
      p = { name: a, n: 0, words: 0, chars: 0, emoji: 0, media: 0, deleted: 0, links: 0, questions: 0,
            night: 0, starts: 0, lastWord: 0, doubles: 0, replies: [], longest: 0,
            wordMap: new Map(), emojiMap: new Map(), monthMap: new Map(), laugh: 0, love: 0, sorry: 0, thanks: 0, hours: new Array(24).fill(0) };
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

    if (m.k === 'media') p.media++;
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
      convs++;
      p.starts++;
      if (prev) people.get(prev.a).lastWord++;
    } else if (prev.a !== m.a) {
      p.replies.push(m.t - prev.t);
    } else if (m.t - prev.t > DOUBLE) {
      p.doubles++;
    }
    if (prev && m.t - prev.t > longestGap.ms) longestGap = { ms: m.t - prev.t, from: prev.t, to: m.t, by: m.a };
    prev = m;
  }
  people.get(prev.a).lastWord++;

  const total = msgs.length;
  const list = [...people.values()].sort((a, b) => b.n - a.n);
  for (const p of list) {
    p.share = p.n / total;
    p.replyMedian = median(p.replies);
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

  const stats = {
    title: chat.title, source: chat.source, total, people: list, convs,
    first, last: lastT, spanDays, activeDays: days.size, perDay: total / spanDays,
    words: sum('words'), media: sum('media'), deleted: sum('deleted'), links: sum('links'), emoji: sum('emoji'),
    heat, months: monthArr, streak, busiest: busiest && { date: toDate(busiest[0]), n: busiest[1] },
    longestGap, topWords: top(words, 24), topEmoji: top(emojis, 12),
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

  // Silence and streak
  if (s.longestGap.ms > 2 * DAY) out.push({ id: 'silence', title: 'Longest silence',
    line: `${dur(s.longestGap.ms)} of nothing from ${fmtDate(s.longestGap.from)}. ${s.longestGap.by} broke it.`, who: s.longestGap.by });
  if (s.streak.len >= 3) out.push({ id: 'streak', title: 'Longest streak',
    line: `${n(s.streak.len)} days in a row, from ${fmtDate(s.streak.from, false)} to ${fmtDate(s.streak.to)}.` });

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
