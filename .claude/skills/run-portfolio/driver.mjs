#!/usr/bin/env node
// Headless driver for the single-file portfolio site (index.html at repo root).
// Serves the repo over HTTP, opens it in headless Chrome via Playwright, and
// exercises the interactive widgets. Run from the repo root:
//
//   node .claude/skills/run-portfolio/driver.mjs smoke            # full flow + screenshots
//   node .claude/skills/run-portfolio/driver.mjs shot [#hash] [w]  # one full-page screenshot
//   node .claude/skills/run-portfolio/driver.mjs eval '<js expr>'  # evaluate in the page, print JSON
//
// Env: SHOTS (default /tmp/portfolio-shots), PORT (default 8765),
//      CHROME (default: first of google-chrome / chromium found on PATH),
//      URL (skip the local server and drive this URL instead, e.g. the live site).

import { createRequire } from 'node:module';
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const SHOTS = process.env.SHOTS || '/tmp/portfolio-shots';
const PORT = +(process.env.PORT || 8765);
const ROOT = process.cwd();
mkdirSync(SHOTS, { recursive: true });

const which = c => { try { return execSync(`command -v ${c}`).toString().trim(); } catch { return ''; } };
const CHROME = process.env.CHROME || which('google-chrome') || which('chromium') || which('chromium-browser') || undefined;

if (!process.env.URL && !existsSync(path.join(ROOT, 'index.html'))) {
  console.error('index.html not found: run this from the repo root'); process.exit(2);
}

async function serve() {
  if (process.env.URL) return { url: process.env.URL, stop() {} };
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  const url = `http://127.0.0.1:${PORT}/`;
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(url); if (r.ok) return { url, stop: () => srv.kill() }; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  srv.kill(); throw new Error(`server did not come up on ${url} (port busy?)`);
}

async function open(width = 1280, height = 800, opts = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width, height }, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  // "Failed to load resource" console lines carry no URL; log failed responses with their URL instead.
  // /favicon.ico is ignored: the site has none, so Chrome's automatic request always 404s.
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`http ${r.status()}: ${r.url()}`); });
  page.on('requestfailed', r => errors.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
  return { browser, ctx, page, errors };
}

const shot = async (page, name, full = true) => {
  const f = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: f, fullPage: full });
  console.log('screenshot', f);
};
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) process.exitCode = 1; };

async function smoke() {
  const s = await serve();
  // reducedMotion: stops the typing loop, counters and auto-cycling pipeline,
  // so screenshots are deterministic and the Run-pipeline steps take 150ms not 900ms.
  const { browser, ctx, page, errors } = await open(1280, 800, { reducedMotion: 'reduce' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(s.url).origin });
  try {
    await page.goto(s.url, { waitUntil: 'networkidle' });
    check(await page.locator('#stages .st').count() === 4, 'hero pipeline renders 4 stages');
    await shot(page, '01-home', false);

    // Hero pipeline: click "Transform" -> detail panel swaps content
    await page.locator('#stages .st').nth(2).click();
    check(/PySpark/.test(await page.locator('#det').innerText()), 'Transform stage shows its detail');

    // Skill filter: click PySpark -> status bar lists where it is used, non-matching cards dim
    await page.locator('#groups .sk[data-s="PySpark"]').click();
    const status = await page.locator('#status').innerText();
    check(status.startsWith('PySpark · used in:'), 'skill filter status: ' + status.split('\n')[0]);
    check(await page.locator('#tabs .tab.match').count() > 0, 'experience tabs highlight matches');
    await page.locator('#skills').scrollIntoViewIfNeeded();
    await shot(page, '02-skill-filter', false);
    await page.locator('#clr').click();
    check((await page.locator('#status').innerText()) === '', 'Clear resets the filter');

    // Experience tabs: click, then arrow-key navigation
    const tabs = page.locator('#tabs .tab');
    await tabs.nth(1).click();
    const r1 = await page.locator('#panel h3').innerText();
    await page.keyboard.press('ArrowDown');
    const r2 = await page.locator('#panel h3').innerText();
    check(r1 !== r2, `tab click + ArrowDown switch panel (${r1} -> ${r2})`);

    // Projects: Run pipeline animates the log until finished
    const run = page.locator('#projs .run').first();
    await run.scrollIntoViewIfNeeded();
    await run.click();
    await page.waitForFunction(() => document.getElementById('l0').textContent.includes('Pipeline finished'), null, { timeout: 15000 });
    check((await run.innerText()).includes('Run again'), 'Run pipeline completes');
    await shot(page, '03-run-pipeline', false);

    // Contact: Copy email
    await page.locator('#cp').click();
    await page.waitForTimeout(200);
    const em = await page.locator('#em').innerText();
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    check(clip === em, 'Copy email puts the address on the clipboard');

    await shot(page, '04-full-desktop');
    check(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } finally { await browser.close(); }

  // Mobile layout
  const m = await open(390, 844, { reducedMotion: 'reduce', isMobile: true, deviceScaleFactor: 2 });
  try {
    await m.page.goto(s.url, { waitUntil: 'networkidle' });
    const overflow = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `no horizontal overflow on 390px (${overflow}px)`);
    await shot(m.page, '05-full-mobile');
  } finally { await m.browser.close(); s.stop(); }
}

async function oneShot(hash = '', width = '1280') {
  const s = await serve();
  const { browser, page, errors } = await open(+width, 800, { reducedMotion: 'reduce' });
  try {
    await page.goto(s.url + hash, { waitUntil: 'networkidle' });
    await shot(page, `shot-${width}${hash.replace('#', '-')}`, !hash);
    if (errors.length) console.log(errors.join('\n'));
  } finally { await browser.close(); s.stop(); }
}

async function evalExpr(expr) {
  const s = await serve();
  const { browser, page } = await open(1280, 800, { reducedMotion: 'reduce' });
  try {
    await page.goto(s.url, { waitUntil: 'networkidle' });
    console.log(JSON.stringify(await page.evaluate(expr), null, 2));
  } finally { await browser.close(); s.stop(); }
}

const [cmd = 'smoke', ...args] = process.argv.slice(2);
const cmds = { smoke, shot: oneShot, eval: evalExpr };
if (!cmds[cmd]) { console.error('usage: driver.mjs smoke | shot [#hash] [width] | eval <js>'); process.exit(2); }
await cmds[cmd](...args);
