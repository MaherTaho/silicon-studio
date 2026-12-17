import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push('console: ' + m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
const labs = ['Atomic Lab','Semiconductor Lab','Transistor Lab','Logic Gates Lab','Digital Circuits Lab','CPU Components Lab','CPU Lab','Programming Lab'];
for (const lab of labs) {
  await page.getByRole('button', { name: new RegExp(lab, 'i') }).first().click();
  await page.waitForTimeout(250);
  console.log(lab, '->', (await page.locator('.lab-heading h1').innerText()));
}
console.log(logs.join('\n') || 'no console errors');
await browser.close();
