// Layout at several phone shapes, in a real browser. Needs Playwright; where
// it isn't installed this file skips rather than fails, so `npm test` still
// runs the logic tests anywhere. A skip here means layout was NOT checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';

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
