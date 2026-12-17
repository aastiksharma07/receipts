<p align="center"><img src="icon.svg" width="88" alt=""></p>

<h1 align="center">Receipts</h1>

<p align="center"><b>Pull the receipts on any chat.</b><br>
A private chat analyser that runs entirely on your device.<br>
<a href="https://aastikz.me/receipts/"><b>Open the app →</b></a></p>

<p align="center">
  <img src="docs/desktop-report.jpg" width="640" alt="Report on desktop: the headline, top numbers and activity chart beside the verdicts">
  <img src="docs/mobile-report.jpg" width="190" alt="Report on a phone: headline, top numbers and activity chart">
</p>
<p align="center">
  <img src="docs/desktop-verdicts.jpg" width="640" alt="Verdicts: each one names who, the number and what it means, and the runner-up">
  <img src="docs/mobile-verdicts.jpg" width="190" alt="Verdicts on a phone">
</p>
<p align="center">
  <img src="docs/desktop-home.jpg" width="512" alt="Home on desktop: headline beside a drop zone">
  <img src="docs/share-card.jpg" width="320" alt="The share image: headline, three numbers, who sends what and five verdicts">
</p>

---

Drop in a WhatsApp, Telegram or Instagram export and Receipts tells you what's really going on:
who texts first, who replies faster, who carries the conversation, who double-texts, who's up at 3 am.

It's a **Python package** with no dependencies. Use it from the command line, import it in your own code,
or open the **web version**, which runs the same Python inside your browser with
[Pyodide](https://pyodide.org) (Python compiled to WebAssembly).

**Your chat never leaves your device.** There is no server. On the command line everything happens on your
machine. In the browser the file goes from the page to a Web Worker running Python, in the same tab. The page
ships a Content Security Policy with `connect-src 'none'`, the runtime is hosted on the same site (no CDN),
and it all keeps working in airplane mode.

## Command line

```bash
pip install git+https://github.com/aastiksharma07/receipts
receipts "WhatsApp Chat with Asha.zip"
```

```text
Meera is doing most of the work.
Kabir · WhatsApp · 17 Oct 2025 to 16 Dec 2026

At a glance
────────────────────────────────────────
  Messages                8,912
  Days talked             386 of 426
  Usual reply             4 min
  Voice calls             32
  ...

Who sends what
────────────────────────────────────────
  Meera  █████████████████               55%  4,936
  Kabir  █████████████                   45%  3,976

The verdicts
────────────────────────────────────────
  Who texts first         67%       313 of 465
  Who replies faster      3 min     vs Kabir's 13 min
  Night owl               16%       sent midnight to 5 am, vs Meera's 14%
  ...
```

| Option | |
|---|---|
| `--sample` | Use the made-up sample chat instead of a file |
| `--days 30` | Only the last 30 days |
| `--anon` | Swap names for Person A, B… |
| `--json` | Print the full report as JSON, for your own charts or notebooks |

Or from Python:

```python
from receipts import parse_files, analyse

chat = parse_files([{"name": "result.json", "data": open("result.json", "rb").read()}])
report = analyse(chat, period_days=365)
report["lede"]                          # "Meera is doing most of the work."
[(v["title"], v["answer"], v["stat"]) for v in report["verdicts"]]
```

## Web version

[aastikz.me/receipts](https://aastikz.me/receipts/) is a static page around the same package:

1. The page hands the file's bytes to a Web Worker.
2. The worker starts Pyodide (about 13 MB, downloaded once from this site and then cached for offline use),
   copies the `receipts/*.py` files into its virtual file system and imports them.
3. `receipts.web` parses and analyses the chat and returns the report as JSON.
4. The page draws the charts and cards from that JSON.

The first run takes a few seconds to start Python; after that a 100,000-message chat takes about two seconds.
Changing the period or hiding names asks Python again, without reading the file twice.

## What you get

| | |
|---|---|
| **Activity** | Messages over time (by day, week or month depending on the chat's length), with each person's share and the peak marked. |
| **At a glance** | Busiest hour, favourite day, typical reply, longest and average conversation, and whether you're talking more or less lately. |
| **Effort split** | One number for who's trying harder, mixing message share, who texts first, reply speed and words written. |
| **Verdicts** | Each one names who, gives the number with what it means, and compares with the runner-up: who texts first, who replies faster, who gets the last word, the double texter, the night owl, who laughs, loves and apologises the most, who calls, who sends voice notes, photos and view once, the slowest reply, the longest silence and who broke it, the longest streak. |
| **The receipt** | Every count on one list: messages per person, words, emojis, media by type, links, deleted messages, calls, and the total. |
| **Side by side** | The key numbers per person, with the leader of each row marked. |
| **When you talk** | A weekday × hour heatmap, a 24-hour clock, day-of-week bars and reply speed bands per person. |
| **Words and emojis** | Most used words (with English and Hinglish stop-words removed), top emojis, and each person's *signature words*. |
| **Share image** | A 1080×1350 image with the headline, three numbers, who sends what and six verdicts. Shares natively on phones. |
| **Hide names** | Swaps everyone for Person A, B… before you screenshot. |

## Supported exports

| App | File | Notes |
|---|---|---|
| WhatsApp (Android) | `.txt` or `.zip` | Any locale: day-first, month-first or year-first dates, 12 or 24-hour clock. |
| WhatsApp (iPhone) | `.zip` or `_chat.txt` | Bracketed timestamps, invisible direction marks and bidi-wrapped phone numbers are handled. |
| Telegram | `result.json` | From Telegram Desktop → Export chat history → JSON. |
| Instagram / Messenger | `message_1.json`, `message_2.json`… | Pick all parts together. Fixes Meta's broken UTF-8 encoding. |

Step-by-step export instructions are in the app.

## How it's built

```
receipts/           the Python package (standard library only)
  parse.py          WhatsApp, Telegram and Meta parsers, zip reading
  stats.py          the analysis, verdicts and effort split
  times.py, fmt.py  clock times, and numbers in Indian grouping (12,34,567)
  _unicode.py       letter, mark and emoji ranges that Python's re lacks
  sample.py         seeded generator for the demo chat
  cli.py            the receipts command
  web.py            the bridge the browser worker calls
tests/              pytest suite
index.html, css/    the web page: hash-routed views, light and dark themes
js/engine*.js       starts Pyodide in a Web Worker and talks to it
js/app.js           UI, options and share; js/charts.js hand-drawn SVG charts; js/card.js the share image
vendor/pyodide/     Pyodide 314.0.8, self-hosted
sw.js               offline cache (installable PWA)
```

Some details worth a look:

- **Date-order detection.** WhatsApp writes dates in the phone's locale with no hint of the order. The parser checks for values that can only be a day or a month, and if every date is ambiguous it picks the order in which time keeps moving forward.
- **Clock time, not instants.** Exports record the time on the sender's phone, so the engine keeps that clock time as written. "Night owl" means midnight where the chat happened, whatever time zone you open it in.
- **Conversations.** A silence of 6 hours starts a new conversation. That gives "who texts first", "who gets the last word" and reply times (only counted within a conversation, using the median so one overnight gap doesn't skew it).
- **Not every line is a message.** Calls, view-once notices ("You received a view once message…" in desktop exports) and "Waiting for this message" placeholders are recognised, so they don't inflate message or word counts. Calls are reported on their own.
- **Unicode words.** Python's `re` has no `\p{M}` or emoji classes, so `_unicode.py` holds generated ranges. Hindi words keep their vowel signs (नमस्ते stays one word) and 👍🏽 stays one emoji.
- **Safe rendering.** Names and messages are untrusted, so they only ever reach the page through `textContent`.

The interface follows a small design language: hairline borders, no shadows, big tap targets and one violet accent
(see [docs/DESIGN.md](docs/DESIGN.md)). Like [Unfollows](https://github.com/aastiksharma07/unfollows), it adapts that
language to the project. Phones get one column; desktops get a summary column beside a grid of cards.

## Run it locally

```bash
git clone https://github.com/aastiksharma07/receipts && cd receipts
python3 -m venv .venv && .venv/bin/pip install -e ".[test]"
.venv/bin/pytest                      # tests
.venv/bin/receipts --sample           # the command line
python3 -m http.server 5173           # the web version, at http://localhost:5173
```

## Privacy

- Files are read in memory and never written anywhere. Reload the tab and they're gone.
- Only your theme and report options are saved, in `localStorage`.
- No analytics, cookies, CDNs or external fonts.

## Licence

[MIT](LICENSE) © Aastik Sharma. Pyodide is under the [MPL 2.0](https://github.com/pyodide/pyodide/blob/main/LICENSE).
