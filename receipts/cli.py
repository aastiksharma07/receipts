"""Command line: receipts chat.txt  (or .zip / .json, or --sample)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import __version__
from .fmt import dur, fmt_date, n, pct
from .parse import ChatError, parse_files
from .stats import analyse, anonymise


def _rule(title: str = "") -> str:
    return f"\n{title}\n{'─' * max(len(title), 40)}" if title else "─" * 40


def report_text(s: dict) -> str:
    """The report as plain text for a terminal."""
    out = [s["lede"], f"{s['title']} · {s['source']} · {fmt_date(s['first'])} to {fmt_date(s['last'])}"]
    pad = lambda label, value: f"  {label:<24}{value}"

    out.append(_rule("At a glance"))
    out += [pad("Messages", n(s["total"])), pad("Days talked", f"{n(s['activeDays'])} of {n(s['spanDays'])}"),
            pad("A day", f"{s['perDay']:.1f}"), pad("Usual reply", dur(s["replyMedian"]))]
    c = s["calls"]
    if c["total"]:
        out += [pad("Voice calls", n(c["voice"])), pad("Video calls", n(c["video"])),
                pad("On calls", dur(c["seconds"] * 1000) if c["seconds"] else "—"), pad("Missed calls", n(c["missed"]))]

    out.append(_rule("Who sends what"))
    width = max(len(p["name"]) for p in s["people"][:8])
    for p in s["people"][:8]:
        bar = "█" * round(p["share"] * 30)
        out.append(f"  {p['name']:<{width}}  {bar:<30} {pct(p['share']):>4}  {n(p['n'])}")
    if len(s["people"]) == 2:
        a, b = s["people"]
        out.append(f"\n  Effort split: {a['name']} {s['effort'][0]}% · {b['name']} {s['effort'][1]}%")

    out.append(_rule("The verdicts"))
    for v in s["verdicts"]:
        out.append(pad(v["title"], f"{v['stat']:<9} {v['note']}"))

    if s["topWords"]:
        out.append(_rule("Most used words"))
        out.append("  " + ", ".join(f"{w} ({c})" for w, c in s["topWords"][:12]))
    out.append("\nWorked out on this computer. Nothing was uploaded.")
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="receipts", description="Pull the receipts on any chat export, locally.")
    ap.add_argument("files", nargs="*", type=Path, help="WhatsApp .txt or .zip, Telegram result.json, or Instagram message_N.json files")
    ap.add_argument("--sample", action="store_true", help="use the made-up sample chat")
    ap.add_argument("--days", type=int, help="only the last N days")
    ap.add_argument("--anon", action="store_true", help="swap names for Person A, B…")
    ap.add_argument("--json", action="store_true", help="print the full report as JSON")
    ap.add_argument("--version", action="version", version=f"receipts {__version__}")
    args = ap.parse_args(argv)

    try:
        if args.sample:
            from .sample import make_sample
            chat = parse_files([{"name": "WhatsApp Chat with Kabir.txt", "text": make_sample()}])
        elif args.files:
            chat = parse_files([{"name": f.name, "data": f.read_bytes()} for f in args.files])
        else:
            ap.error("give a chat export file, or --sample")
    except (ChatError, OSError) as e:
        print(f"receipts: {e}", file=sys.stderr)
        return 1

    if args.anon:
        chat = anonymise(chat)
    s = analyse(chat, args.days)
    if s is None:
        print("receipts: no messages in that period", file=sys.stderr)
        return 1
    print(json.dumps(s, ensure_ascii=False, indent=2) if args.json else report_text(s))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
