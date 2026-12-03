// Layout at several phone shapes, in a real browser. Needs Playwright; where
// it isn't installed this file skips rather than fails, so `npm test` still
// runs the logic tests anywhere. A skip here means layout was NOT checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
import { PALETTES } from './palettes.js';

let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch { /* not installed: skip below */ }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript' };
function serve() {
  const root = new URL('.', import.meta.url).pathname;
  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://x').pathname;
      const body = await readFile(join(root, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

// Visible page sizes with the browser bars showing (the worst case, before
// fullscreen): small and large Android, an older small iPhone, and landscape.
const SHAPES = [
  { width: 360, height: 560 },
  { width: 412, height: 780 },
  { width: 375, height: 553 },
  { width: 740, height: 360 },
];

test('idle screen: nothing overlaps the sound button, at several phone shapes', { skip: !chromium && 'playwright not installed' }, async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = `http://127.0.0.1:${server.address().port}/index.html`;
    for (const shape of SHAPES) {
      await page.setViewportSize(shape);
      await page.goto(url);
      // setViewportSize can return before relayout: wait until it matches.
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [shape.width, shape.height]);
      await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
      const box = (sel) => page.$eval(sel, (el) => el.getBoundingClientRect().toJSON());
      const hint = await box('#hint');
      const sound = await box('#sound');
      const visual = await box('.visual');
      const at = `${shape.width}×${shape.height}`;
      assert.ok(hint.bottom <= sound.top, `${at}: hint ends at ${hint.bottom}, sound button starts at ${sound.top}`);
      assert.ok(visual.top >= 0, `${at}: the breathing shape is cut off at the top (${visual.top})`);
    }
  } finally {
    await browser.close();
    server.close();
  }
});

// WCAG contrast of two computed CSS colours ("rgb(r, g, b)").
function contrast(a, b) {
  const lum = (css) => {
    const [r, g, bl] = css.match(/[\d.]+/g).slice(0, 3).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The hint is the faintest text that must still be read (it has opacity), so
// it is checked as blended; 4.5 is WCAG AA for body text.
test('every colour palette keeps the text readable', { skip: !chromium && 'playwright not installed' }, async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 780 } });
    for (const name of PALETTES) {
      await page.goto(`http://127.0.0.1:${server.address().port}/index.html?palette=${name}`);
      // The hint fades in; measure where it settles, not mid-fade.
      await page.addStyleTag({ content: '* { transition: none !important; }' });
      await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
      const c = await page.evaluate(() => {
        const bg = getComputedStyle(document.body).backgroundColor;
        const hint = document.getElementById('hint');
        const fg = getComputedStyle(hint).color;
        const a = Number(getComputedStyle(hint).opacity);
        const n = (css) => css.match(/[\d.]+/g).slice(0, 3).map(Number);
        const [f, b] = [n(fg), n(bg)];
        const mixed = f.map((v, i) => Math.round(v * a + b[i] * (1 - a)));
        return { bg, label: getComputedStyle(document.getElementById('label')).color, hint: `rgb(${mixed.join(', ')})` };
      });
      assert.ok(contrast(c.label, c.bg) >= 4.5, `${name}: label contrast ${contrast(c.label, c.bg).toFixed(2)}`);
      assert.ok(contrast(c.hint, c.bg) >= 4.5, `${name}: hint contrast ${contrast(c.hint, c.bg).toFixed(2)}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
});
