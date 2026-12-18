---
name: run-portfolio
description: Run, serve, screenshot and smoke-test the portfolio website (index.html). Use when asked to start or preview the site, take a screenshot of it, check a change works in a real browser, or test the skill filter, experience tabs, Run pipeline buttons or mobile layout.
---

The site is one static file, `index.html` at the repo root (inline CSS and JS, Google Fonts only), deployed by GitHub Pages from `main`. There is no build. An agent drives it with `.claude/skills/run-portfolio/driver.mjs`: it serves the repo with `python3 -m http.server`, opens it in headless Chrome through Playwright, clicks through every interactive widget and writes screenshots.

All paths are relative to the repo root. Run every command from there.

## Prerequisites

Node 22 with a global `playwright` package, Python 3, and a Chrome binary on `PATH` (`google-chrome` here). Nothing to install in this container: the driver uses the system Chrome via `executablePath`, so `npx playwright install` is not needed. It finds `playwright` locally first, then under `npm root -g`.

## Run (agent path)

```bash
node .claude/skills/run-portfolio/driver.mjs smoke
```

Takes about 6 seconds. Prints one `PASS`/`FAIL` line per check and exits 1 on any failure. It covers:

- the hero pipeline renders 4 stages, and clicking "Transform" swaps the detail text
- skill filter: clicking `PySpark` fills the "used in" status line and highlights matching experience tabs; `Clear` resets it
- experience tabs: click, then `ArrowDown` moves to the next role
- the first project's `▶ Run pipeline` runs until the log says `Pipeline finished`
- `Copy email` puts the address from `#em` on the clipboard
- no console errors, page errors or HTTP 4xx/5xx (except `/favicon.ico`)
- no horizontal overflow at a 390px mobile width

Screenshots go to `/tmp/portfolio-shots/` (override with `SHOTS=`): `01-home`, `02-skill-filter`, `03-run-pipeline` (viewport), `04-full-desktop`, `05-full-mobile` (full page). Open them with the Read tool and look at them.

Other commands:

```bash
node .claude/skills/run-portfolio/driver.mjs shot '#projects' 1280   # viewport at a section -> /tmp/portfolio-shots/shot-1280-projects.png
node .claude/skills/run-portfolio/driver.mjs eval '[...document.querySelectorAll("nav a")].map(a=>a.textContent)'
```

`shot` with no hash takes a full-page screenshot; the second argument is the viewport width. `eval` loads the page and prints the expression's result as JSON. Each command starts and stops its own server on port 8765 (`PORT=` to change).

## Run (human path)

```bash
python3 -m http.server 8765 --bind 127.0.0.1   # then open http://127.0.0.1:8765/ ; Ctrl-C to stop
```

## Deploy

Pushing `index.html` to `main` publishes it at https://hariprasathm1611.github.io/. Run `smoke` first.

## Gotchas

- **Animations make screenshots non-deterministic.** The typing headline, the counters and the auto-cycling hero pipeline all run on timers. The driver sets `reducedMotion: 'reduce'`, which the page honours: no timers, and `Run pipeline` steps take 150ms instead of 900ms. If you drive the page some other way without it, the hero detail panel changes every 3.8s under you.
- **`/favicon.ico` always 404s.** The site has no favicon, so Chrome's automatic request logs "Failed to load resource" with no URL. The driver drops that console line and checks HTTP responses (with URLs) instead, ignoring only the favicon.
- **Clipboard needs a permission grant** in headless Chrome, or `Copy email` falls back to "Select and copy above". The driver grants `clipboard-read`/`clipboard-write` for the local origin.
- **The skill filter re-renders whole lists.** Clicking a skill rebuilds `#groups`, `#tabs`, `#panel` and `#projs`, so element handles taken before a click are stale. Re-query with a locator after each click.
- **A busy port is silently reused.** If something already serves on 8765, the driver's own server fails to bind, the readiness check succeeds against the other server, and you test whatever that one serves. Set `PORT=` if you have another server running.
- **The live site can't be reached from this container.** `URL=https://hariprasathm1611.github.io/` makes the driver skip its local server and drive that URL instead, but the proxy here refuses the github.io host with HTTP 403. Test the local file; deploy is a plain copy.

## Troubleshooting

- **`FAIL no console/page errors: http 404: <url>`**: a file that `index.html` references is missing from the repo (the `assets/` and `images/` folders are left over from the old site and unused by the current page).
- **`index.html not found: run this from the repo root`**: the driver serves the current directory. `cd` to the repo root.
