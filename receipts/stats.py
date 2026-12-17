"""Turns a parsed chat into numbers and plain-language verdicts.

analyse() returns one JSON-ready dict. The web page draws it as is, and the command line
prints it, so every number in the app is worked out here.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from statistics import median as _median

from ._unicode import MARKS, PICTOGRAPHIC, SKIN
from .fmt import dur, fixed, fmt_date, js_round, n, pct
from .times import DAY, js_day, to_dt

GAP = 6 * 3_600_000      # a silence this long starts a new conversation
DOUBLE = 20 * 60_000     # sending again after this long with no reply = a double text

LETTER = rf"[^\W\d_]|[{MARKS}]"
WORD = re.compile(rf"(?:{LETTER})(?:{LETTER}|['’])*")
EMOJI = re.compile(rf"[{PICTOGRAPHIC}](?:\ufe0f|[{SKIN}]|\u200d[{PICTOGRAPHIC}])*")
LINK = re.compile(r"https?://\S+", re.I)

STOP = set(" ".join([
    # English
    "the a an and or but if then so to of in on at for with from by as is are was were be been being am i im i'm me my mine "
    "you your yours u ur he him his she her hers it its we us our they them their this that these those there here what which "
    "who whom whose when where why how all any both each few more most other some such no nor not only own same than too very "
    "can will just don dont don't should now do does did doing have has had having would could ok okay oh ya yes yeah yep no "
    "nah haan hmm hm k kk lol its it's thats that's get got go going gonna wanna also like one about up out into over again "
    "ill i'll ive i've youre you're let lets let's im know think really well thing see make said say even still back much way "
    "want need time good right sure yea ye",
    # Hinglish fillers
    "hai hain ho hu hoon tha thi the ka ki ke ko se me mein main mai tu tum aap hum ye yeh wo woh vo kya kyu kyun na nahi nhi "
    "to bhi aur par pe ek kar kr karo kuch koi sab bas ab abhi phir fir toh jo ja raha rahi rhe rha hua hui lekin bhai yaar ha "
    "haa acha accha achha theek thik",
    # WhatsApp artefacts
    "media omitted image omitted video omitted sticker omitted deleted message edited null",
]).split())

# Keywords use ASCII word boundaries, like JavaScript's \b.
KEYS = {
    "laugh": re.compile(r"\b(ha(ha)+|he(he)+|lol+|lmao+|rofl|xd)\b|😂|🤣|😆|😹", re.I | re.A),
    "love": re.compile(r"\b(love|luv|ily|ilu|pyaar)\b|❤️?|♥️|😍|🥰|😘|💕|💖|💗", re.I | re.A),
    "sorry": re.compile(r"\b(sorry|sry|sorryy+|apologi[sz]e|my bad|maaf)\b", re.I | re.A),
    "thanks": re.compile(r"\b(thanks|thank you|thx|ty|thnx|shukriya|dhanyavaad)\b", re.I | re.A),
}

REPLY_BANDS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, math.inf]


def median(values):
    return _median(values) if values else None


def top(counter: dict, k: int) -> list:
    """The k biggest entries, ties kept in first-seen order."""
    return [list(kv) for kv in sorted(counter.items(), key=lambda kv: -kv[1])[:k]]


def bands(replies) -> list[int]:
    out = [0] * len(REPLY_BANDS)
    for r in replies:
        out[next(i for i, b in enumerate(REPLY_BANDS) if r <= b)] += 1
    return out


def _new_person(name: str) -> dict:
    return {"name": name, "n": 0, "words": 0, "emoji": 0, "media": 0, "deleted": 0, "links": 0, "questions": 0,
            "night": 0, "starts": 0, "lastWord": 0, "doubles": 0, "longest": 0, "subs": {}, "maxReply": 0,
            "calls": 0, "laugh": 0, "love": 0, "sorry": 0, "thanks": 0, "hours": [0] * 24,
            "_replies": [], "_words": Counter(), "_emoji": Counter(), "_months": Counter()}


def anonymise(chat: dict) -> dict:
    """Swap every name for Person A, B… in order of how much they wrote."""
    counts = Counter(m["a"] for m in chat["messages"])
    ranked = [a for a, _ in sorted(counts.items(), key=lambda kv: -kv[1])]
    label = lambda i: "Person " + (chr(65 + i) if i < 26 else str(i + 1))
    names = {a: label(i) for i, a in enumerate(ranked)}
    return {**chat, "title": "Chat report", "messages": [{**m, "a": names.get(m["a"], m["a"])} for m in chat["messages"]]}


def analyse(chat: dict, period_days: int | None = None) -> dict | None:
    """Work out everything for a chat. period_days keeps only the last N days."""
    all_msgs = chat["messages"]
    if not all_msgs:
        return None
    start = all_msgs[-1]["t"] - period_days * DAY if period_days else -math.inf
    in_range = [m for m in all_msgs if m["t"] >= start]
    # Calls are logged in the chat but are not messages: keep them apart.
    call_list = [m for m in in_range if m["k"] == "call"]
    msgs = [m for m in in_range if m["k"] != "call"]
    if not msgs:
        return None

    people: dict[str, dict] = {}
    heat = [[0] * 24 for _ in range(7)]
    months, days = Counter(), Counter()
    words, emojis = Counter(), Counter()
    convs, longest_gap, prev = 0, {"ms": 0}, None
    conv, longest_conv, conv_sizes = None, None, []

    def end_conv():
        nonlocal longest_conv
        if conv is None:
            return
        conv_sizes.append(conv["n"])
        if longest_conv is None or conv["n"] > longest_conv["n"]:
            longest_conv = conv

    for m in msgs:
        p = people.get(m["a"]) or people.setdefault(m["a"], _new_person(m["a"]))
        d = to_dt(m["t"])
        p["n"] += 1
        p["hours"][d.hour] += 1
        heat[js_day(d)][d.hour] += 1
        mk = d.year * 12 + d.month - 1
        months[mk] += 1
        p["_months"][mk] += 1
        days[d.year * 10000 + d.month * 100 + d.day] += 1
        if d.hour < 5:
            p["night"] += 1

        if m["k"] == "media":
            p["media"] += 1
            sub = m.get("sub") or "other"
            p["subs"][sub] = p["subs"].get(sub, 0) + 1
        elif m["k"] == "deleted":
            p["deleted"] += 1
        else:
            x = m["x"]
            p["links"] += len(LINK.findall(x))
            if "?" in x:
                p["questions"] += 1
            clean = LINK.sub(" ", x)
            ws = WORD.findall(clean.lower())
            p["words"] += len(ws)
            p["longest"] = max(p["longest"], len(ws))
            for w in ws:
                if len(w) < 3 or w in STOP or w[0].isdigit():
                    continue
                words[w] += 1
                p["_words"][w] += 1
            for e in EMOJI.findall(clean):
                p["emoji"] += 1
                emojis[e] += 1
                p["_emoji"][e] += 1
            for k, rx in KEYS.items():
                p[k] += sum(1 for _ in rx.finditer(x))

        # Conversation flow
        if prev is None or m["t"] - prev["t"] > GAP:
            end_conv()
            conv = {"n": 0, "from": m["t"], "to": m["t"], "by": m["a"]}
            convs += 1
            p["starts"] += 1
            if prev is not None:
                people[prev["a"]]["lastWord"] += 1
        elif prev["a"] != m["a"]:
            gap = m["t"] - prev["t"]
            p["_replies"].append(gap)
            p["maxReply"] = max(p["maxReply"], gap)
        elif m["t"] - prev["t"] > DOUBLE:
            p["doubles"] += 1
        conv["n"] += 1
        conv["to"] = m["t"]
        if prev is not None and m["t"] - prev["t"] > longest_gap["ms"]:
            longest_gap = {"ms": m["t"] - prev["t"], "from": prev["t"], "to": m["t"], "by": m["a"]}
        prev = m
    people[prev["a"]]["lastWord"] += 1
    end_conv()

    all_replies = [r for p in people.values() for r in p["_replies"]]
    total = len(msgs)
    plist = sorted(people.values(), key=lambda p: -p["n"])
    for p in plist:
        reps = p.pop("_replies")
        p["share"] = p["n"] / total
        p["replyMedian"] = median(reps)
        p["replyBuckets"] = bands(reps)
        p["quick"] = sum(1 for r in reps if r <= 5 * 60_000) / len(reps) if reps else 0
        typed = p["n"] - p["media"] - p["deleted"]
        p["avgWords"] = p["words"] / typed if typed else 0
        p["topEmoji"] = top(p.pop("_emoji"), 5)
        # Signature words: used a lot by this person, rarely by others.
        mine = p.pop("_words")
        scored = [(w, c, c / (words.get(w) or 1) * math.log(1 + c)) for w, c in mine.items() if c >= 3]
        p["signature"] = [[w, c] for w, c, _ in sorted(scored, key=lambda s: -s[2])[:5]]

    # Streaks and the busiest day
    def day_ms(k: int) -> int:
        return int(datetime(k // 10000, k // 100 % 100, k % 100, tzinfo=timezone.utc).timestamp() * 1000)

    streak, run, run_start, last_day = {"len": 0}, 0, None, None
    for k in sorted(days):
        dt = day_ms(k)
        if last_day is not None and js_round((dt - last_day) / DAY) == 1:
            run += 1
        else:
            run, run_start = 1, dt
        if run > streak["len"]:
            streak = {"len": run, "from": run_start, "to": dt}
        last_day = dt
    busiest = top(days, 1)[0] if days else None

    first, last = msgs[0]["t"], msgs[-1]["t"]
    span_days = max(1, js_round((last - first) / DAY) + 1)

    # Fill months so the chart has no holes.
    month_arr = [{"y": k // 12, "m": k % 12, "n": months.get(k, 0)} for k in range(min(months), max(months) + 1)]
    for p in plist:
        pm = p.pop("_months")
        p["months"] = [pm.get(x["y"] * 12 + x["m"], 0) for x in month_arr]

    total_of = lambda key: sum(p[key] for p in plist)

    # Calls
    for c in call_list:
        if c["a"] in people:
            people[c["a"]]["calls"] += 1
    video = [c for c in call_list if c.get("video")]
    voice = [c for c in call_list if not c.get("video")]
    secs = lambda cs: sum(c.get("dur") or 0 for c in cs)
    longest_call = None
    for c in call_list:
        if longest_call is None or (c.get("dur") or 0) > longest_call.get("dur", 0):
            longest_call = c
    calls = {"total": len(call_list), "missed": sum(1 for c in call_list if c.get("missed")),
             "video": len(video), "voice": len(voice), "seconds": secs(call_list),
             "videoSeconds": secs(video), "voiceSeconds": secs(voice), "longest": longest_call}

    media_subs: dict[str, int] = {}
    for p in plist:
        for k, v in p["subs"].items():
            media_subs[k] = media_subs.get(k, 0) + v

    # Weekdays (Monday first) and hours, from the heatmap
    weekdays = [sum(heat[d]) for d in (1, 2, 3, 4, 5, 6, 0)]
    hours_all = [sum(row[h] for row in heat) for h in range(24)]
    busiest_hour = hours_all.index(max(hours_all))
    weekend = (weekdays[5] + weekdays[6]) / total

    # Lately: the latest stretch against everything before it
    trend = None
    if span_days >= 60:
        cut = last - min(90, span_days // 3) * DAY
        recent = sum(1 for m in msgs if m["t"] > cut) / ((last - cut) / DAY)
        before = sum(1 for m in msgs if m["t"] <= cut) / max(1, (cut - first) / DAY)
        if before > 0:
            trend = {"change": recent / before - 1, "days": js_round((last - cut) / DAY), "recent": recent, "before": before}

    series = _activity(msgs, plist, first, last, span_days)
    first_text = next((m for m in msgs if m["k"] == "text" and m["x"]), None)

    s = {
        "title": chat["title"], "source": chat["source"], "total": total, "people": plist, "convs": convs,
        "first": first, "last": last, "spanDays": span_days, "activeDays": len(days), "perDay": total / span_days,
        "words": total_of("words"), "media": total_of("media"), "deleted": total_of("deleted"),
        "links": total_of("links"), "emoji": total_of("emoji"),
        "heat": heat, "months": month_arr, "streak": streak,
        "busiest": busiest and {"date": day_ms(busiest[0]), "n": busiest[1]},
        "longestGap": longest_gap, "topWords": top(words, 24), "topEmoji": top(emojis, 12),
        "calls": calls, "mediaSubs": media_subs, "weekdays": weekdays, "hoursAll": hours_all,
        "busiestHour": busiest_hour, "weekend": weekend, "trend": trend, "series": series,
        "replyBuckets": bands(all_replies), "replyMedian": median(all_replies), "longestConv": longest_conv,
        "avgConv": total / len(conv_sizes) if conv_sizes else 0,
        "firstMessage": first_text and {"t": first_text["t"], "a": first_text["a"], "x": first_text["x"][:140]},
    }
    s["effort"] = effort_split(s)
    s["verdicts"] = verdicts(s)
    s["lede"] = lede(s)
    return s


def _activity(msgs, plist, first, last, span_days) -> dict:
    """Messages over time: by day for short chats, week for medium, month for long."""
    unit = "day" if span_days <= 62 else "week" if span_days <= 730 else "month"

    def start_of(t: int) -> datetime:
        d = to_dt(t)
        if unit == "month":
            return datetime(d.year, d.month, 1, tzinfo=timezone.utc)
        d = datetime(d.year, d.month, d.day, tzinfo=timezone.utc)
        return d - timedelta(days=d.weekday()) if unit == "week" else d

    def step(d: datetime) -> datetime:
        if unit == "month":
            return datetime(d.year + d.month // 12, d.month % 12 + 1, 1, tzinfo=timezone.utc)
        return d + timedelta(days=7 if unit == "week" else 1)

    names = [p["name"] for p in plist] if len(plist) == 2 else []
    buckets: dict[int, dict] = {}
    d, end = start_of(first), to_dt(last)
    while d <= end:
        t = int(d.timestamp() * 1000)
        buckets[t] = {"t": t, "n": 0, "per": [0] * len(names)}
        d = step(d)
    for m in msgs:
        b = buckets.get(int(start_of(m["t"]).timestamp() * 1000))
        if b is None:
            continue
        b["n"] += 1
        if m["a"] in names:
            b["per"][names.index(m["a"])] += 1
    return {"unit": unit, "names": names, "points": list(buckets.values())}


# ---------- Verdicts: the plain-language findings ----------

def leader(plist, key, minimum=1):
    best = sorted(plist, key=lambda p: -p[key])
    return best[0] if best and best[0][key] >= minimum else None


def verdicts(s: dict) -> list[dict]:
    L, out = s["people"], []
    duo = len(L) == 2
    if len(L) < 2:
        return [{"id": "solo", "title": "Only one person here", "line": f"Every message is from {L[0]['name']}. Notes to self?",
                 "note": "Notes to self?", "stat": n(L[0]["n"])}]

    a, b = L[0], L[1]
    out.append({"id": "carry", "title": "Who carries the chat", "who": a["name"],
                "line": f"{a['name']} sends {pct(a['share'])} of messages. {b['name']} sends {pct(b['share'])}." if duo
                else f"{a['name']} sends {pct(a['share'])} of all messages. {b['name']} is next with {pct(b['share'])}."})

    starts = sum(p["starts"] for p in L)
    st = leader(L, "starts", 2)
    if st and starts >= 4:
        out.append({"id": "starts", "title": "Who texts first", "who": st["name"],
                    "line": f"{st['name']} starts {pct(st['starts'] / starts)} of conversations ({n(st['starts'])} of {n(starts)})."})

    rs = sorted((p for p in L if p["replyMedian"] is not None and p["n"] >= 10), key=lambda p: p["replyMedian"])
    if len(rs) >= 2:
        f, sl = rs[0], rs[-1]
        out.append({"id": "reply", "title": "Who replies faster", "who": f["name"],
                    "line": f"{f['name']} usually replies in {dur(f['replyMedian'])}. {sl['name']} takes {dur(sl['replyMedian'])}."})

    lw = leader(L, "lastWord", 2)
    if lw and s["convs"] >= 4:
        out.append({"id": "last", "title": "Who gets the last word", "who": lw["name"],
                    "line": f"{lw['name']} sends the final message in {pct(lw['lastWord'] / s['convs'])} of conversations."})

    dt = leader(L, "doubles", 3)
    if dt:
        out.append({"id": "double", "title": "Double texter", "who": dt["name"],
                    "line": f"{dt['name']} texted again with no reply {n(dt['doubles'])} times."})

    ew = sorted((p for p in L if p["n"] >= 10), key=lambda p: -p["avgWords"])
    if len(ew) >= 2 and ew[0]["avgWords"] > ew[-1]["avgWords"] * 1.25:
        ratio = ew[0]["avgWords"] / ew[-1]["avgWords"]
        out.append({"id": "essay", "title": "Writes the essays", "who": ew[0]["name"],
                    "line": f"{ew[0]['name']}'s messages are {fixed(ratio)}× longer than {ew[-1]['name']}'s, at {fixed(ew[0]['avgWords'])} words each."})

    owls = sorted((p for p in L if p["n"] >= 10), key=lambda p: -(p["night"] / p["n"]))
    if owls and owls[0]["night"] / owls[0]["n"] >= 0.03:
        no = owls[0]
        out.append({"id": "night", "title": "Night owl", "who": no["name"],
                    "line": f"{pct(no['night'] / no['n'])} of {no['name']}'s messages are sent between midnight and 5 am."})

    feel = [
        ("laugh", "Laughs the most", lambda p: f"{p['name']} laughed {n(p['laugh'])} times. Haha, lol and 😂 all count."),
        ("love", "Says love the most", lambda p: f"{p['name']} sent {n(p['love'])} loves and hearts."),
        ("sorry", "Says sorry the most", lambda p: f"{p['name']} apologised {n(p['sorry'])} times."),
        ("thanks", "Most polite", lambda p: f"{p['name']} said thanks {n(p['thanks'])} times."),
    ]
    for k, title, line in feel:
        p = leader(L, k, 3)
        if p:
            out.append({"id": k, "title": title, "who": p["name"], "line": line(p)})

    q = leader(L, "questions", 5)
    if q:
        out.append({"id": "q", "title": "Asks the questions", "who": q["name"], "line": f"{q['name']} asked {n(q['questions'])} questions."})

    if len(L) >= 4:
        lk = L[-1]
        out.append({"id": "lurk", "title": "The quiet one", "who": lk["name"],
                    "line": f"{lk['name']} sent just {n(lk['n'])} messages. Reading everything, saying little."})

    calls = s["calls"]
    if calls["total"] >= 2:
        caller = leader(L, "calls", 1)
        mins = js_round(calls["seconds"] / 60)
        talk = ""
        if mins:
            talk = f", {fixed(mins / 60).removesuffix('.0')} hours on the phone in all" if mins >= 120 else f", {mins} minutes on the phone in all"
        head = f"{caller['name']} started {n(caller['calls'])} of {n(calls['total'])} calls" if caller else f"{n(calls['total'])} calls"
        out.append({"id": "calls", "title": "Calls the most", "who": caller and caller["name"], "line": head + talk + "."})

    def sub_lead(sub, minimum):
        best = sorted(L, key=lambda p: -p["subs"].get(sub, 0))
        return best[0] if best and best[0]["subs"].get(sub, 0) >= minimum else None

    vn = sub_lead("voice", 3)
    if vn:
        out.append({"id": "voice", "title": "Voice note person", "who": vn["name"], "line": f"{vn['name']} sent {n(vn['subs']['voice'])} voice notes."})
    ph = sub_lead("photo", 5)
    if ph:
        out.append({"id": "photo", "title": "Sends the photos", "who": ph["name"], "line": f"{ph['name']} shared {n(ph['subs']['photo'])} photos."})
    vo = sub_lead("viewonce", 2)
    if vo:
        out.append({"id": "viewonce", "title": "Likes view once", "who": vo["name"],
                    "line": f"{vo['name']} sent {n(vo['subs']['viewonce'])} view-once photos or videos."})

    gh = sorted((p for p in L if p["n"] >= 10), key=lambda p: -p["maxReply"])
    if gh and gh[0]["maxReply"] >= 3_600_000:
        out.append({"id": "ghost", "title": "Slowest reply", "who": gh[0]["name"],
                    "line": f"{gh[0]['name']} once took {dur(gh[0]['maxReply'])} to answer in the middle of a conversation."})

    tr = s["trend"]
    if tr and abs(tr["change"]) >= 0.15:
        up = tr["change"] > 0
        out.append({"id": "trend", "title": "Talking more lately" if up else "Talking less lately",
                    "line": f"{js_round(abs(tr['change']) * 100)}% {'more' if up else 'fewer'} messages a day in the last {tr['days']} days than before."})

    g = s["longestGap"]
    if g["ms"] > 2 * DAY:
        out.append({"id": "silence", "title": "Longest silence", "who": g["by"],
                    "line": f"{dur(g['ms'])} of nothing from {fmt_date(g['from'])}. {g['by']} broke it."})
    sk = s["streak"]
    if sk["len"] >= 3:
        out.append({"id": "streak", "title": "Longest streak",
                    "line": f"{n(sk['len'])} days in a row, from {fmt_date(sk['from'], False)} to {fmt_date(sk['to'])}."})

    _annotate(s, out)
    return out


def _annotate(s: dict, out: list[dict]) -> None:
    """Give each verdict a headline number, a short note that doesn't repeat it, and the split behind it."""
    L = s["people"]
    duo = len(L) == 2
    sub = lambda k: (lambda p: p["subs"].get(k, 0))
    get = {"carry": lambda p: p["n"], "starts": lambda p: p["starts"], "last": lambda p: p["lastWord"],
           "double": lambda p: p["doubles"], "night": lambda p: p["night"] / p["n"] if p["n"] else 0,
           "laugh": lambda p: p["laugh"], "love": lambda p: p["love"], "sorry": lambda p: p["sorry"],
           "thanks": lambda p: p["thanks"], "q": lambda p: p["questions"], "calls": lambda p: p["calls"],
           "voice": sub("voice"), "photo": sub("photo"), "viewonce": sub("viewonce"), "essay": lambda p: p["avgWords"]}
    by = {p["name"]: p for p in L}
    for v in out:
        p = by.get(v.get("who"))
        other = next((q for q in L if q is not p), L[1])

        def share(fn):
            t = sum(fn(q) for q in L)
            return pct(fn(p) / t) if t else ""

        vid = v["id"]
        if vid == "reply":
            stat = dur(p["replyMedian"])
        elif vid == "ghost":
            stat = dur(p["maxReply"])
        elif vid == "silence":
            stat = dur(s["longestGap"]["ms"])
        elif vid == "streak":
            stat = f"{n(s['streak']['len'])} days"
        elif vid == "trend":
            stat = f"{'+' if s['trend']['change'] > 0 else '−'}{js_round(abs(s['trend']['change']) * 100)}%"
        elif vid == "essay":
            low = min(q["avgWords"] for q in L if q["n"] >= 10)
            stat = f"{fixed(p['avgWords'] / max(0.1, low))}×"
        elif vid == "night":
            stat = pct(p["night"] / p["n"])
        elif vid == "lurk":
            stat = n(p["n"])
        elif vid in ("carry", "starts", "last"):
            stat = share(get[vid])
        else:
            stat = n(get[vid](p)) if p and vid in get else ""
        v["stat"] = stat
        if duo and vid in get:
            v["split"] = [get[vid](q) for q in L]

        slowest = max((q for q in L if q["replyMedian"] is not None and q["n"] >= 10), key=lambda q: q["replyMedian"], default=None)
        gap = s["longestGap"]
        # (what the number means, one short line of context). The name is shown on its own,
        # so neither part repeats it, and neither repeats the number.
        def vs(fn, fmt=n, suffix=""):
            """Against the runner-up: "vs Kabir's 120"."""
            rest = [q for q in L if q is not p]
            if not p or not rest:
                return ""
            q = max(rest, key=fn)
            return f"vs {q['name']}'s {fmt(fn(q))}{suffix}"

        rate = lambda q: q["night"] / q["n"] if q["n"] else 0
        notes = {
            "carry": lambda: ("of messages", vs(lambda q: q["share"], pct)),
            "starts": lambda: ("of conversations", f"{n(p['starts'])} of {n(s['convs'])}"),
            "reply": lambda: ("usual reply", f"vs {slowest['name']}'s {dur(slowest['replyMedian'])}" if slowest and slowest is not p else "within a conversation"),
            "last": lambda: ("of conversations", f"{n(p['lastWord'])} ended with them"),
            "double": lambda: ("double texts", vs(get["double"])),
            "essay": lambda: ("longer messages", f"{fixed(p['avgWords'])} words a message"),
            "night": lambda: ("of their messages", f"sent midnight to 5 am, {vs(rate, pct)}"),
            "laugh": lambda: ("laughs", vs(get["laugh"])),
            "love": lambda: ("loves", vs(get["love"])),
            "sorry": lambda: ("sorrys", vs(get["sorry"])),
            "thanks": lambda: ("thank yous", vs(get["thanks"])),
            "q": lambda: ("questions", vs(get["q"])),
            "lurk": lambda: ("messages", "the fewest here"),
            "calls": lambda: ("calls started", f"of {n(s['calls']['total'])} calls"),
            "voice": lambda: ("voice notes", vs(get["voice"])),
            "photo": lambda: ("photos", vs(get["photo"])),
            "viewonce": lambda: ("view once", vs(get["viewonce"])),
            "ghost": lambda: ("slowest reply", "in the middle of a conversation"),
            "trend": lambda: ("a day lately", f"last {s['trend']['days']} days against before"),
            "silence": lambda: ("no messages", f"from {fmt_date(gap['from'])}"),
            "streak": lambda: ("in a row", f"{fmt_date(s['streak']['from'], False)} to {fmt_date(s['streak']['to'])}"),
        }
        if vid in notes and (p or not v.get("who")):
            v["unit"], v["note"] = notes[vid]()
        else:
            v["unit"], v["note"] = "", v["line"]
        # The answer to the title: a person, or for chat-wide verdicts a short phrase.
        if vid == "silence":
            v["answer"] = f"{gap['by']} broke it" if gap.get("by") else "The quiet spell"
        elif v.get("who"):
            v["answer"] = v["who"]
        elif vid == "trend":
            v["answer"] = "Talking more" if s["trend"]["change"] > 0 else "Talking less"
        else:
            v["answer"] = {"silence": "The quiet spell", "streak": "Every day"}.get(vid, v["title"])



def lede(s: dict) -> str:
    L = s["people"]
    if len(L) < 2:
        return "A chat with yourself."
    if len(L) > 2:
        return f"{L[0]['name']} runs this group." if L[0]["share"] > 0.4 else f"{len(L)} people, {n(s['total'])} messages."
    e = s["effort"]
    lead = L[0] if e[0] >= e[1] else L[1]
    big = max(e)
    if big < 56:
        return "This one is pretty even."
    if big < 66:
        return f"{lead['name']} tries a little harder."
    return f"{lead['name']} is doing most of the work."


def effort_split(s: dict) -> list[int]:
    """Who is trying harder, out of 100: messages 30%, texting first 30%, replying faster 20%, words 20%."""
    L = s["people"]
    if len(L) < 2:
        return [100, 0]
    a, b = L[0], L[1]
    msg = a["n"] / (a["n"] + b["n"])
    st = a["starts"] / (a["starts"] + b["starts"]) if a["starts"] + b["starts"] else 0.5
    ra, rb = a["replyMedian"], b["replyMedian"]
    sp = rb / (ra + rb) if ra and rb else 0.5  # the faster replier gets more
    w = a["words"] / (a["words"] + b["words"]) if a["words"] + b["words"] else 0.5
    x = js_round((msg * 0.3 + st * 0.3 + sp * 0.2 + w * 0.2) * 100)
    return [x, 100 - x]
