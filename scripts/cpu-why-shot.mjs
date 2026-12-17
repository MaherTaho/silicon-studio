import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /CPU Lab/i }).first().click();
await page.waitForTimeout(300);
for (let i=0;i<4;i++) { await page.getByRole('button', { name: 'Clock edge', exact: true }).click(); await page.waitForTimeout(100); }
await page.getByRole('button', { name: /Ask why Accumulator bit 3 is/i }).click();
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('.cpu-diagram-wrap')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/cpu-why-side.png' });
await browser.close();
