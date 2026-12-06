// Renders icon.svg to the PNGs the manifest and iPhone ask for. Run after
// changing icon.svg: node icons/make-icons.js (needs Playwright).
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const SIZES = { 'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180 };

const { chromium } = createRequire(import.meta.url)('playwright');
const svg = await readFile(new URL('./icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
for (const [name, size] of Object.entries(SIZES)) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await page.screenshot({ path: new URL('./' + name, import.meta.url).pathname });
  await page.close();
}
await browser.close();
