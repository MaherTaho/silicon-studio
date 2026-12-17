import { chromium } from 'playwright';
const [,, url = 'http://127.0.0.1:5173', out = '/tmp/shot.png', label = '', width = '1440', height = '1000'] = process.argv;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) }, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: 'networkidle' });
if (label) {
  await page.getByRole('button', { name: new RegExp(label, 'i') }).first().click();
  await page.waitForTimeout(500);
}
await page.waitForTimeout(400);
await page.screenshot({ path: out, fullPage: false });
await browser.close();
console.log('saved', out);
