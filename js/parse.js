// Chat export parsers. Everything runs in the browser (or Node for tests).
// Output: { title, source, messages: [{ t, a, x, k }] } sorted by time.
//   t = epoch ms, a = author, x = text, k = 'text' | 'media' | 'deleted' | 'call'
//   media also has sub: 'photo' | 'video' | 'voice' | 'sticker' | 'gif' | 'document' | 'contact' | 'location' | 'viewonce' | 'other'
//   calls have video (bool), missed (bool) and dur (seconds)

const LRM = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/* ---------- WhatsApp (.txt, Android + iOS, any locale order) ---------- */

const WA_LINE =
  /^\[?(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?\]?\s*(?:[-–~]\s*)?(.*)$/;

const WA_SYSTEM = [
  'end-to-end encrypted', 'created group', 'created this group', 'changed the subject',
  "changed this group's", 'changed the group', 'security code', 'joined using', 'added you',
  'disappearing messages', 'is a contact', 'changed their phone number', 'pinned a message',
  'deleted this group', 'now an admin', 'turned on', 'turned off',
];
const WA_MEDIA = /^(<media omitted>|<attached: .*>|.*\.(jpe?g|png|webp|gif|mp4|opus|mp3|m4a|pdf|vcf|docx?) \(file attached\)|(image|video|audio|sticker|gif|document|contact card) omitted|.*document omitted|null)$/i;
const WA_DELETED = /^(this message was deleted|you deleted this message|message deleted)\.?$/i;
// Placeholders WhatsApp writes in place of a message it could not export. Not real text.
const WA_SKIP = /^(waiting for this message|this message can't be displayed|this message couldn't be|you can't see this message|null$)/i;

// Work out what kind of non-text message a line is, or null if it is ordinary text.
export function classifyWhatsApp(low) {
  // View-once photos and videos: desktop exports write a whole sentence instead of the media.
  // Any wording, with or without 'Learn more' after it or line breaks inside it.
  const flat = low.replace(/\s+/g, ' ').trim();
  if (/^<?(you (received|sent) an? view[ -]once|view[ -]once (photo|video|message|voice message|audio|media)|this (photo|video|message) (can only be|was) viewed once)/.test(flat) ||
      (/view[ -]once/.test(flat) && /only open it on your phone/.test(flat))) return { k: 'media', sub: 'viewonce' };
  const call = /^(missed )?(group )?(voice|video) call(?:[.,]?\s*(?:(\d+)\s*(sec|min|hr|hour)s?)?(?:\s*(\d+)\s*(sec|min)s?)?)?/.exec(low);
  if (call && low.length < 60) {
    const unit = u => (u === 'hr' || u === 'hour' ? 3600 : u === 'min' ? 60 : 1);
    const dur = (call[4] ? +call[4] * unit(call[5]) : 0) + (call[6] ? +call[6] * unit(call[7]) : 0);
    return { k: 'call', video: call[3] === 'video', missed: !!call[1] || /no answer|declined|tap to call back/.test(low), dur };
  }
  if (/^location: https?:\/\//.test(low) || /^live location shared/.test(low)) return { k: 'media', sub: 'location' };
  if (!WA_MEDIA.test(low)) return null;
  const sub =
    /sticker|^stk-/.test(low) ? 'sticker' :
    /image|photo|\.(jpe?g|png|webp)\b|-photo-/.test(low) ? 'photo' :
    /video|\.mp4\b|-video-/.test(low) ? 'video' :
    /audio|voice|ptt|\.(opus|mp3|m4a)\b|-audio-/.test(low) ? 'voice' :
    /gif/.test(low) ? 'gif' :
    /document|\.(pdf|docx?)\b/.test(low) ? 'document' :
    /contact|\.vcf\b/.test(low) ? 'contact' : 'other';
  return { k: 'media', sub };
}

export function parseWhatsApp(text, title = 'WhatsApp chat') {
  const lines = text.replace(/\r\n?/g, '\n').replace(/[\u202f\u00a0]/g, ' ').split('\n');
  const raw = [];
  let cur = null;
  for (const line of lines) {
    const m = WA_LINE.exec(line.replace(/^[\u200e\ufeff]+/, ''));
    if (m) {
      cur = { d: [+m[1], +m[2], +m[3]], h: +m[4], mi: +m[5], s: +(m[6] || 0), ap: m[7], rest: m[8] };
      raw.push(cur);
    } else if (cur) {
      cur.rest += '\n' + line;
    }
  }
  if (!raw.length) return null;

  // Work out the date order: year-first, day-first or month-first.
  let order;
  if (raw.some(r => r.d[0] > 31)) order = 'ymd';
  else if (raw.some(r => r.d[0] > 12)) order = 'dmy';
  else if (raw.some(r => r.d[1] > 12)) order = 'mdy';
  else order = guessByMonotonic(raw);

  const messages = [];
  for (const r of raw) {
    let [a, b, c] = r.d;
    let y, mo, d;
    if (order === 'ymd') [y, mo, d] = [a, b, c];
    else if (order === 'mdy') [mo, d, y] = [a, b, c];
    else [d, mo, y] = [a, b, c];
    if (y < 100) y += 2000;
    let h = r.h;
    if (r.ap) {
      const pm = /p/i.test(r.ap);
      if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12;
    }
    const t = new Date(y, mo - 1, d, h, r.mi, r.s).getTime();
    if (Number.isNaN(t)) continue;

    const am = /^([^:\n]{1,80}?):\s([\s\S]*)$/.exec(r.rest);
    if (!am) continue; // system line with no author
    const author = am[1].replace(LRM, '').replace(/^~\s*/, '').trim();
    let body = am[2];
    // iOS marks system lines and media with a leading LRM.
    const marked = /^\u200e/.test(body);
    body = body.replace(LRM, '').trim();
    const low = body.toLowerCase();
    if (WA_SKIP.test(low)) continue;
    const kind = classifyWhatsApp(low);
    if (kind) { messages.push({ t, a: author, x: '', ...kind }); continue; }
    if (WA_DELETED.test(low)) { messages.push({ t, a: author, x: '', k: 'deleted' }); continue; }
    if (marked && WA_SYSTEM.some(s => low.includes(s))) continue;
    if (/^messages and calls are end-to-end encrypted/.test(low)) continue;
    if (/^<this message was edited>$/i.test(body)) continue;
    body = body.replace(/\s*<this message was edited>$/i, '');
    messages.push({ t, a: author, x: body, k: 'text' });
  }
  return finish({ title, source: 'WhatsApp', messages });
}

// If no field ever exceeds 12, pick the order that keeps dates moving forward.
function guessByMonotonic(raw) {
  const score = ord => {
    let back = 0, prev = 0;
    for (const r of raw) {
      const [a, b, c] = r.d;
      const t = ord === 'mdy' ? new Date(c, a - 1, b).getTime() : new Date(c, b - 1, a).getTime();
      if (t < prev) back++;
      prev = t;
    }
    return back;
  };
  return score('mdy') < score('dmy') ? 'mdy' : 'dmy';
}

/* ---------- Telegram (result.json from Telegram Desktop) ---------- */

export function parseTelegram(json) {
  const chat = json.messages ? json : (json.chats?.list || [])[0];
  if (!chat?.messages) return null;
  const flat = v => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(flat).join('') : v?.text ?? '');
  const messages = [];
  const TG_SUB = { voice_message: 'voice', audio_file: 'voice', video_message: 'video', video_file: 'video', sticker: 'sticker', animation: 'gif' };
  for (const m of chat.messages) {
    const t = m.date_unixtime ? +m.date_unixtime * 1000 : Date.parse(m.date);
    if (m.type === 'service' && m.action === 'phone_call' && m.actor) {
      messages.push({ t, a: m.actor, x: '', k: 'call', video: false, missed: m.discard_reason === 'missed' || m.discard_reason === 'busy', dur: m.duration_seconds || 0 });
      continue;
    }
    if (m.type !== 'message' || !m.from) continue;
    const x = flat(m.text).trim();
    const media = m.media_type || m.photo || m.file || m.sticker_emoji;
    if (media && !x) {
      messages.push({ t, a: m.from, x: '', k: 'media', sub: m.photo ? 'photo' : TG_SUB[m.media_type] || (m.file ? 'document' : 'other') });
    } else messages.push({ t, a: m.from, x, k: 'text' });
  }
  return finish({ title: chat.name || 'Telegram chat', source: 'Telegram', messages });
}

/* ---------- Instagram / Messenger (message_N.json from Meta) ---------- */

const unMojibake = s => {
  try { return new TextDecoder().decode(Uint8Array.from(s, ch => ch.charCodeAt(0) & 255)); }
  catch { return s; }
};

export function parseMeta(jsons) {
  const list = Array.isArray(jsons) ? jsons : [jsons];
  if (!list.every(j => Array.isArray(j?.messages) && j.messages.every(m => 'sender_name' in m))) return null;
  const messages = [];
  for (const j of list) {
    for (const m of j.messages) {
      const media = m.photos || m.videos || m.audio_files || m.gifs || m.sticker || m.files;
      let x = m.content ? unMojibake(m.content) : '';
      const a = unMojibake(m.sender_name);
      if (/^(liked a message|reacted .* to your message)$/i.test(x)) continue;
      if ('call_duration' in m) {
        messages.push({ t: m.timestamp_ms, a, x: '', k: 'call', video: /video/i.test(x), missed: !m.call_duration, dur: m.call_duration || 0 });
        continue;
      }
      if (m.is_unsent) { messages.push({ t: m.timestamp_ms, a, x: '', k: 'deleted' }); continue; }
      if (media && !m.content) {
        const sub = m.photos ? 'photo' : m.videos ? 'video' : m.audio_files ? 'voice' : m.gifs ? 'gif' : m.sticker ? 'sticker' : 'document';
        messages.push({ t: m.timestamp_ms, a, x: '', k: 'media', sub });
        continue;
      }
      messages.push({ t: m.timestamp_ms, a, x, k: 'text' });
    }
  }
  const title = unMojibake(list[0].title || 'Instagram chat');
  const source = 'Instagram / Messenger';
  return finish({ title, source, messages });
}

/* ---------- Zip (WhatsApp "Export chat" with or without media) ---------- */

export async function unzip(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const entries = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    entries.push({ name, method, csize, off });
    p += 46 + nlen + xlen + clen;
  }
  const read = async e => {
    const lnl = v.getUint16(e.off + 26, true), lxl = v.getUint16(e.off + 28, true);
    const data = new Uint8Array(buf, e.off + 30 + lnl + lxl, e.csize);
    if (e.method === 0) return data;
    if (e.method !== 8) throw new Error('unsupported zip compression');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  return { entries, read };
}

/* ---------- Entry point ---------- */

// files: array of { name, text?, buffer? }
export async function parseFiles(files) {
  const texts = [];
  for (const f of files) {
    if (f.buffer) {
      const z = await unzip(f.buffer);
      const txt = z.entries.find(e => /(^|\/)(_chat|.*chat.*)\.txt$/i.test(e.name)) || z.entries.find(e => /\.txt$/i.test(e.name));
      const json = z.entries.filter(e => /message_\d+\.json$|result\.json$/i.test(e.name));
      // iPhone zips call the chat _chat.txt; the zip's own name carries the contact.
      const name = /(^|\/)_chat\.txt$/i.test(txt?.name || '') ? f.name.replace(/\.zip$/i, '') + '.txt' : txt?.name;
      if (txt) texts.push({ name, text: new TextDecoder().decode(await z.read(txt)) });
      for (const e of json) texts.push({ name: e.name, text: new TextDecoder().decode(await z.read(e)) });
      if (!txt && !json.length) throw new Error('No chat file found inside that zip.');
    } else {
      texts.push({ name: f.name, text: f.text });
    }
  }

  const jsons = [];
  for (const f of texts) {
    const s = f.text.trimStart();
    if (/^%PDF|^\uFFFD\uFFFD|\u0000/.test(s.slice(0, 64))) throw new Error(`${f.name} isn't a text chat export. Pick the .txt, .zip or .json file.`);
    // iPhone WhatsApp lines start with "[", so a leading bracket alone doesn't mean JSON.
    if (s.startsWith('{') || s.startsWith('[')) {
      try { jsons.push(JSON.parse(s)); continue; } catch { /* not JSON: try it as a WhatsApp text export */ }
    }
    const title = f.name.replace(/^.*\//, '').replace(/\.txt$/i, '').replace(/\s*\(\d+\)$|\s+\d+$/, '')
      .replace(/^WhatsApp Chat (with |- )/i, '').replace(/^_chat$/, 'WhatsApp chat');
    const r = parseWhatsApp(f.text, title);
    if (r) return r;
    if (/\.json$/i.test(f.name)) throw new Error(`${f.name} is not valid JSON.`);
  }
  if (jsons.length) {
    const tg = jsons.find(j => j.chats || (j.messages?.[0] && ('date' in j.messages[0] || 'date_unixtime' in j.messages[0])));
    if (tg) { const r = parseTelegram(tg); if (r) return r; }
    const meta = parseMeta(jsons);
    if (meta) return meta;
  }
  throw new Error("That file doesn't look like a chat export we can read.");
}

function finish(chat) {
  chat.messages = chat.messages.filter(m => Number.isFinite(m.t) && m.a).sort((p, q) => p.t - q.t);
  return chat.messages.length ? chat : null;
}
