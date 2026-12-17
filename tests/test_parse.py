"""Parsing: every export format, the odd ones, and files that aren't chats."""

import io
import json
import zipfile
from datetime import datetime

import pytest

from receipts import ChatError, parse_files, parse_whatsapp
from receipts.times import from_wall, to_dt


def at(*a) -> int:
    return from_wall(datetime(*a))


def test_whatsapp_android_day_first_24_hour():
    c = parse_whatsapp("\n".join([
        "31/12/2023, 21:41 - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.",
        "31/12/2023, 21:41 - Asha: hello",
        "a second line",
        "01/01/2024, 00:02 - Ravi: <Media omitted>",
        "01/01/2024, 00:03 - Ravi: This message was deleted",
        "01/01/2024, 00:04 - Ravi: time: 10pm works",
    ]))
    assert [m["k"] for m in c["messages"]] == ["text", "media", "deleted", "text"]
    assert c["messages"][0]["x"] == "hello\na second line"
    assert c["messages"][0]["t"] == at(2023, 12, 31, 21, 41)
    assert c["messages"][3]["x"] == "time: 10pm works"


def test_whatsapp_iphone_brackets_seconds_and_lrm_marks():
    c = parse_whatsapp("\n".join([
        "[31/12/23, 9:41:05\u202fPM] Asha: \u200eMessages and calls are end-to-end encrypted.",
        "[31/12/23, 9:41:06\u202fPM] Asha: hi",
        "\u200e[1/1/24, 12:02:00\u202fAM] Ravi: \u200eimage omitted",
        "[1/1/24, 12:03:00 AM] ~\u202fRavi: happy new year 🎉",
    ]))
    assert len(c["messages"]) == 3
    assert c["messages"][1]["k"] == "media"
    assert c["messages"][1]["t"] == at(2024, 1, 1, 0, 2)
    assert c["messages"][2]["a"] == "Ravi"


def test_iphone_txt_is_not_mistaken_for_json():
    # Starts with "[" like JSON, has CRLF endings, LRM marks and a bidi-wrapped phone number.
    text = "\r\n".join([
        "[28/06/26, 6:25:42\u202fPM] Asha Rao: Hello",
        "[28/06/26, 6:25:47\u202fPM] Asha Rao: Is the room free?",
        "Second line of the same message",
        "[28/06/26, 6:28:19\u202fPM] \u202a+91 90000 00000\u202c: \u200eLocation: https://maps.example.com/?q=1,2",
        "\u200e[28/06/26, 6:28:20\u202fPM] \u202a+91 90000 00000\u202c: \u200eimage omitted",
        "[28/06/26, 9:54:45\u202fPM] \u202a+91 90000 00000\u202c: No timings",
    ])
    c = parse_files([{"name": "_chat 2.txt", "data": text.encode()}])
    assert c["title"] == "WhatsApp chat"
    assert len(c["messages"]) == 5
    assert list(dict.fromkeys(m["a"] for m in c["messages"])) == ["Asha Rao", "+91 90000 00000"]
    assert c["messages"][1]["x"] == "Is the room free?\nSecond line of the same message"
    assert c["messages"][3]["k"] == "media"


def test_broken_json_says_so():
    with pytest.raises(ChatError, match="not valid JSON"):
        parse_files([{"name": "result.json", "text": '{"messages": ['}])


def test_view_once_calls_and_placeholders_are_not_text():
    text = "\n".join([
        "[01/07/26, 9:00:00 PM] Asha: hi",
        "[01/07/26, 9:00:05 PM] Ravi: \u200eYou received a view once message. For added privacy, you can only open it on your phone.",
        "[01/07/26, 9:00:06 PM] Ravi: \u200eview once photo omitted",
        "[01/07/26, 9:00:07 PM] Asha: did you see that view once?",
        "[01/07/26, 9:01:00 PM] Asha: \u200eMissed voice call",
        "[01/07/26, 9:05:00 PM] Ravi: \u200eVideo call, \u200e1 hr 5 min",
        "[01/07/26, 9:06:00 PM] Asha: Waiting for this message. This may take a while.",
        "[01/07/26, 9:07:00 PM] Ravi: \u200eaudio omitted",
        "[01/07/26, 9:07:30 PM] Ravi: \u200esticker omitted",
    ])
    c = parse_files([{"name": "_chat.txt", "text": text}])
    kinds = [m["k"] + (":" + m["sub"] if "sub" in m else "") for m in c["messages"]]
    assert kinds == ["text", "media:viewonce", "media:viewonce", "text", "call", "call", "media:voice", "media:sticker"]
    calls = [(m["missed"], m["video"], m["dur"]) for m in c["messages"] if m["k"] == "call"]
    assert calls == [(True, False, 0), (False, True, 3900)]


@pytest.mark.parametrize("form", [
    "You received a view once message. For added privacy, you can only open it on your phone.",
    "You received a view once message. For added privacy, you can only open it on your phone. Learn more",
    "You received a view once message. For added privacy, you can only open it on your phone.\nLearn more",
    "\u200eYou received a view once message.  For added privacy,  you can only open it on your phone.",
    "You sent a view once message. For added privacy, you can only open it on your phone.",
    "View once photo omitted", "view once video omitted", "<View once photo omitted>", "View-once message",
])
def test_every_view_once_notice_is_a_photo_or_video(form):
    c = parse_files([{"name": "_chat.txt", "text": f"[01/07/26, 9:00:00 PM] Ravi: {form}"}])
    assert [(m["k"], m.get("sub"), m["x"]) for m in c["messages"]] == [("media", "viewonce", "")]


def test_talking_about_view_once_is_still_text():
    c = parse_files([{"name": "_chat.txt", "text": "[01/07/26, 9:30:00 PM] Asha: i only open view once on my phone lol"}])
    assert c["messages"][0]["k"] == "text"


def test_us_month_first_with_12_hour_clock():
    c = parse_whatsapp("12/31/23, 9:41 PM - Sam: hi\n1/2/24, 10:00 AM - Jo: yo")
    assert c["messages"][0]["t"] == at(2023, 12, 31, 21, 41)
    assert c["messages"][1]["t"] == at(2024, 1, 2, 10, 0)


def test_ambiguous_dates_follow_the_order_that_moves_forward():
    # Day-first this goes 3 Jan, 1 Feb, 2 Mar. Month-first it jumps around.
    c = parse_whatsapp("03/01/24, 10:00 - A: a\n01/02/24, 10:00 - B: b\n02/03/24, 10:00 - A: c")
    assert to_dt(c["messages"][0]["t"]).month == 1
    assert to_dt(c["messages"][2]["t"]).month == 3


def test_telegram_result_json():
    data = {"name": "Book club", "type": "private_group", "messages": [
        {"type": "service", "date": "2024-01-01T10:00:00", "actor": "Asha", "action": "create_group"},
        {"type": "message", "date": "2024-01-01T10:01:00", "from": "Asha", "text": "hi "},
        {"type": "message", "date": "2024-01-01T10:02:00", "from": "Ravi", "text": ["see ", {"type": "link", "text": "https://x.y"}]},
        {"type": "message", "date": "2024-01-01T10:03:00", "from": "Ravi", "text": "", "media_type": "sticker", "sticker_emoji": "👍"},
    ]}
    c = parse_files([{"name": "result.json", "text": json.dumps(data)}])
    assert (c["source"], c["title"], len(c["messages"])) == ("Telegram", "Book club", 3)
    assert c["messages"][0]["t"] == at(2024, 1, 1, 10, 1)
    assert c["messages"][1]["x"] == "see https://x.y"
    assert c["messages"][2]["k"] == "media"


def test_telegram_calls_and_voice_notes():
    data = {"name": "x", "messages": [
        {"type": "service", "date_unixtime": "1704103200", "actor": "Asha", "action": "phone_call", "duration_seconds": 125},
        {"type": "message", "date_unixtime": "1704103260", "from": "Ravi", "text": "", "media_type": "voice_message", "file": "a.ogg"},
    ]}
    c = parse_files([{"name": "result.json", "text": json.dumps(data)}])
    assert (c["messages"][0]["k"], c["messages"][0]["dur"]) == ("call", 125)
    assert c["messages"][1]["sub"] == "voice"


def test_instagram_mojibake_and_several_files():
    moj = lambda s: s.encode().decode("latin-1")
    f1 = {"title": "Ravi", "messages": [
        {"sender_name": "Ravi", "timestamp_ms": 3000, "content": moj("ok 😂")},
        {"sender_name": "Asha", "timestamp_ms": 2000, "photos": [{"uri": "x.jpg"}]},
    ]}
    f2 = {"title": "Ravi", "messages": [
        {"sender_name": moj("Asha"), "timestamp_ms": 1000, "content": moj("namaste 🙏")},
        {"sender_name": "Asha", "timestamp_ms": 1500, "content": "Liked a message"},
    ]}
    c = parse_files([{"name": "message_1.json", "text": json.dumps(f1)}, {"name": "message_2.json", "text": json.dumps(f2)}])
    assert [m["x"] for m in c["messages"]] == ["namaste 🙏", "", "ok 😂"]
    assert c["messages"][1]["k"] == "media"


def make_zip(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def test_whatsapp_zip_takes_its_title_from_the_zip_name():
    data = make_zip({"_chat.txt": "31/12/2023, 21:41 - Asha: hello\n31/12/2023, 21:45 - Ravi: hi", "IMG-1.jpg": b"\0" * 10})
    c = parse_files([{"name": "WhatsApp Chat - Asha.zip", "data": data}])
    assert (len(c["messages"]), c["title"]) == (2, "Asha")


def test_zip_without_an_extension():
    data = make_zip({"WhatsApp Chat with Asha.txt": "31/12/2023, 21:41 - Asha: hello"})
    c = parse_files([{"name": "WhatsApp Chat with Asha", "data": data}])
    assert c["messages"][0]["a"] == "Asha"


def test_rejects_files_that_are_not_chats():
    with pytest.raises(ChatError, match="doesn't look like a chat"):
        parse_files([{"name": "notes.txt", "text": "just some notes\nnothing here"}])
    with pytest.raises(ChatError, match="isn't a text chat export"):
        parse_files([{"name": "x.pdf", "data": b"%PDF-1.7 ..."}])
