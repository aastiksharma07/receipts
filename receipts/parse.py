"""Chat export parsers for WhatsApp, Telegram and Instagram / Messenger.

Every parser returns a chat dict, or None when the input isn't that format:

    {"title": str, "source": str, "messages": [message, ...]}   # sorted by time

and each message is

    {"t": int,     # local wall-clock time in ms, as written in the export (see times.py)
     "a": str,     # author
     "x": str,     # text ('' for anything that isn't typed text)
     "k": "text" | "media" | "deleted" | "call",
     "sub": ...,   # media only: photo, video, voice, sticker, gif, document,
                   #             contact, location, viewonce or other
     "video": bool, "missed": bool, "dur": int}   # calls only, dur in seconds
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from datetime import datetime

from .times import from_epoch, from_wall

LRM = re.compile("[\u200e\u200f\u202a-\u202e\u2066-\u2069]")


class ChatError(ValueError):
    """A file that can't be read as a chat. The message is safe to show to people."""


# ---------- WhatsApp (.txt, Android + iOS, any locale order) ----------

WA_LINE = re.compile(
    r"^\[?(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?"
    r"\s*([AaPp]\.?\s?[Mm]\.?)?\]?\s*(?:[-–~]\s*)?(.*)$"
)
WA_AUTHOR = re.compile(r"^([^:\n]{1,80}?):\s(.*)\Z", re.S)

WA_SYSTEM = (
    "end-to-end encrypted", "created group", "created this group", "changed the subject",
    "changed this group's", "changed the group", "security code", "joined using", "added you",
    "disappearing messages", "is a contact", "changed their phone number", "pinned a message",
    "deleted this group", "now an admin", "turned on", "turned off",
)
WA_MEDIA = re.compile(
    r"^(<media omitted>|<attached: .*>|.*\.(jpe?g|png|webp|gif|mp4|opus|mp3|m4a|pdf|vcf|docx?) \(file attached\)"
    r"|(image|video|audio|sticker|gif|document|contact card) omitted|.*document omitted|null)\Z",
    re.I,
)
WA_DELETED = re.compile(r"^(this message was deleted|you deleted this message|message deleted)\.?\Z", re.I)
# Placeholders WhatsApp writes in place of a message it could not export. Not real text.
WA_SKIP = re.compile(r"^(waiting for this message|this message can't be displayed|this message couldn't be|you can't see this message|null\Z)", re.I)

VIEW_ONCE = re.compile(
    r"^<?(you (received|sent) an? view[ -]once|view[ -]once (photo|video|message|voice message|audio|media)"
    r"|this (photo|video|message) (can only be|was) viewed once)"
)
CALL = re.compile(r"^(missed )?(group )?(voice|video) call(?:[.,]?\s*(?:(\d+)\s*(sec|min|hr|hour)s?)?(?:\s*(\d+)\s*(sec|min)s?)?)?")


def classify_whatsapp(low: str) -> dict | None:
    """Work out what kind of non-text message a lower-cased line is, or None for ordinary text."""
    # View-once photos and videos: desktop exports write a whole sentence instead of the media.
    # Any wording, with or without 'Learn more' after it or line breaks inside it.
    flat = re.sub(r"\s+", " ", low).strip()
    if VIEW_ONCE.search(flat) or (re.search(r"view[ -]once", flat) and "only open it on your phone" in flat):
        return {"k": "media", "sub": "viewonce"}

    call = CALL.match(low)
    if call and len(low) < 60:
        unit = lambda u: 3600 if u in ("hr", "hour") else 60 if u == "min" else 1
        dur = (int(call[4]) * unit(call[5]) if call[4] else 0) + (int(call[6]) * unit(call[7]) if call[6] else 0)
        missed = bool(call[1]) or bool(re.search(r"no answer|declined|tap to call back", low))
        return {"k": "call", "video": call[3] == "video", "missed": missed, "dur": dur}

    if re.match(r"location: https?://", low) or low.startswith("live location shared"):
        return {"k": "media", "sub": "location"}
    if not WA_MEDIA.search(low):
        return None
    if re.search(r"sticker|^stk-", low):
        sub = "sticker"
    elif re.search(r"image|photo|\.(jpe?g|png|webp)\b|-photo-", low):
        sub = "photo"
    elif re.search(r"video|\.mp4\b|-video-", low):
        sub = "video"
    elif re.search(r"audio|voice|ptt|\.(opus|mp3|m4a)\b|-audio-", low):
        sub = "voice"
    elif "gif" in low:
        sub = "gif"
    elif re.search(r"document|\.(pdf|docx?)\b", low):
        sub = "document"
    elif re.search(r"contact|\.vcf\b", low):
        sub = "contact"
    else:
        sub = "other"
    return {"k": "media", "sub": sub}


def parse_whatsapp(text: str, title: str = "WhatsApp chat") -> dict | None:
    lines = re.sub(r"\r\n?", "\n", text).replace("\u202f", " ").replace("\u00a0", " ").split("\n")
    raw = []
    cur = None
    for line in lines:
        m = WA_LINE.match(re.sub(r"^[\u200e\ufeff]+", "", line))
        if m:
            cur = {"d": (int(m[1]), int(m[2]), int(m[3])), "h": int(m[4]), "mi": int(m[5]),
                   "s": int(m[6] or 0), "ap": m[7], "rest": m[8]}
            raw.append(cur)
        elif cur is not None:
            cur["rest"] += "\n" + line
    if not raw:
        return None

    # Work out the date order: year-first, day-first or month-first.
    if any(r["d"][0] > 31 for r in raw):
        order = "ymd"
    elif any(r["d"][0] > 12 for r in raw):
        order = "dmy"
    elif any(r["d"][1] > 12 for r in raw):
        order = "mdy"
    else:
        order = _guess_by_monotonic(raw)

    messages = []
    for r in raw:
        a, b, c = r["d"]
        y, mo, d = (a, b, c) if order == "ymd" else (c, a, b) if order == "mdy" else (c, b, a)
        if y < 100:
            y += 2000
        h = r["h"]
        if r["ap"]:
            pm = "p" in r["ap"].lower()
            h = (12 if pm else 0) if h == 12 else h + 12 if pm else h
        try:
            t = from_wall(datetime(y, mo, d, h, r["mi"], r["s"]))
        except ValueError:
            continue

        am = WA_AUTHOR.match(r["rest"])
        if not am:
            continue  # a system line with no author
        author = re.sub(r"^~\s*", "", LRM.sub("", am[1])).strip()
        body = am[2]
        # iOS marks system lines and media with a leading LRM.
        marked = body.startswith("\u200e")
        body = LRM.sub("", body).strip()
        low = body.lower()
        if WA_SKIP.search(low):
            continue
        kind = classify_whatsapp(low)
        if kind:
            messages.append({"t": t, "a": author, "x": "", **kind})
            continue
        if WA_DELETED.search(low):
            messages.append({"t": t, "a": author, "x": "", "k": "deleted"})
            continue
        if marked and any(s in low for s in WA_SYSTEM):
            continue
        if low.startswith("messages and calls are end-to-end encrypted"):
            continue
        if re.fullmatch(r"<this message was edited>", body, re.I):
            continue
        body = re.sub(r"\s*<this message was edited>\Z", "", body, flags=re.I)
        messages.append({"t": t, "a": author, "x": body, "k": "text"})
    return _finish({"title": title, "source": "WhatsApp", "messages": messages})


def _guess_by_monotonic(raw: list) -> str:
    """If no field ever goes past 12, pick the order that keeps dates moving forward."""
    def score(order: str) -> int:
        back, prev = 0, 0
        for r in raw:
            a, b, c = r["d"]
            key = c * 372 + (a - 1) * 31 + b if order == "mdy" else c * 372 + (b - 1) * 31 + a
            back += key < prev
            prev = key
        return back
    return "mdy" if score("mdy") < score("dmy") else "dmy"


# ---------- Telegram (result.json from Telegram Desktop) ----------

TG_SUB = {"voice_message": "voice", "audio_file": "voice", "video_message": "video",
          "video_file": "video", "sticker": "sticker", "animation": "gif"}


def _tg_time(m: dict) -> int | None:
    # 'date' is the exporting computer's local time, which is what we want.
    if isinstance(m.get("date"), str):
        try:
            return from_wall(datetime.fromisoformat(m["date"]))
        except ValueError:
            pass
    if m.get("date_unixtime"):
        return from_epoch(int(m["date_unixtime"]) * 1000)
    return None


def parse_telegram(data: dict) -> dict | None:
    chat = data if data.get("messages") is not None else ((data.get("chats") or {}).get("list") or [None])[0]
    if not chat or not isinstance(chat.get("messages"), list):
        return None

    def flat(v) -> str:
        if isinstance(v, str):
            return v
        if isinstance(v, list):
            return "".join(flat(x) for x in v)
        return (v or {}).get("text", "") if isinstance(v, dict) else ""

    messages = []
    for m in chat["messages"]:
        t = _tg_time(m)
        if m.get("type") == "service" and m.get("action") == "phone_call" and m.get("actor"):
            messages.append({"t": t, "a": m["actor"], "x": "", "k": "call", "video": False,
                             "missed": m.get("discard_reason") in ("missed", "busy"),
                             "dur": m.get("duration_seconds") or 0})
            continue
        if m.get("type") != "message" or not m.get("from"):
            continue
        x = flat(m.get("text")).strip()
        media = m.get("media_type") or m.get("photo") or m.get("file") or m.get("sticker_emoji")
        if media and not x:
            sub = "photo" if m.get("photo") else TG_SUB.get(m.get("media_type")) or ("document" if m.get("file") else "other")
            messages.append({"t": t, "a": m["from"], "x": "", "k": "media", "sub": sub})
        else:
            messages.append({"t": t, "a": m["from"], "x": x, "k": "text"})
    return _finish({"title": chat.get("name") or "Telegram chat", "source": "Telegram", "messages": messages})


# ---------- Instagram / Messenger (message_N.json from Meta) ----------

def un_mojibake(s: str) -> str:
    """Meta writes UTF-8 bytes as if each were a Latin-1 character. Undo that."""
    return bytes(ord(ch) & 255 for ch in s).decode("utf-8", "replace")


def parse_meta(jsons) -> dict | None:
    items = jsons if isinstance(jsons, list) else [jsons]
    if not all(isinstance(j, dict) and isinstance(j.get("messages"), list)
               and all(isinstance(m, dict) and "sender_name" in m for m in j["messages"]) for j in items):
        return None
    messages = []
    for j in items:
        for m in j["messages"]:
            media = m.get("photos") or m.get("videos") or m.get("audio_files") or m.get("gifs") or m.get("sticker") or m.get("files")
            x = un_mojibake(m["content"]) if m.get("content") else ""
            a = un_mojibake(m["sender_name"])
            t = from_epoch(m.get("timestamp_ms"))
            if re.fullmatch(r"liked a message|reacted .* to your message", x, re.I):
                continue
            if "call_duration" in m:
                messages.append({"t": t, "a": a, "x": "", "k": "call", "video": bool(re.search("video", x, re.I)),
                                 "missed": not m["call_duration"], "dur": m["call_duration"] or 0})
                continue
            if m.get("is_unsent"):
                messages.append({"t": t, "a": a, "x": "", "k": "deleted"})
                continue
            if media and not m.get("content"):
                sub = ("photo" if m.get("photos") else "video" if m.get("videos") else "voice" if m.get("audio_files")
                       else "gif" if m.get("gifs") else "sticker" if m.get("sticker") else "document")
                messages.append({"t": t, "a": a, "x": "", "k": "media", "sub": sub})
                continue
            messages.append({"t": t, "a": a, "x": x, "k": "text"})
    title = un_mojibake(items[0].get("title") or "Instagram chat")
    return _finish({"title": title, "source": "Instagram / Messenger", "messages": messages})


# ---------- Entry point ----------

def _decode(data: bytes) -> str:
    return data.decode("utf-8", "replace").lstrip("\ufeff")


def parse_files(files: list[dict]) -> dict:
    """Read one or more exported files.

    files: [{"name": str, "data": bytes}] or [{"name": str, "text": str}]. Zips are spotted by
    their first bytes, not their name, because Android often drops the extension.
    Raises ChatError with a readable message when nothing can be read.
    """
    texts = []
    for f in files:
        data = f.get("data")
        if data is not None and data[:4] == b"PK\x03\x04":
            try:
                z = zipfile.ZipFile(io.BytesIO(data))
            except zipfile.BadZipFile as e:
                raise ChatError("That zip file is damaged.") from e
            names = z.namelist()
            txt = next((n for n in names if re.search(r"(^|/)(_chat|.*chat.*)\.txt$", n, re.I)), None) \
                or next((n for n in names if re.search(r"\.txt$", n, re.I)), None)
            jsons = [n for n in names if re.search(r"message_\d+\.json$|result\.json$", n, re.I)]
            if txt:
                # iPhone zips call the chat _chat.txt; the zip's own name carries the contact.
                name = re.sub(r"\.zip$", "", f["name"], flags=re.I) + ".txt" if re.search(r"(^|/)_chat\.txt$", txt, re.I) else txt
                texts.append({"name": name, "text": _decode(z.read(txt))})
            for n in jsons:
                texts.append({"name": n, "text": _decode(z.read(n))})
            if not txt and not jsons:
                raise ChatError("No chat file found inside that zip.")
        else:
            texts.append({"name": f["name"], "text": f["text"] if data is None else _decode(data)})

    parsed_json = []
    for f in texts:
        s = f["text"].lstrip().lstrip("\ufeff")
        if re.search(r"^%PDF|^\ufffd\ufffd|\x00", s[:64]):
            raise ChatError(f"{f['name']} isn't a text chat export. Pick the .txt, .zip or .json file.")
        # iPhone WhatsApp lines start with "[", so a leading bracket alone doesn't mean JSON.
        if s.startswith(("{", "[")):
            try:
                parsed_json.append(json.loads(s))
                continue
            except ValueError:
                pass  # not JSON: try it as a WhatsApp text export
        title = re.sub(r"^.*/", "", f["name"])
        title = re.sub(r"\.txt$", "", title, flags=re.I)
        title = re.sub(r"\s*\(\d+\)$|\s+\d+$", "", title, count=1)
        title = re.sub(r"^WhatsApp Chat (with |- )", "", title, flags=re.I)
        title = re.sub(r"^_chat$", "WhatsApp chat", title)
        chat = parse_whatsapp(f["text"], title)
        if chat:
            return chat
        if re.search(r"\.json$", f["name"], re.I):
            raise ChatError(f"{f['name']} is not valid JSON.")

    if parsed_json:
        def looks_telegram(j) -> bool:
            if not isinstance(j, dict):
                return False
            first = (j.get("messages") or [None])[0]
            return bool(j.get("chats")) or (isinstance(first, dict) and ("date" in first or "date_unixtime" in first))
        tg = next((j for j in parsed_json if looks_telegram(j)), None)
        if tg:
            chat = parse_telegram(tg)
            if chat:
                return chat
        chat = parse_meta(parsed_json)
        if chat:
            return chat
    raise ChatError("That file doesn't look like a chat export we can read.")


def _finish(chat: dict) -> dict | None:
    chat["messages"] = sorted((m for m in chat["messages"] if isinstance(m.get("t"), int) and m.get("a")), key=lambda m: m["t"])
    return chat if chat["messages"] else None
