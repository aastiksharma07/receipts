<p align="center"><img src="icon.svg" width="88" alt=""></p>

<h1 align="center">Receipts</h1>

<p align="center"><b>Pull the receipts on any chat.</b><br>
A private chat analyser that runs entirely on your device.<br>
<a href="https://aastikz.me/receipts/"><b>Open the app →</b></a></p>

<p align="center">
  <img src="docs/desktop-report.jpg" width="640" alt="Report on desktop: summary column beside the receipt and side-by-side table">
  <img src="docs/mobile-report.jpg" width="190" alt="Report on a phone: stats strip, who sends what, effort split">
</p>
<p align="center">
  <img src="docs/desktop-home.jpg" width="640" alt="Home on desktop: headline beside a drop zone">
</p>

---

Drop in a WhatsApp, Telegram or Instagram export and Receipts tells you what's really going on:
who texts first, who replies faster, who carries the conversation, who double-texts, who's up at 3 am.

**Your chat never leaves your device.** There is no server. The page ships a Content Security Policy with
`connect-src 'none'`, so the browser itself refuses any network request the page might try to make.
Turn on airplane mode and it still works.

## What you get

| | |
|---|---|
| **Activity** | Messages over time (by day, week or month depending on the chat's length), with each person's share, the peak marked, and a tooltip on hover or tap. |
| **At a glance** | Busiest hour, favourite day, typical reply, longest conversation, average conversation, whether you're talking more or less lately, calls, voice notes and view once. |
| **Effort split** | One number for who's trying harder, mixing message share, who texts first, reply speed and words written. |
| **Verdicts** | Plain-language findings: who texts first, who replies faster, who gets the last word, the double texter, the essay writer, the night owl, who laughs, loves and apologises the most, the quiet one in a group, who calls, who sends voice notes, photos and view-once media, the slowest reply, whether you're talking more or less lately, the longest silence and who broke it, the longest daily streak. |
| **The receipt** | Messages, words, media by type (photos, voice notes, stickers, view once…), links, emojis, deleted messages, calls, conversations, days talked, busiest day. |
| **Side by side** | Every metric per person, including median reply time. |
| **When you talk** | A weekday × hour heatmap, a 24-hour clock, day-of-week bars and reply speed bands per person. |
| **Words and emojis** | Most used words (with English and Hinglish stop-words removed), top emojis, and each person's *signature words*. |
| **Share image** | A 1080×1350 receipt card drawn on a canvas, ready for stories. Shares natively on phones. |
| **Hide names** | Swaps everyone for Person A, B… before you screenshot. |
| **Period filter** | All time, last 12 months or last 30 days. |

## Supported exports

| App | File | Notes |
|---|---|---|
| WhatsApp (Android) | `.txt` or `.zip` | Any locale: day-first, month-first or year-first dates, 12 or 24-hour clock. |
| WhatsApp (iPhone) | `.zip` | Unzipped in the browser with the native `DecompressionStream`. No library. |
| Telegram | `result.json` | From Telegram Desktop → Export chat history → JSON. |
| Instagram / Messenger | `message_1.json`, `message_2.json`… | Pick all parts together. Fixes Meta's broken UTF-8 encoding. |

Step-by-step export instructions are in the app.

## How it's built

No framework, no build step, no dependencies. About 1,000 lines of plain JavaScript modules.

```
index.html          single page, hash-routed views
css/app.css         design tokens, light and dark themes
js/parse.js         WhatsApp / Telegram / Meta parsers + a tiny zip reader
js/stats.js         the analysis engine and the verdict rules
js/charts.js        hand-drawn SVG charts
js/card.js          canvas renderer for the share image
js/sample.js        seeded generator for the demo chat
js/app.js           UI, routing, options, share
sw.js               offline cache (installable PWA)
test/               node:test suite for the parsers and stats
```

Some details worth a look:

- **Date-order detection.** WhatsApp writes dates in the phone's locale with no hint of the order. The parser checks for values that can only be a day or a month, and if every date is ambiguous it picks the order in which time keeps moving forward.
- **Conversations.** A silence of 6 hours starts a new conversation. That gives "who texts first", "who gets the last word" and reply times (only counted within a conversation, using the median so one overnight gap doesn't skew it).
- **Signature words.** Words scored by how much of their total use belongs to one person, weighted by frequency.
- **Not every line is a message.** Calls, view-once notices ("You received a view once message…" in desktop exports) and "Waiting for this message" placeholders are recognised, so they don't inflate message or word counts. Calls are reported on their own.
- **Safe rendering.** Names and messages are untrusted, so they only ever reach the page through `textContent`.
- **Zip without a library.** The zip central directory is read by hand and entries are inflated with `DecompressionStream('deflate-raw')`.

The interface follows a small design language: hairline borders, no shadows and big tap targets (see [docs/DESIGN.md](docs/DESIGN.md)).
Like [Unfollows](https://github.com/aastiksharma07/unfollows), it adapts that language to the project while keeping it quiet: one violet accent (people are told apart by shades of it, never a second hue), ringed letter avatars, a stats strip and a dashed drop zone.

It has three layouts:

- **Phones:** one column, a "tap to pick" drop zone, and icon-only top bar. Save as image opens the share sheet.
- **Tablets:** the same column, wider.
- **Desktop:** a two-column home, and a report with a summary column beside a grid of cards. The top bar gets labelled buttons and the options sit in one row.

## Run it locally

```bash
git clone https://github.com/aastiksharma07/receipts && cd receipts
python3 -m http.server 5173   # any static server works
```

Then open http://localhost:5173. Run the tests with Node 20 or newer:

```bash
npm test
```

## Privacy

- Files are read with the File API and processed in memory. Reload the tab and they're gone.
- Only your theme and report options are saved, in `localStorage`.
- No analytics, cookies, CDNs or external fonts.

## Licence

[MIT](LICENSE) © Aastik Sharma
