# UI Design Language

A calm, single-column, utility-first design language for small apps that people use for real tasks. It was taken from the Rent App (rent receipts and electricity bills) and refined in OTP Forwarder (a settings-and-status app inside an Android WebView).

The spirit: **plain surfaces, hairline borders, one accent colour, big tap targets, no decoration.** The interface should feel like a well-made paper form. It should be quiet, legible, and obvious to someone who is not "good with phones".

---

## 1. Principles

1. **One accent, used sparingly.** Teal marks the single primary action, the selected state, links and focus. Everything else is ink, muted grey or a hairline.
2. **Hairlines, not shadows.** Separate things with 1px `--line` borders and background shifts (`--bg` vs `--surface`). No drop shadows, gradients or blur.
3. **One column, narrow.** Content is capped at 480px and centred. On desktop it reads like a phone; on a phone it fills the screen.
4. **Big, forgiving targets.** Inputs and buttons are 46px tall; icon buttons are 40px. Rows are full-width tap areas.
5. **Say it in words.** Prefer a labelled row ("Money received · Last: 9 Dec · ₹3,000") over an unlabelled icon. Icons support text; they never replace it, except in the top bar.
6. **Numbers are the content.** Amounts are right-aligned, use tabular figures, and the total gets the one tinted highlight on the page.
7. **Nothing jumps.** Dialogs sit at a fixed spot near the top, and the theme and language are applied before first paint. Toasts slide 12px, nothing more.
8. **Works offline, owns its assets.** Fonts and libraries are bundled locally. No CDN.

---

## 2. Colour tokens

Everything references CSS variables. Never hard-code a colour in a component.

| Token | Role | Light | Dark |
|---|---|---|---|
| `--bg` | Page background | `#f5f6f8` | `#0e1013` |
| `--surface` | Cards, panels, dialogs, chips | `#ffffff` | `#16191e` |
| `--ink` | Primary text, icons | `#14171c` | `#e8eaee` |
| `--muted` | Labels, secondary text, hints | `#5d6676` | `#9aa3b0` |
| `--line` | Borders, dividers, hover/pressed fill | `#e1e4ea` | `#272c34` |
| `--accent` | Primary button, links, selected, focus | `#0f766e` | `#2dd4bf` |
| `--on-accent` | Text on accent | `#ffffff` | `#04201c` |
| `--tint` | Soft accent background (totals, highlights) | `#e8f3f1` | `#12302d` |
| `--danger` | Errors, negative amounts | `#b42318` | `#f28b82` |
| `--field` | Input background | `#ffffff` | `#0e1013` |

Rules:
- The dark accent is a **lighter** teal (`#2dd4bf`) with **dark** text on it. Don't reuse the light-theme teal in dark mode.
- Dark fields use `--bg` so they read as "sunk into" the `--surface` card.
- The toast inverts: `--ink` background with `--bg` text.
- Pressed and hover feedback on ghost controls is a `--line` fill, not an accent.
- Set `color-scheme: light|dark` in each theme so native controls match.
- Update `<meta name="theme-color">` with the theme (`#f5f6f8` / `#0e1013`), and the status-bar icon style on Android.

To re-skin for another app, change `--accent`, `--on-accent` and `--tint` only. Keep the neutrals.

---

## 3. Typography

- **Family:** `'Hind', system-ui, -apple-system, 'Noto Sans Devanagari', sans-serif`. Hind covers Latin and Devanagari in one face; bundle its woff2 files locally (400, 500, 600, 700). For a Latin-only app, system-ui alone is fine.
- **Base:** `400 16px/1.5`. Inputs are always 16px so mobile browsers don't zoom.
- **Weights:** 400 body · 500 table headers · 600 headings, labels and buttons · 700 totals and big numbers only.

| Use | Size | Weight |
|---|---|---|
| Hero line (home "lede") | 26px (23px under 360px wide), line-height 1.3, max-width 14em | 600 |
| Top-bar title, row title, card title | 18px | 600 |
| Dialog title, receipt total | 17px | 600 / 700 |
| Section heading, legend | 15px | 600 |
| Body, summaries, table body | 15–16px | 400 |
| Field labels, secondary text, links, toasts | 14px | 400 / 600 for links |
| Hints, table headers, sub-notes | 13px | 400 / 500 |
| Big numeric input | 30px, centred, letter-spacing 0.04em | 700 |

- Use `font-variant-numeric: tabular-nums` and `white-space: nowrap` on amount cells.
- Negative money is written `−₹1,000` (true minus sign) in `--danger`.
- Headings are **sentence case**. No all-caps, no letter-spaced labels.

---

## 4. Spacing, radius, size

**Spacing scale (px):** 4 · 6 · 8 · 10 · 12 · 16 · 18 · 20 · 24 · 28 · 32 · 48

- Page side padding: 16px. Bottom padding: `48px + env(safe-area-inset-bottom)`.
- Between form sections: 28px. Between fields in a row: 12px. Label to input: 4px.
- Card padding: 16px (dialogs 20px).
- Result block from the form above it: 32px.

**Radius:**

| Element | Radius |
|---|---|
| Cards, panels, dialogs, tables | 14px |
| Segmented control container | 12px |
| Inputs, buttons, icon buttons, toast | 10px |
| Segment buttons | 9px |
| Small inline icon buttons | 8px |
| Chips | 999px (pill) |
| Round delete buttons | 50% |

**Heights:** inputs and buttons 46px · segment buttons 42px · dialog buttons 40px · icon buttons 40×40 · top bar ≥ 60px · big numeric input 60px.

**Icons:** 20px inline SVG symbols, `fill: none; stroke: currentColor; stroke-width: 1.8; round caps and joins`, on a 24×24 viewBox. Small decorative icons are 14px in `--muted`. Use one `<svg>` sprite of `<symbol>`s at the top of `<body>` and reference it with `<use href="#i-name">`.

---

## 5. Layout

```
┌──────────────────────────────┐
│ ‹  Title            ⚙  ☾    │  top bar: back · title · options · theme
│                              │
│ Big friendly sentence about  │  lede (home only)
│ what this app does.          │
│ ──────────────────────────── │
│ Row title                  › │  link rows
│ secondary line               │
│ ──────────────────────────── │
│ Row title                  + │
│ ──────────────────────────── │
└──────────────────────────────┘
```

- **The lede can be live status.** In a status-style app, the home sentence says what is happening *now* and changes with the state: "Allow SMS access to start." → "OTPs are being forwarded to you." Keep it under about 8 words.
- **Container:** `.app { max-width: 480px; margin: 0 auto; padding: 0 16px ... }`.
- **Stacks:** fields inside a section sit in `.stack { display: grid; gap: 12px }`. Sub-pages get 12px of top padding under the bar (`[data-v]:not([data-v="home"])`).
- **Hash routing between "views".** Each screen is a `<section data-v="name">`, and `body[data-view]` drives what shows. The home view hides the back button.
- **Top bar:** flex row, gap 4px, `padding-top: env(safe-area-inset-top)`. The title flexes. Icon buttons are on the right. It is *not* sticky.
- **Grids:** two equal columns for paired fields (`.row`), three for triplets (`.row.three`, which stacks to one column under 360px).
- Use `viewport-fit=cover` and `env(safe-area-inset-*)` everywhere an edge is touched.

---

## 6. Components

### Link row (home navigation, settings actions)
Full-width row: title (18/600) with a muted 14px line under it, and a chevron or plus icon at the right. 18px vertical padding, with a `--line` bottom border; the list gets a top border. On hover, the title turns accent. It is used as an `<a>` for navigation or a `<button>` for actions, styled identically. The secondary line carries live status ("Last: Dec · ₹7,865 · ₹2,865 due"). For a settings row, it shows the setting's current state in a word or two: "Connected", "Off", "Not set up", "Only OTPs · any sender". A home screen of 3–5 such rows replaces a long settings form: each row opens a small sub-page.

### Section heading
`.group-h` at 15/600, with 28px above it and 10px below.

### Field
```html
<label class="field"><span>Label (₹)</span><input type="number" inputmode="decimal"></label>
```
The label is 14px muted above the input. The input is 46px tall, has a 1px `--line` border, radius 10, a `--field` background and 16px text. On focus the border turns accent (no outer glow). Number spinners are removed. **Read-only / auto-filled:** transparent background and a **dashed** border, with a 13px hint below explaining where the value came from.

### Summary line
`.sum`: a label on the left (muted) and a value on the right (`<b>`, ink, 600), 15px. Use it for "Still due ₹205" under a group of fields.

### Buttons
- `.btn`: 46px, surface background, line border, 600 weight. On hover the border goes to `--muted`.
- `.btn.primary`: accent fill with on-accent text. On hover use `filter: brightness(1.06)`. **One per screen.**
- `.btn.block`: full width, for the main action at the end of a form.
- `.link`: text-only accent button, 14/600, underlined on hover. Use it for secondary actions ("+ Money received", "History", "Download CSV"). Groups of links wrap with a gap of 4px vertical and 20px horizontal.
- `.icon-btn`: 40×40, no border, radius 10, with a `--line` fill on hover.

### Segmented control
A container with a 4px inner padding, a line border, radius 12 and a surface background, laid out as a grid of equal columns. Each segment is 42px, radius 9 and 600 weight. The selected segment (`aria-pressed="true"`) is filled accent. Use it for language, payment mode and similar 2–3 way choices, never for more than about 4.

### Chip
A pill with a line border, surface background and 14px text, with a 14px muted icon. Use it for a tappable context label like the floor name with an edit pencil.

### Panel
A surface card with a line border, radius 14, 16px padding and 12px gap. It has two uses:
- **Page options.** Hidden by default and toggled by the options (sliders) icon in the top bar, which sets `aria-expanded`. Settings that are changed rarely live here, not in the main form.
- **Attention panel.** Appears on its own only while something needs the user: a missing permission, or a paused feature. It holds one plain sentence (what's wrong and why), one button that fixes it, and optionally one hint line. When the problem is fixed, the panel disappears. Never show an "all good" panel: the lede says that.

### Hint and summary
- `.hint`: 13px muted helper text, 8px under a field or section, one or two sentences.
- `.sum`: see Summary line. Status values can take colour: "Allowed" in `--accent`, "Not allowed" in `--danger`. The word carries the meaning; the colour only reinforces it.

### Card / receipt
A surface card with a line border and radius 14.
- **Header:** title (18/600) with a muted sub-line, and a date on the right, separated by a bottom line.
- **Table:** label column on the left, amount column on the right.
  - Rows are separated by hairlines. Cell padding is 11px 8px, with 16px at the outer edges.
  - Optional 13px muted sub-notes sit under labels.
- **Total row:** `--tint` background, 17/700, no bottom border. It's the only tinted thing on the page.
- Shareable images are rendered from an off-screen copy that is always in the light theme.

### Data table (history)
It sits in a surface card and scrolls horizontally if needed.
- Text is 14px, with 10/12px cell padding. Every cell is `nowrap`.
- Header cells are muted and 500 weight. The last row has no border.
- Sub-sections are separated by an `h3` (14/600) with a top hairline.
- The empty state is a single muted sentence.
- Row actions are a 36px round "×" in muted, with a `--line` fill when pressed.
- **Status columns** use short markers so the table fits a phone: `✓` done, `…` waiting, `✗` failed (in `--danger`). Explain them in a `.hint` legend under the table.
- Tapping a row shows its full detail in a toast ("SMS not sent: carrier refused this message").
- If the data changes in the background, refresh the table every few seconds while it is on screen.
- Tighten cell padding to 10px 6px (12px at the outer edges) when four columns must fit 360px.

### Dialog
A native `<dialog>`, `min(360px, 100% − 32px)` wide, **pinned 96px from the top** so the mobile keyboard doesn't move it.
- Surface background, line border, radius 14, 20px padding. The backdrop is `rgba(0,0,0,.5)`.
- Content is a title (17/600) and a muted message, then an optional input (the big 60px numeric style for amounts) and an optional segmented choice.
- Actions are right-aligned 40px buttons, gap 8. The confirm button comes first in the DOM so Enter confirms, and `row-reverse` shows it on the right.
- Wrap it in a promise-based `ask()` helper: the app never uses `alert`/`confirm`.

### Toast
Fixed at the bottom centre, above the safe area. Inverted colours, radius 10, 14px text. It fades and rises 12px over 0.2s and disappears by itself. Use it for "saved" and "recorded" confirmations; never for errors that need a decision (use a dialog).

### Theme toggle
A moon or sun icon button in the top bar, showing the icon for the theme you'd switch *to*.
- Store the choice in localStorage.
- An inline `<head>` script sets `data-theme` before first paint. It follows `prefers-color-scheme` on the first visit.
- **Follow-system variant:** for apps that live inside a native shell, where the status bar can't follow a web toggle, drop the toggle and just mirror `prefers-color-scheme` (listening for changes).

---

## 7. Interaction & behaviour

- **Focus:** `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`. Inputs use an accent border instead.
- **Motion:** only opacity and transform transitions of ~0.2s. Everything is disabled under `prefers-reduced-motion`. Smooth scroll only when motion is allowed.
- **Remember things:** inputs persist to localStorage automatically (`data-save="key"`), and so do the last-used choices (payment mode, theme, language).
- **No Save buttons for settings.** Settings save as you type (`input` / `change`). A main button exists only when pressing it *produces* something: a receipt, a record, a test message.
- **Test buttons.** Anything that talks to the outside world (a bot, an SMS, a printer) gets a secondary "Send test …" button on its settings page. The result comes back as a toast.
- **Untrusted text** (messages, imported data, anything typed by others) is always rendered with `textContent`, never `innerHTML`.
- **Live results:** once a result is shown, it updates as inputs change. Nothing is logged until the main button is pressed.
- **Android back button:** it closes the dialog first, then the panel, then goes home, then exits.
- **Keyboard friendliness:** tapping a choice blurs the text input, so the next tap lands where the user sees it.
- **No flash:** the theme and language are set before first paint. For a non-default language, hide `.app` until the strings are swapped in.

---

## 8. Accessibility

- Every icon button has an `aria-label`. Sprite icons are `aria-hidden`.
- Toggles use `aria-pressed`, and disclosure buttons use `aria-expanded`.
- Use `<label>` wrapping every input, `<fieldset>`/`<legend>` for groups, and `<th scope="row">` in receipt tables.
- Colour is never the only signal. Negative amounts also carry a minus sign, and advance payments get their own label.
- Contrast: muted text (`#5d6676` on `#f5f6f8`) passes AA for body text. Keep any new muted tone at least that dark.
- Use `inputmode="decimal"` / `numeric` for number fields so phones show the right keyboard.

---

## 9. Copy & tone

- Short, plain, everyday words, written for a non-technical person (it was originally designed for a parent).
- Verbs on buttons: "Make receipt", "Record", "Delete", "Cancel".
- Status in sentences: "₹3,000 (UPI) recorded · ₹2,865 still due".
- Every string goes through an i18n table (`data-t` attributes plus a `t(key, vars)` function). The design must hold up in both Hindi and English text lengths.
- Money uses Indian grouping (`₹1,23,456`) via `toLocaleString('en-IN')`.

---

## 10. Starter CSS

```css
:root, [data-theme="light"] {
  color-scheme: light;
  --bg:#f5f6f8; --surface:#fff; --ink:#14171c; --muted:#5d6676; --line:#e1e4ea;
  --accent:#0f766e; --on-accent:#fff; --tint:#e8f3f1; --danger:#b42318; --field:#fff;
}
[data-theme="dark"] {
  color-scheme: dark;
  --bg:#0e1013; --surface:#16191e; --ink:#e8eaee; --muted:#9aa3b0; --line:#272c34;
  --accent:#2dd4bf; --on-accent:#04201c; --tint:#12302d; --danger:#f28b82; --field:#0e1013;
}

* { box-sizing: border-box; margin: 0; }
[hidden] { display: none !important; }
body { min-height: 100vh; background: var(--bg); color: var(--ink);
       font: 400 16px/1.5 'Hind', system-ui, -apple-system, sans-serif; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.app { max-width: 480px; margin: 0 auto; padding: 0 16px calc(48px + env(safe-area-inset-bottom)); }

.i { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor;
     stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

.bar { display: flex; align-items: center; gap: 4px; min-height: 60px; padding-top: env(safe-area-inset-top); }
.bar h1 { flex: 1; font-size: 18px; font-weight: 600; }
.icon-btn { width: 40px; height: 40px; display: grid; place-items: center; border: 0;
            border-radius: 10px; background: none; color: var(--ink); cursor: pointer; }
.icon-btn:hover { background: var(--line); }

.card { border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }

.field { display: grid; gap: 4px; font-size: 14px; color: var(--muted); }
.field input { width: 100%; height: 46px; padding: 0 12px; border: 1px solid var(--line);
               border-radius: 10px; background: var(--field); color: var(--ink); font: inherit; font-size: 16px; }
.field input:focus-visible { border-color: var(--accent); outline-offset: 0; }
input[readonly] { background: transparent; border-style: dashed; }

.btn { height: 46px; padding: 0 18px; border: 1px solid var(--line); border-radius: 10px;
       background: var(--surface); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.btn.block { width: 100%; }
.link { padding: 6px 0; border: 0; background: none; color: var(--accent);
        font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }

.seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px; padding: 4px;
       border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
.seg button { height: 42px; border: 0; border-radius: 9px; background: none; color: var(--ink);
              font: inherit; font-weight: 600; cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }

.link-row { display: flex; align-items: center; justify-content: space-between; gap: 12px;
            padding: 18px 0; border-bottom: 1px solid var(--line); color: inherit; text-decoration: none; }
.link-row strong { display: block; font-size: 18px; font-weight: 600; }
.link-row small { color: var(--muted); font-size: 14px; }

dialog { width: min(360px, calc(100% - 32px)); margin: 96px auto auto; padding: 20px;
         border: 1px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--ink); }
dialog::backdrop { background: rgba(0,0,0,.5); }

.toast { position: fixed; left: 50%; bottom: calc(20px + env(safe-area-inset-bottom));
         padding: 10px 16px; border-radius: 10px; background: var(--ink); color: var(--bg);
         font-size: 14px; opacity: 0; pointer-events: none; transform: translate(-50%, 12px);
         transition: opacity .2s, transform .2s; }
.toast.show { opacity: 1; transform: translate(-50%, 0); }

.lede { padding: 28px 0; font-size: 26px; font-weight: 600; line-height: 1.3; max-width: 14em; }
.links { border-top: 1px solid var(--line); }
.stack { display: grid; gap: 12px; }
.panel { display: grid; gap: 12px; margin-bottom: 24px; padding: 16px;
         border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
.check { display: flex; align-items: center; gap: 10px; font-size: 15px; }
.check input { width: 18px; height: 18px; accent-color: var(--accent); }
.sum { display: flex; justify-content: space-between; margin-top: 12px; font-size: 15px; color: var(--muted); }
.sum b { color: var(--ink); font-weight: 600; }
.hint { margin-top: 8px; font-size: 13px; color: var(--muted); }
.tools { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 20px; }

.history { margin-top: 8px; border: 1px solid var(--line); border-radius: 14px;
           background: var(--surface); overflow-x: auto; }
.history table { width: 100%; border-collapse: collapse; font-size: 14px; }
.history th, .history td { padding: 10px 12px; border-bottom: 1px solid var(--line);
                           text-align: left; white-space: nowrap; }
.history th { color: var(--muted); font-weight: 500; }
.history tr:last-child td { border-bottom: 0; }
.empty { padding: 16px; font-size: 14px; color: var(--muted); }

.neg { color: var(--danger); }
@media (max-width: 360px) { .row.three { grid-template-columns: 1fr; } .lede { font-size: 23px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
```

Theme bootstrap (inline in `<head>`, before the stylesheet):

```html
<script>
  (function () {
    try {
      var t = localStorage.getItem('app_theme');
      if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      document.documentElement.dataset.theme = t;
    } catch (e) { document.documentElement.dataset.theme = 'dark'; }
  })();
</script>
```

---

## 11. App icon

The one place where a gradient is allowed.
- **Tile:** an accent gradient, top-left light to bottom-right dark (`#14b8a6` → `#0f766e`).
- **Glyph:** one simple white shape that says what the app does (a chat bubble, a receipt), filled, not outlined. Keep it inside the central 66% safe zone so circle and squircle masks don't clip it.
- **Detail:** accent-coloured marks inside the glyph (e.g. three code dots).
- **Badge (optional):** one small warm badge (amber `#fcd34d`, dark-teal arrow `#134e4a`), separated from the glyph by a ring of the tile colour.
- **Android:** an adaptive icon with background, foreground and a **monochrome** layer, so themed icons on Android 13+ work. Preview it as a circle, a squircle and at 48px before shipping.

---

## 12. Hosting in an Android WebView

When the UI ships as an Android app, keep it as a local HTML page (`file:///android_asset/index.html`) with a small JavaScript bridge to native code.
- **Theme:** an app theme with `values/` and `values-night/` variants sets the status and navigation bars to `--bg` (`#f5f6f8` / `#0e1013`), with light or dark status icons. The WebView background is set to the same colour, so there is no white flash. The page follows `prefers-color-scheme` (no toggle).
- **Back button:** Android back goes to the previous hash view (`webView.canGoBack()` → `goBack()`), and only then leaves the app.
- **Lock it down:**
  - Block every navigation except the page's own `#views`, and turn off file and content access.
  - The bridge exposes only what the page needs and passes JSON strings.
- **Refresh on return:** when the activity resumes, call a `refresh()` on the page, because permissions or settings may have changed outside the app.
- **Fonts:** if Hind isn't bundled, the system font is fine for an English-only UI.

---

## 13. Don'ts

- No shadows, gradients, glassmorphism or blurred backdrops (other than the dialog dim) in the interface. App icons are the only exception.
- No second accent colour. Use status colours only for errors and negatives.
- No icon-only actions in content: icons appear alone only in the top bar.
- No `alert()`, `confirm()` or browser-default pickers where a styled dialog fits.
- No text under 13px. No inputs under 16px.
- No sticky headers, floating action buttons or bottom nav bars for apps with only a few screens.
- No external fonts or CDNs: bundle everything.
- No Save buttons on settings, and no "everything is fine" panels.
- No `innerHTML` with text you didn't write.
