import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /Logic Gates Lab/i }).first().click();
await page.waitForTimeout(300);
await page.locator('.inspector-tab', { hasText: 'Energy' }).click();
await page.waitForTimeout(250);
const text = (await page.locator('.inverter-energy').innerText()).replace(/\n/g, ' ');
console.log('default:', text);
console.log('has 0.50 mA', text.includes('0.50 mA'), 'has 2.50 mW', text.includes('2.50 mW'), 'has 25.0 mJ', text.includes('25.0 mJ'));
// toggle input low
await page.locator('.inverter-input-control .segmented-btn', { hasText: 'LOW' }).click();
await page.waitForTimeout(200);
const lowText = (await page.locator('.inverter-energy').innerText()).replace(/\n/g, ' ');
console.log('low:', lowText.slice(0, 800));
// change duration via range
const range = page.locator('.inverter-duration input[type=range]');
await range.evaluate((el) => { el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
await page.waitForTimeout(200);
await page.locator('.inverter-input-control .segmented-btn', { hasText: 'HIGH' }).click();
await page.waitForTimeout(200);
const changedText = (await page.locator('.inverter-energy').innerText()).replace(/\n/g, ' ');
console.log('high 20s has 50.0 mJ', changedText.includes('50.0 mJ'));
await browser.close();
