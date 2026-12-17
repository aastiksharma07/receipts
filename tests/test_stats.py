"""Analysis: the numbers, verdicts and formatting."""

import re
from datetime import datetime

from receipts import analyse, anonymise, parse_files, parse_whatsapp
from receipts.fmt import dur, n
from receipts.sample import make_sample


def sample():
    return analyse(parse_whatsapp(make_sample(datetime(2026, 1, 1)), "Kabir"))


def test_sample_chat_stats_and_verdicts():
    s = sample()
    assert [p["name"] for p in s["people"]] == ["Meera", "Kabir"]
    assert s["total"] > 5000
    assert s["longestGap"]["ms"] >= 10 * 86_400_000, "the planted silence is found"
    assert sum(s["effort"]) == 100
    ids = [v["id"] for v in s["verdicts"]]
    for vid in ("carry", "starts", "reply", "night", "silence", "streak", "calls", "voice", "viewonce"):
        assert vid in ids, vid
    assert next(v for v in s["verdicts"] if v["id"] == "night")["who"] == "Kabir"
    assert sum(map(sum, s["heat"])) == s["total"]


def test_every_verdict_has_a_number_and_a_note_that_does_not_repeat_it():
    for v in sample()["verdicts"]:
        assert v["stat"] and v["note"]
        assert not re.search(rf"(?<![\d.,]){re.escape(v['stat'])}(?![\d])", v["note"]), v


def test_reply_time_and_double_texts():
    m = lambda mins, a: f"01/01/2024, {10 + mins // 60:02d}:{mins % 60:02d} - {a}: hey"
    s = analyse(parse_whatsapp("\n".join([m(0, "A"), m(5, "B"), m(6, "A"), m(40, "A"), m(50, "B")])))
    A, B = (next(p for p in s["people"] if p["name"] == k) for k in "AB")
    assert B["replyMedian"] == 7.5 * 60_000
    assert (A["doubles"], A["starts"], B["lastWord"]) == (1, 1, 1)


def test_monthly_counts_add_up():
    s = sample()
    for i, month in enumerate(s["months"]):
        assert sum(p["months"][i] for p in s["people"]) == month["n"]


def test_calls_are_kept_out_of_message_counts():
    s = analyse(parse_whatsapp("\n".join([
        "[01/07/26, 9:00:00 PM] Asha: hi",
        "[01/07/26, 9:01:00 PM] Asha: \u200eVoice call, \u200e12 min",
        "[01/07/26, 9:30:00 PM] Ravi: \u200eMissed voice call",
        "[01/07/26, 9:31:00 PM] Ravi: hey",
    ])))
    c = s["calls"]
    assert (s["total"], c["total"], c["missed"], c["seconds"]) == (2, 2, 1, 720)
    assert (c["voice"], c["video"], c["voiceSeconds"], c["videoSeconds"]) == (2, 0, 720, 0)


def test_activity_series_covers_every_message():
    s = sample()
    assert s["series"]["unit"] == "week"
    assert sum(p["n"] for p in s["series"]["points"]) == s["total"]
    assert len(s["replyBuckets"]) == 5
    assert sum(s["weekdays"]) == s["total"]


def test_view_once_adds_no_words():
    text = "[01/07/26, 9:00:00 PM] Ravi: You received a view once message. For added privacy, you can only open it on your phone. Learn more\n" \
           "[01/07/26, 9:30:00 PM] Asha: i only open view once on my phone lol"
    assert analyse(parse_files([{"name": "_chat.txt", "text": text}]))["words"] == 9


def test_period_keeps_only_recent_days():
    chat = parse_whatsapp(make_sample(datetime(2026, 1, 1)))
    recent = analyse(chat, 30)
    assert recent["total"] < analyse(chat)["total"]
    assert recent["spanDays"] <= 31


def test_anonymise_swaps_names_by_how_much_they_wrote():
    s = analyse(anonymise(parse_whatsapp(make_sample(datetime(2026, 1, 1)))))
    assert [p["name"] for p in s["people"]] == ["Person A", "Person B"]
    assert s["title"] == "Chat report"


def test_words_keep_vowel_signs_and_emoji_keep_skin_tones():
    s = analyse(parse_whatsapp("01/01/2024, 10:00 - A: नमस्ते नमस्ते नमस्ते 👍🏽 👍🏽"))
    assert s["topWords"][0] == ["नमस्ते", 3]
    assert s["topEmoji"][0] == ["👍🏽", 2]


def test_indian_number_grouping_and_durations():
    assert (n(999), n(1234), n(1234567)) == ("999", "1,234", "12,34,567")
    assert (dur(30_000), dur(7.5 * 60_000), dur(5.5 * 3_600_000), dur(86_400_000)) == ("30 sec", "8 min", "5.5 hr", "1 day")


def test_command_line(capsys, tmp_path):
    from receipts.cli import main
    assert main(["--sample"]) == 0
    out = capsys.readouterr().out
    assert "Who texts first" in out and "Meera" in out
    f = tmp_path / "chat.txt"
    f.write_text("01/01/2024, 10:00 - A: hi\n01/01/2024, 10:05 - B: hey", encoding="utf-8")
    assert main([str(f), "--json", "--anon"]) == 0
    assert '"Person A"' in capsys.readouterr().out
    assert main([str(tmp_path / "missing.txt")]) == 1
