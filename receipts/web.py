"""The bridge the web page talks to, through a Web Worker running Pyodide.

The page hands over the raw file bytes; everything else happens here, in Python, inside the
browser tab. Results go back as JSON text so nothing on the JavaScript side holds Python objects.
"""

from __future__ import annotations

import json

from .parse import ChatError, parse_files
from .stats import analyse, anonymise

_files: list[dict] = []
_chat: dict | None = None


def add_file(name: str, data) -> None:
    """Queue one file. data is a JavaScript Uint8Array."""
    _files.append({"name": name, "data": data.to_bytes() if hasattr(data, "to_bytes") else bytes(data)})


def open_files() -> str:
    """Parse the queued files. Returns {"title", "source", "count"} or {"error"}."""
    global _chat
    files = list(_files)
    _files.clear()
    try:
        _chat = parse_files(files)
    except ChatError as e:
        return json.dumps({"error": str(e)})
    return json.dumps({"title": _chat["title"], "source": _chat["source"], "count": len(_chat["messages"])})


def open_sample() -> str:
    from .sample import make_sample
    _files.clear()
    _files.append({"name": "WhatsApp Chat with Kabir.txt", "data": make_sample().encode()})
    return open_files()


def report(period_days: int | None = None, anon: bool = False) -> str:
    """The full report for the open chat, as JSON (null when the period has no messages)."""
    if _chat is None:
        return json.dumps({"error": "No chat is open."})
    chat = anonymise(_chat) if anon else _chat
    return json.dumps(analyse(chat, period_days or None), ensure_ascii=False)
