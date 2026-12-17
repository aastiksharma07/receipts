"""Receipts: pull the receipts on any chat.

Reads WhatsApp, Telegram and Instagram / Messenger exports and works out who texts first,
who replies faster, who carries the conversation and much more. Everything runs locally:
on your machine from the command line, or in your browser through Pyodide.

    >>> from receipts import parse_files, analyse
    >>> chat = parse_files([{"name": "chat.txt", "data": open("chat.txt", "rb").read()}])
    >>> report = analyse(chat)
    >>> report["lede"]
"""

from .parse import ChatError, parse_files, parse_telegram, parse_whatsapp, parse_meta
from .stats import analyse, anonymise, effort_split

__all__ = ["ChatError", "parse_files", "parse_whatsapp", "parse_telegram", "parse_meta", "analyse", "anonymise", "effort_split"]
__version__ = "2.0.0"
