// After a deploy, a phone must run the new files, not a mix of new page and
// cached modules. Needs Playwright; skips (and checks nothing) without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { serve } from './serve-for-tests.js';

let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch { /* not installed: skip below */ }

test('a changed module reaches the phone even when the server allows caching', { skip: !chromium && 'playwright not installed' }, async () => {
  // Cached like GitHub Pages (10 minutes), which is what kept the old sound
  // on the Pixel after a deploy.
  const overrides = {};
  const server = await serve({ cacheSeconds: 600, overrides });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const base = `http://127.0.0.1:${server.address().port}/index.html`;
    await page.goto(base);
    // The worker only steers loads after it controls the page.
    const controlled = await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 5000 })
      .then(() => true, () => false);
    assert.ok(controlled, 'sw.js never took control of the page: check its registration in app.js');
    const before = await page.textContent('#build');

    // "Deploy" a new build.js, then open the page as the tester did: a new
    // ?v= on the address, which refreshes the page but not its modules.
    const fresh = (await readFile(new URL('./build.js', import.meta.url), 'utf8'))
      .replace(/BUILD = '[^']*'/, "BUILD = 'deployed-just-now'");
    overrides['/build.js'] = fresh;
    await page.goto(base + '?v=2');
    const after = await page.textContent('#build');
    assert.notEqual(before, after);
    assert.match(after, /deployed-just-now/, `still showing ${after}: a module came from the cache`);
  } finally {
    await browser.close();
    server.close();
  }
});

// Covers going offline; NOT a stalled connection (sw.js's timeout), which
// Playwright can't easily fake.
test('with the worker installed, the app still opens offline', { skip: !chromium && 'playwright not installed' }, async () => {
  const server = await serve({ cacheSeconds: 600 });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const base = `http://127.0.0.1:${server.address().port}/index.html`;
    await page.goto(base);
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 5000 });
    const online = await page.textContent('#build');
    await context.setOffline(true);
    await page.goto(base);
    assert.equal(await page.textContent('#build'), online);
    assert.equal(await page.evaluate(() => document.body.classList.contains('idle')), true, 'app did not start');
  } finally {
    await browser.close();
    server.close();
  }
});
