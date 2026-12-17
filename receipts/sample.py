"""A made-up WhatsApp export so people can try Receipts without their own chat.

Meera and Kabir, about 14 months, Android format. Seeded, so it reads the same every time.
Includes voice notes, photos, stickers, view once, calls, a long silence and late nights.
"""

from __future__ import annotations

from datetime import datetime, timedelta

LINES = {
    "Meera": [
        'good morning ☀️', 'did you eat?', 'omg you will not believe what happened at work',
        'call me when free', 'okay wait', 'that is so cute 🥰', 'are you coming tonight?', 'I miss you',
        'was in a meeting', 'send me the photo pls', 'lol no', 'what time is the movie?', 'chai later?',
        'I made pasta again 😂', 'you never reply on time', 'thank you so much!', 'love you ❤️',
        'traffic is insane today', 'reached home', 'can we go to the beach this weekend?', 'mom says hi',
        'did you see the match?', 'ugh mondays', 'I found the cafe we talked about ☕', 'okay goodnight',
        'wake up!!', 'haha you are so dramatic', 'let me check and tell you', 'that playlist is so good',
        'remind me to buy milk',
    ],
    "Kabir": [
        'gm', 'yes', 'haha', 'lol', 'hahaha 😂', 'lmaooo', 'sorry sorry', 'my bad', 'thanks yaar',
        'just woke up', 'in office', 'ok', 'sure', 'will call in 10', 'that is hilarious 😂',
        'sorry was driving', 'what happened?', 'send', 'I am hungry', 'pasta again? 😂', 'cricket tonight',
        'love you too ❤️', 'thanks!', 'coming at 8', 'can not sleep', 'still awake?',
        'watching a documentary about octopuses 🐙', 'deadline tomorrow', 'yes beach plan done', 'hmm',
        'good night', 'on my way', 'lmao', 'you are right', 'chai sounds perfect', 'ok boss',
    ],
}


def _rng(seed: int):
    def r() -> float:
        nonlocal seed
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        return seed / 2**32
    return r


def _add_months(d: datetime, k: int) -> datetime:
    m = d.month - 1 + k
    return d.replace(year=d.year + m // 12, month=m % 12 + 1, day=min(d.day, 28))


def make_sample(now: datetime | None = None) -> str:
    """The sample chat as WhatsApp export text, ending on the day before `now`."""
    now = now or datetime.now()
    r = _rng(42)
    pick = lambda items: items[int(r() * len(items))]
    out: list[str] = []

    def stamp(d: datetime) -> str:
        h = d.hour % 12 or 12
        return f"{d.day:02d}/{d.month:02d}/{d.year % 100:02d}, {h}:{d.minute:02d} {'pm' if d.hour >= 12 else 'am'}"

    def push(d: datetime, who: str, text: str) -> None:
        out.append(f"{stamp(d)} - {who}: {text}")

    def file_id(d: datetime) -> str:
        return "".join(ch for ch in stamp(d)[:8] if ch.isdigit())

    end = datetime(now.year, now.month, now.day)
    start = _add_months(end, -14)
    quiet_from = _add_months(start, 5)
    quiet_to = quiet_from + timedelta(days=11)
    out.append(f"{stamp(start)} - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.")

    day = start
    while day < end:
        today, day = day, day + timedelta(days=1)
        if quiet_from <= today < quiet_to:
            continue  # the big fight
        if r() < 0.12:
            continue
        sessions = 1 + int(r() * 3)
        hours = sorted(sorted([8, 13, 18, 21, 23], key=lambda _: r())[:sessions])
        for h in hours:
            t = today.replace(hour=h, minute=int(r() * 60))
            who = "Meera" if r() < 0.66 else "Kabir"
            for _ in range(3 + int(r() * 18)):
                x = r()
                if x < 0.04:
                    y = r()
                    if who == "Kabir" and y < 0.45:
                        text = f"PTT-{file_id(t)}-WA0001.opus (file attached)"
                    elif y < 0.7:
                        text = f"IMG-{file_id(t)}-WA0002.jpg (file attached)"
                    elif y < 0.8 and who == "Meera":
                        text = "View once photo omitted"
                    elif y < 0.9:
                        text = f"STK-{file_id(t)}-WA0003.webp (file attached)"
                    else:
                        text = "<Media omitted>"
                    push(t, who, text)
                elif x < 0.05:
                    push(t, who, "This message was deleted")
                elif x < 0.06 and who == "Meera":
                    push(t, who, "look https://maps.example.com/cafe")
                else:
                    push(t, who, pick(LINES[who]) + (" " + pick(LINES["Meera"]) if who == "Meera" and r() < 0.08 else ""))
                same = r() < (0.35 if who == "Meera" else 0.2)
                nxt = who if same else "Kabir" if who == "Meera" else "Meera"
                wait = 2 + r() * 22 if nxt == "Kabir" else 0.5 + r() * 4
                t += timedelta(minutes=wait + (40 if same and r() < 0.1 else 0))
                who = nxt
            # Now and then a call at the end of a session
            if r() < 0.05:
                t += timedelta(minutes=1)
                missed = r() < 0.3
                caller = "Kabir" if r() < 0.6 else "Meera"
                push(t, caller, "Missed voice call" if missed else f"{'Video' if r() < 0.25 else 'Voice'} call, {3 + int(r() * 40)} min")
            # Kabir stays up late
            if h == 23 and r() < 0.5:
                t += timedelta(hours=1 + int(r() * 2))
                push(t, "Kabir", pick(["still awake?", "can not sleep", "watching a documentary about octopuses 🐙"]))
                t += timedelta(minutes=3)
                push(t, "Meera", pick(["go to sleep 😂", "haha goodnight", "sleep!!"]))
    return "\n".join(out)
