import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { parseWhatsApp, parseFiles } from '../js/parse.js';
import { analyse, effortSplit } from '../js/stats.js';
import { makeSample } from '../js/sample.js';

const local = (...a) => new Date(...a).getTime();

test('WhatsApp Android, day-first, 24-hour', () => {
  const c = parseWhatsApp([
    '31/12/2023, 21:41 - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.',
    '31/12/2023, 21:41 - Asha: hello',
    'a second line',
    '01/01/2024, 00:02 - Ravi: <Media omitted>',
    '01/01/2024, 00:03 - Ravi: This message was deleted',
    '01/01/2024, 00:04 - Ravi: time: 10pm works',
  ].join('\n'));
  assert.equal(c.messages.length, 4);
  assert.deepEqual(c.messages.map(m => m.k), ['text', 'media', 'deleted', 'text']);
  assert.equal(c.messages[0].x, 'hello\na second line');
  assert.equal(c.messages[0].t, local(2023, 11, 31, 21, 41));
  assert.equal(c.messages[3].x, 'time: 10pm works');
});

test('WhatsApp iPhone, brackets, seconds, LRM marks', () => {
  const c = parseWhatsApp([
    '[31/12/23, 9:41:05\u202fPM] Asha: \u200eMessages and calls are end-to-end encrypted.',
    '[31/12/23, 9:41:06\u202fPM] Asha: hi',
    '\u200e[1/1/24, 12:02:00\u202fAM] Ravi: \u200eimage omitted',
    '[1/1/24, 12:03:00 AM] ~\u202fRavi: happy new year 🎉',
  ].join('\n'));
  assert.equal(c.messages.length, 3);
  assert.equal(c.messages[1].k, 'media');
  assert.equal(c.messages[1].t, local(2024, 0, 1, 0, 2));
  assert.equal(c.messages[2].a, 'Ravi');
});

test('iPhone .txt export opened as a file is not mistaken for JSON', async () => {
  // Starts with "[" like JSON, has CRLF endings, LRM marks and a bidi-wrapped phone number.
  const text = [
    '[28/06/26, 6:25:42\u202fPM] Asha Rao: Hello',
    '[28/06/26, 6:25:47\u202fPM] Asha Rao: Is the room free?',
    'Second line of the same message',
    '[28/06/26, 6:28:19\u202fPM] \u202a+91 90000 00000\u202c: \u200eLocation: https://maps.example.com/?q=1,2',
    '\u200e[28/06/26, 6:28:20\u202fPM] \u202a+91 90000 00000\u202c: \u200eimage omitted',
    '[28/06/26, 9:54:45\u202fPM] \u202a+91 90000 00000\u202c: No timings',
  ].join('\r\n');
  const c = await parseFiles([{ name: '_chat 2.txt', text }]);
  assert.equal(c.title, 'WhatsApp chat');
  assert.equal(c.messages.length, 5);
  assert.deepEqual([...new Set(c.messages.map(m => m.a))], ['Asha Rao', '+91 90000 00000']);
  assert.equal(c.messages[1].x, 'Is the room free?\nSecond line of the same message');
  assert.equal(c.messages[3].k, 'media');
});

test('A broken .json file still says it is not valid JSON', async () => {
  await assert.rejects(parseFiles([{ name: 'result.json', text: '{"messages": [' }]), /not valid JSON/);
});

test('View-once messages, calls and placeholders are not counted as typed text', async () => {
  const text = [
    '[01/07/26, 9:00:00 PM] Asha: hi',
    '[01/07/26, 9:00:05 PM] Ravi: \u200eYou received a view once message. For added privacy, you can only open it on your phone.',
    '[01/07/26, 9:00:06 PM] Ravi: \u200eview once photo omitted',
    '[01/07/26, 9:00:07 PM] Asha: did you see that view once?',
    '[01/07/26, 9:01:00 PM] Asha: \u200eMissed voice call',
    '[01/07/26, 9:05:00 PM] Ravi: \u200eVideo call, \u200e1 hr 5 min',
    '[01/07/26, 9:06:00 PM] Asha: Waiting for this message. This may take a while.',
    '[01/07/26, 9:07:00 PM] Ravi: \u200eaudio omitted',
    '[01/07/26, 9:07:30 PM] Ravi: \u200esticker omitted',
  ].join('\n');
  const c = await parseFiles([{ name: '_chat.txt', text }]);
  assert.deepEqual(c.messages.map(m => m.k + (m.sub ? ':' + m.sub : '')),
    ['text', 'media:viewonce', 'media:viewonce', 'text', 'call', 'call', 'media:voice', 'media:sticker']);
  const calls = c.messages.filter(m => m.k === 'call');
  assert.deepEqual(calls.map(m => [m.missed, m.video, m.dur]), [[true, false, 0], [false, true, 3900]]);
});

test('Telegram calls and voice notes', async () => {
  const json = { name: 'x', messages: [
    { type: 'service', date_unixtime: '1704103200', actor: 'Asha', action: 'phone_call', duration_seconds: 125 },
    { type: 'message', date_unixtime: '1704103260', from: 'Ravi', text: '', media_type: 'voice_message', file: 'a.ogg' },
  ] };
  const c = await parseFiles([{ name: 'result.json', text: JSON.stringify(json) }]);
  assert.equal(c.messages[0].k, 'call');
  assert.equal(c.messages[0].dur, 125);
  assert.equal(c.messages[1].sub, 'voice');
});

test('WhatsApp US month-first with 12-hour clock', () => {
  const c = parseWhatsApp('12/31/23, 9:41 PM - Sam: hi\n1/2/24, 10:00 AM - Jo: yo');
  assert.equal(c.messages[0].t, local(2023, 11, 31, 21, 41));
  assert.equal(c.messages[1].t, local(2024, 0, 2, 10, 0));
});

test('Ambiguous dates fall back to the order that moves forward in time', () => {
  // Read day-first this goes 3 Jan, 1 Feb, 2 Mar. Month-first it jumps around.
  const c = parseWhatsApp('03/01/24, 10:00 - A: a\n01/02/24, 10:00 - B: b\n02/03/24, 10:00 - A: c');
  assert.equal(new Date(c.messages[0].t).getMonth(), 0);
  assert.equal(new Date(c.messages[2].t).getMonth(), 2);
});

test('Telegram result.json', async () => {
  const json = {
    name: 'Book club', type: 'private_group',
    messages: [
      { type: 'service', date: '2024-01-01T10:00:00', actor: 'Asha', action: 'create_group' },
      { type: 'message', date: '2024-01-01T10:01:00', date_unixtime: '1704103260', from: 'Asha', text: 'hi ' },
      { type: 'message', date: '2024-01-01T10:02:00', date_unixtime: '1704103320', from: 'Ravi', text: ['see ', { type: 'link', text: 'https://x.y' }] },
      { type: 'message', date: '2024-01-01T10:03:00', date_unixtime: '1704103380', from: 'Ravi', text: '', media_type: 'sticker', sticker_emoji: '👍' },
    ],
  };
  const c = await parseFiles([{ name: 'result.json', text: JSON.stringify(json) }]);
  assert.equal(c.source, 'Telegram');
  assert.equal(c.title, 'Book club');
  assert.equal(c.messages.length, 3);
  assert.equal(c.messages[1].x, 'see https://x.y');
  assert.equal(c.messages[2].k, 'media');
});

test('Instagram JSON with Meta mojibake, several files merged', async () => {
  const moj = s => String.fromCharCode(...new TextEncoder().encode(s));
  const f1 = { participants: [{ name: 'Asha' }, { name: 'Ravi' }], title: 'Ravi', messages: [
    { sender_name: 'Ravi', timestamp_ms: 3000, content: moj('ok 😂') },
    { sender_name: 'Asha', timestamp_ms: 2000, photos: [{ uri: 'x.jpg' }] },
  ] };
  const f2 = { participants: f1.participants, title: 'Ravi', messages: [
    { sender_name: moj('Asha'), timestamp_ms: 1000, content: moj('namaste 🙏') },
    { sender_name: 'Asha', timestamp_ms: 1500, content: 'Liked a message' },
  ] };
  const c = await parseFiles([{ name: 'message_1.json', text: JSON.stringify(f1) }, { name: 'message_2.json', text: JSON.stringify(f2) }]);
  assert.deepEqual(c.messages.map(m => m.x), ['namaste 🙏', '', 'ok 😂']);
  assert.equal(c.messages[1].k, 'media');
});

test('Reads a WhatsApp zip using the browser-native inflater', async () => {
  const text = '31/12/2023, 21:41 - Asha: hello\n31/12/2023, 21:45 - Ravi: hi';
  const buf = zip([{ name: '_chat.txt', data: Buffer.from(text) }, { name: 'IMG-1.jpg', data: Buffer.alloc(10) }]);
  const c = await parseFiles([{ name: 'WhatsApp Chat - Asha.zip', buffer: buf }]);
  assert.equal(c.messages.length, 2);
  assert.equal(c.title, 'Asha');
});

test('Reads a zip whose name has no extension', async () => {
  const buf = zip([{ name: 'WhatsApp Chat with Asha.txt', data: Buffer.from('31/12/2023, 21:41 - Asha: hello') }]);
  const c = await parseFiles([{ name: 'WhatsApp Chat with Asha', buffer: buf }]);
  assert.equal(c.messages[0].a, 'Asha');
});

test('Rejects files that are not chats', async () => {
  await assert.rejects(parseFiles([{ name: 'notes.txt', text: 'just some notes\nnothing here' }]), /doesn't look like a chat/);
});

test('Stats and verdicts on the sample chat', () => {
  const s = analyse(parseWhatsApp(makeSample(new Date(2026, 0, 1)), 'Kabir'));
  assert.equal(s.people.length, 2);
  assert.equal(s.people[0].name, 'Meera');
  assert.ok(s.total > 5000);
  assert.ok(s.longestGap.ms >= 10 * 86400e3, 'the planted silence is found');
  const e = effortSplit(s);
  assert.equal(e[0] + e[1], 100);
  const ids = s.verdicts.map(v => v.id);
  for (const id of ['carry', 'starts', 'reply', 'night', 'silence', 'streak']) assert.ok(ids.includes(id), id);
  assert.equal(s.verdicts.find(v => v.id === 'night').who, 'Kabir');
  assert.equal(s.heat.flat().reduce((a, b) => a + b), s.total);
});

test('Reply time and double texts', () => {
  const m = (min, a, x = 'hey') => `01/01/2024, ${String(10 + Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')} - ${a}: ${x}`;
  const s = analyse(parseWhatsApp([m(0, 'A'), m(5, 'B'), m(6, 'A'), m(40, 'A'), m(50, 'B')].join('\n')));
  const A = s.people.find(p => p.name === 'A'), B = s.people.find(p => p.name === 'B');
  assert.equal(B.replyMedian, 7.5 * 60e3);
  assert.equal(A.doubles, 1);
  assert.equal(A.starts, 1);
  assert.equal(B.lastWord, 1);
});

// Minimal zip writer for the test.
function zip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const comp = deflateRawSync(f.data), name = Buffer.from(f.name), crc = crc32(f.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26);
    parts.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const b = Buffer.concat([...parts, cd, end]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

test('Per-person monthly counts add up to the month totals', () => {
  const s = analyse(parseWhatsApp(makeSample(new Date(2026, 0, 1))));
  s.months.forEach((m, i) => assert.equal(s.people.reduce((t, p) => t + p.months[i], 0), m.n));
});

test('Calls are kept out of message counts and reported on their own', () => {
  const lines = [
    '[01/07/26, 9:00:00 PM] Asha: hi',
    '[01/07/26, 9:01:00 PM] Asha: \u200eVoice call, \u200e12 min',
    '[01/07/26, 9:30:00 PM] Ravi: \u200eMissed voice call',
    '[01/07/26, 9:31:00 PM] Ravi: hey',
  ].join('\n');
  const s = analyse(parseWhatsApp(lines));
  assert.equal(s.total, 2);
  assert.equal(s.calls.total, 2);
  assert.equal(s.calls.missed, 1);
  assert.equal(s.calls.seconds, 720);
  assert.deepEqual([s.calls.voice, s.calls.video, s.calls.voiceSeconds, s.calls.videoSeconds], [2, 0, 720, 0]);
});

test('Activity series covers every message and picks a sensible unit', () => {
  const s = analyse(parseWhatsApp(makeSample(new Date(2026, 0, 1))));
  assert.equal(s.series.unit, 'week');
  assert.equal(s.series.points.reduce((t, p) => t + p.n, 0), s.total);
  assert.equal(s.replyBuckets.length, 5);
  assert.equal(s.weekdays.reduce((a, b) => a + b), s.total);
});

test('Every form of the view-once notice counts as a photo or video, never as text', async () => {
  const forms = [
    'You received a view once message. For added privacy, you can only open it on your phone.',
    'You received a view once message. For added privacy, you can only open it on your phone. Learn more',
    'You received a view once message. For added privacy, you can only open it on your phone.\nLearn more',
    '\u200eYou received a view once message.  For added privacy,  you can only open it on your phone.',
    'You sent a view once message. For added privacy, you can only open it on your phone.',
    'View once photo omitted', 'view once video omitted', '<View once photo omitted>', 'View-once message',
  ];
  const text = forms.map((f, i) => `[01/07/26, 9:0${i}:00 PM] Ravi: ${f}`).join('\n') + '\n[01/07/26, 9:30:00 PM] Asha: i only open view once on my phone lol';
  const c = await parseFiles([{ name: '_chat.txt', text }]);
  assert.equal(c.messages.length, forms.length + 1);
  for (const m of c.messages.slice(0, -1)) assert.deepEqual([m.k, m.sub, m.x], ['media', 'viewonce', '']);
  assert.equal(c.messages.at(-1).k, 'text');
  const s = analyse(c);
  assert.equal(s.words, 9); // only Asha's real sentence counts as words
});
