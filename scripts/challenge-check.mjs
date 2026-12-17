import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.locator('.mode-btn', { hasText: 'Challenge' }).click();
await page.waitForTimeout(200);
console.log('challenge bar:', (await page.locator('.challenge-brief').innerText()).replace(/\n/g, ' '));
await page.locator('.challenge-brief').getByRole('button', { name: /Challenge center/i }).click();
await page.waitForTimeout(300);
console.log('cards:', await page.locator('.challenge-card').count());
console.log('statuses:', await page.locator('.challenge-card-status').allInnerTexts());
await page.screenshot({ path: '/tmp/challenge-center.png' });
// open nand bench
await page.locator('.challenge-card', { hasText: 'Four-NAND XOR' }).getByRole('button', { name: /Open Digital Lab bench/i }).click();
await page.waitForTimeout(400);
console.log('after bench lab:', await page.locator('.lab-heading h1').innerText());
console.log('design:', await page.locator('#digital-design-select').inputValue());
console.log('inline challenge:', (await page.locator('.inline-challenge').innerText()).replace(/\n/g, ' ').slice(0,300));
// open challenge center again from bar
await page.locator('.inline-challenge').getByRole('button', { name: /Challenge center/i }).click();
await page.waitForTimeout(250);
// energy card should be not started
console.log('energy status:', await page.locator('.challenge-card', { hasText: 'Lower energy' }).locator('.challenge-card-status').innerText());
console.log(logs.join('\n') || 'no errors');
await browser.close();
