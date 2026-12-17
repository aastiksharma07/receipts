"""Time handling.

Chat exports mostly write the local clock time with no time zone (WhatsApp, Telegram's
'date'). The engine keeps that clock time as it is: every time is stored as milliseconds
since 1970 *as if the clock time were UTC*. Hours, days and dates then come straight back
out with UTC getters, with no time zone or daylight saving shifts in between.

Formats that only give a real instant (Meta's timestamp_ms) are turned into the clock time
of the device reading the chat.
"""

from __future__ import annotations

import calendar
import sys
import time
from datetime import datetime, timezone

DAY = 86_400_000


def from_wall(dt: datetime) -> int:
    """A naive local clock time → engine milliseconds."""
    return calendar.timegm(dt.replace(tzinfo=None).timetuple()) * 1000


def from_epoch(ms) -> int | None:
    """A real instant in epoch milliseconds → the clock time on this device, as engine ms."""
    if not isinstance(ms, (int, float)):
        return None
    ms = int(ms)
    if sys.platform == "emscripten":  # In the browser (Pyodide) ask JavaScript, which knows the user's time zone.
        import js  # type: ignore
        return ms - int(js.Date.new(ms).getTimezoneOffset()) * 60_000
    return ms + time.localtime(ms / 1000).tm_gmtoff * 1000


def to_dt(ms: int) -> datetime:
    """Engine milliseconds → a datetime whose fields are the clock time."""
    return datetime.fromtimestamp(ms / 1000, timezone.utc)


def js_day(dt: datetime) -> int:
    """Day of week the JavaScript way: Sunday is 0."""
    return (dt.weekday() + 1) % 7
