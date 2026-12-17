import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /Library/i }).click();
await page.waitForTimeout(500);
console.log('title', await page.locator('[role=dialog] h2').innerText());
console.log('items', await page.locator('.library-item').count());
await page.screenshot({ path: '/tmp/library.png' });
// select CMOS inverter circuit by search
await page.getByRole('searchbox', { name: /Search Library/i }).fill('CMOS inverter');
await page.waitForTimeout(300);
console.log('filtered', await page.locator('.library-item').count());
await page.locator('.library-item').first().click();
await page.waitForTimeout(300);
console.log('detail', (await page.locator('.library-detail-pane').innerText()).slice(0, 400).replace(/\n/g, ' '));
await page.screenshot({ path: '/tmp/library-detail.png' });
// close
await page.getByRole('button', { name: /Close Library/i }).click();
console.log(logs.join('\n') || 'no errors');
await browser.close();
