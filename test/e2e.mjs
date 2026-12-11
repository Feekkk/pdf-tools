// End-to-end check: loads the page in Chromium, adds files, builds PDFs and
// saves them to test/out. Usage: node test/e2e.mjs [baseUrl]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => join(here, 'fixtures', n);
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });
const base = process.argv[2] || 'http://127.0.0.1:8787/';

const scenarios = [
  { name: 'merge', files: ['a.pdf', 'b.pdf'] },
  { name: 'images', files: ['photo_rotated.jpg', 'photo_plain.jpg', 'alpha.png', 'banner.webp', 'anim.gif', 'pic.bmp', 'logo.svg', 'iphone.heic'] },
  { name: 'images-fit', files: ['photo_rotated.jpg', 'logo.svg'], size: 'fit', margin: 'none' },
  { name: 'docx', files: ['report.docx'] },
  { name: 'sheets', files: ['data.xlsx', 'people.csv'] },
  { name: 'pptx', files: ['deck.pptx'] },
  { name: 'text-html', files: ['notes.txt', 'page.html'] },
  { name: 'mixed', files: ['photo_plain.jpg', 'a.pdf', 'old.doc', 'people.csv'] },
  { name: 'locked', files: ['locked.pdf'], expectError: true },
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1100, height: 900 } });
const problems = [];
const requests = [];
let failed = 0;

for (const sc of scenarios) {
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`[${sc.name}] console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${sc.name}] pageerror: ${e.message}`));
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) requests.push(`[${sc.name}] ${r.method()} ${r.url()}`); });
  page.on('request', (r) => { if (r.method() !== 'GET') requests.push(`[${sc.name}] NON-GET ${r.method()} ${r.url()}`); });
  await page.goto(base);
  await page.setInputFiles('#picker', sc.files.map(fx));
  if (sc.size) await page.selectOption('#opt-size', sc.size);
  if (sc.margin) await page.selectOption('#opt-margin', sc.margin);
  await page.fill('#opt-name', sc.name);
  const t0 = Date.now();
  const dlPromise = page.waitForEvent('download', { timeout: 180000 }).catch(() => null);
  await page.click('#go');
  await page.waitForSelector('.status.ok, .status.err', { timeout: 180000 }).catch(() => {});
  const statusText = await page.textContent('#status');
  const isErr = await page.$('.status.err');
  if (sc.expectError ? !isErr : isErr) { failed++; console.log(`FAIL ${sc.name}: ${statusText}`); }
  else if (!sc.expectError) {
    const dl = await dlPromise;
    if (dl) await dl.saveAs(join(outDir, `${sc.name}.pdf`));
    console.log(`${sc.name}: ${statusText} [${Date.now() - t0}ms]`);
  } else console.log(`${sc.name}: error shown as expected -> ${statusText}`);
  if (sc.name === 'mixed') await page.screenshot({ path: join(outDir, 'ui-mixed.png'), fullPage: true });
  await page.close();
}

const page = await ctx.newPage();
await page.goto(base);
await page.screenshot({ path: join(outDir, 'ui-empty.png'), fullPage: true });
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const mp = await mobile.newPage();
await mp.goto(base);
await mp.setInputFiles('#picker', ['report.docx', 'photo_plain.jpg', 'a.pdf'].map(fx));
await mp.screenshot({ path: join(outDir, 'ui-mobile.png'), fullPage: true });

await browser.close();
console.log('\nProblems:', problems.length ? '\n' + problems.join('\n') : 'none');
console.log('Requests to other hosts or non-GET:', requests.length ? '\n' + requests.join('\n') : 'none');
process.exit(failed);
