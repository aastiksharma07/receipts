"""Number, duration and date formatting for the plain-language text, en-IN style."""

from __future__ import annotations

import math

from .times import to_dt

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"]


def js_round(x: float) -> int:
    """Round half up, like JavaScript's Math.round (Python's round() goes to even)."""
    return math.floor(x + 0.5)


def fixed(x: float, digits: int = 1) -> str:
    """Like JavaScript's toFixed."""
    return f"{x:.{digits}f}"


def n(x: float) -> str:
    """12,34,567: Indian digit grouping."""
    v = js_round(x)
    sign, s = ("-" if v < 0 else ""), str(abs(v))
    if len(s) <= 3:
        return sign + s
    head, tail = s[:-3], s[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return sign + ",".join(groups + [tail])


def pct(x: float) -> str:
    return f"{js_round(x * 100)}%"


def dur(ms) -> str:
    if ms is None:
        return "—"
    s = ms / 1000
    if s < 60:
        return f"{max(1, js_round(s))} sec"
    if s < 3600:
        return f"{js_round(s / 60)} min"
    if s < 86400:
        h = s / 3600
        return (fixed(h).removesuffix(".0") if h < 10 else str(js_round(h))) + " hr"
    d = js_round(s / 86400)
    return f"{d} day" if d == 1 else f"{d} days"


def fmt_date(ms: int, with_year: bool = True) -> str:
    d = to_dt(ms)
    out = f"{d.day} {MONTHS[d.month - 1]}"
    return f"{out} {d.year}" if with_year else out
