// Installing the app (#19). An installed web app's address is permanent: a
// phone keeps the id and start_url it installed with, so changing either
// makes a second app or strands the old one. These tests pin them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, access } from 'node:fs/promises';
import { serve } from './serve-for-tests.js';

let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch { /* not installed: browser tests skip below */ }

const file = (p) => new URL('./' + p, import.meta.url);
const manifest = JSON.parse(await readFile(file('manifest.webmanifest'), 'utf8'));

test('the manifest keeps the address phones installed from', () => {
  // Both resolve against the manifest, i.e. https://dondino-go.github.io/breathing-app/
  assert.equal(manifest.id, './', 'id changed: installed phones would see a different app');
  assert.equal(manifest.start_url, './', 'start_url changed: only change it together with a fixed id');
});

test('the entry page still exists and links the manifest', async () => {
  const html = await readFile(file('index.html'), 'utf8');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="([^"]+)">/);
  await access(file(html.match(/<link rel="apple-touch-icon" href="([^"]+)">/)[1]));
});

// Reads the size from the PNG header, so a mislabelled icon fails here
// rather than being silently skipped by Chrome's install check.
async function pngSize(path) {
  const b = await readFile(file(path));
  assert.equal(b.toString('ascii', 1, 4), 'PNG', `${path} is not a PNG`);
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
}

test('every manifest icon exists at the size it claims, including 192 and 512', async () => {
  for (const icon of manifest.icons) assert.equal(await pngSize(icon.src), icon.sizes, icon.src);
  const sizes = manifest.icons.map((i) => i.sizes);
  // Chrome's install criteria.
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), `icons are ${sizes}`);
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'), 'no maskable icon: Android pads it in a white circle');
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const browserOpts = { skip: !chromium && 'playwright not installed' };

test('Chrome reads the manifest and its icons from the served page', browserOpts, async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    const cdp = await page.context().newCDPSession(page);
    const { url, errors, data } = await cdp.send('Page.getAppManifest');
    assert.ok(url.endsWith('/manifest.webmanifest'), url);
    assert.deepEqual(errors, []);
    assert.equal(JSON.parse(data).id, manifest.id);
    for (const icon of manifest.icons) {
      const res = await page.request.get(new URL(icon.src, url).href);
      assert.equal(res.status(), 200, icon.src);
    }
  } finally {
    await browser.close();
    server.close();
  }
});

// Playwright can't make Chrome decide the page is installable, so this fires
// a stand-in beforeinstallprompt. It checks our handling of the event, NOT
// that a real phone offers it: that needs the live site on the Pixel.
test('when Chrome offers installing, a tap on the small button prompts once and hides it', browserOpts, async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 412, height: 780 } });
    await page.addInitScript(() => localStorage.setItem('opened-in', 'browser')); // past the welcome
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
    assert.equal(await page.isVisible('#install'), false, 'button showed before Chrome offered installing');
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      window.prompts = 0;
      e.prompt = () => { window.prompts++; return Promise.resolve(); };
      e.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(e);
      window.defaulted = e.defaultPrevented;
    });
    assert.equal(await page.evaluate(() => window.defaulted), true, "Chrome's own mini-bar was not suppressed");
    assert.equal(await page.isVisible('#install'), true);
    await page.tap('#install');
    assert.equal(await page.evaluate(() => window.prompts), 1);
    assert.equal(await page.isVisible('#install'), false);
    // Weak: the footer is outside #stage, so today a tap here can't start a
    // session even without app.js's stopPropagation. It only bites if the
    // footer moves inside the stage.
    assert.equal(await page.evaluate(() => document.body.classList.contains('idle')), true, 'the tap also started a session');
  } finally {
    await browser.close();
    server.close();
  }
});

test('on an iPhone the button explains Add to Home Screen, in place of the buttons', browserOpts, async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      hasTouch: true, viewport: { width: 375, height: 553 },
      userAgent: IPHONE,
    });
    await page.addInitScript(() => localStorage.setItem('opened-in', 'browser')); // past the welcome
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
    const footerTop = () => page.$eval('footer', (el) => el.getBoundingClientRect().top);
    const before = await footerTop();
    await page.tap('#install');
    assert.match(await page.textContent('#install-help'), /Add to Home Screen/);
    assert.equal(await page.isVisible('#sound'), false);
    // Taller help would push the footer into "tap to begin".
    assert.ok(await footerTop() >= before, `footer grew upwards: ${before} → ${await footerTop()}`);
    await page.waitForTimeout(600); // the help ignores taps just after it opens
    await page.tap('#install-help');
    assert.equal(await page.isVisible('#sound'), true);
    assert.equal(await page.evaluate(() => document.body.classList.contains('idle')), true, 'the taps started a session');
  } finally {
    await browser.close();
    server.close();
  }
});

// ── The welcome: "install app" or "open in browser" ─────────────────────────

// A stand-in for Chrome's offer (see above: what it proves and what not).
const offerInstall = (page) => page.evaluate(() => {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  window.prompts = 0;
  e.prompt = () => { window.prompts++; return Promise.resolve(); };
  e.userChoice = Promise.resolve({ outcome: 'dismissed' });
  window.dispatchEvent(e);
});
const idle = (page) => page.evaluate(() => document.body.classList.contains('idle'));

async function withPage(opts, fn) {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 360, height: 640 }, ...opts });
    const page = await context.newPage();
    const url = `http://127.0.0.1:${server.address().port}/index.html`;
    await fn(page, url);
  } finally {
    await browser.close();
    server.close();
  }
}

test('no welcome where nothing can be installed (desktop, Firefox, previews)', browserOpts, () =>
  withPage({}, async (page, url) => {
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
    assert.equal(await page.isVisible('#welcome'), false);
    assert.equal(await page.isVisible('#stage'), true);
  }));

test('Android: "open in browser" goes to the app without starting a session, and is remembered', browserOpts, () =>
  withPage({}, async (page, url) => {
    await page.goto(url);
    await offerInstall(page);
    assert.equal(await page.isVisible('#welcome'), true);
    assert.equal(await page.isVisible('#stage'), false);
    assert.equal(await page.isVisible('#build'), true, 'testers need the build stamp on every screen');
    await page.tap('#welcome-browser');
    assert.equal(await page.isVisible('#welcome'), false);
    assert.equal(await page.isVisible('#stage'), true);
    await page.waitForTimeout(700); // past the stage's quiet moment, so a stray click would have acted
    assert.equal(await idle(page), true, 'the tap on "open in browser" also started a session');
    await page.reload();
    await offerInstall(page);
    assert.equal(await page.isVisible('#welcome'), false, 'asked again after "open in browser"');
    assert.equal(await page.isVisible('#install'), true, 'the small button is the way back to installing');
  }));

test('Android: "install app" opens Chrome\'s prompt once, with the app behind it', browserOpts, () =>
  withPage({}, async (page, url) => {
    await page.goto(url);
    await offerInstall(page);
    await page.tap('#welcome-install');
    assert.equal(await page.evaluate(() => window.prompts), 1);
    assert.equal(await page.isVisible('#welcome'), false);
    await page.waitForTimeout(700);
    assert.equal(await idle(page), true, 'the tap on "install app" also started a session');
  }));

test('Android: the welcome never interrupts a session already under way', browserOpts, () =>
  withPage({}, async (page, url) => {
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
    await page.tap('#stage');
    assert.equal(await idle(page), false);
    await offerInstall(page);
    assert.equal(await page.isVisible('#welcome'), false);
  }));

test('iPhone: the welcome shows at once, and "install app" explains the Share menu in place', browserOpts, () =>
  withPage({ userAgent: IPHONE, viewport: { width: 375, height: 553 } }, async (page, url) => {
    await page.goto(url);
    assert.equal(await page.isVisible('#welcome'), true);
    await page.tap('#welcome-install');
    assert.match(await page.textContent('#welcome-note'), /Add to Home Screen/);
    assert.equal(await page.isVisible('#welcome'), true, 'the instructions closed with the welcome');
    await page.tap('#welcome-browser');
    assert.equal(await page.isVisible('#stage'), true);
  }));

test('the installed app opens straight into the app', browserOpts, () =>
  withPage({ userAgent: IPHONE }, async (page, url) => {
    // Playwright can't open a page as an installed app; this fakes the
    // display-mode check the app asks, so it tests our reading of it only.
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q === '(display-mode: standalone)' ? { matches: true } : real(q));
    });
    await page.goto(url);
    // An iPhone, which otherwise shows the welcome and button at once. (An
    // installed app on Android gets no beforeinstallprompt, so no offer here.)
    await page.waitForFunction(() => document.getElementById('hint').textContent !== '');
    assert.equal(await page.isVisible('#welcome'), false);
    assert.equal(await page.isVisible('#install'), false);
  }));
