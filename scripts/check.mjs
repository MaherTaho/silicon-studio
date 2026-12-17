import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
for (const label of ['Atomic Lab', 'Semiconductor Lab', 'Transistor Lab', 'Logic Gates Lab']) {
  await page.getByRole('button', { name: new RegExp(label, 'i') }).first().click();
  await page.waitForTimeout(300);
}
console.log(logs.join('\n') || 'no console errors');
await browser.close();
