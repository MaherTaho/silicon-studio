import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /CPU Components Lab/i }).first().click();
await page.waitForTimeout(300);
await page.locator('#component-name').fill('Custom Low Power ALU');
const cap = page.locator('.metric-input', { hasText: 'Capacitance' }).locator('input');
await cap.fill('9');
await page.getByRole('button', { name: /Save to Library/i }).click();
await page.waitForTimeout(350);
console.log('save toast?', await page.locator('.toast').allInnerTexts());
console.log('select value:', await page.locator('#component-template').inputValue());
console.log('save button:', await page.locator('.config-actions button').first().innerText());
// switch to adder tab then back
await page.locator('.component-tab', { hasText: 'Adder' }).click();
await page.waitForTimeout(200);
console.log('adder header:', await page.locator('.bench-header h2').innerText());
await page.locator('.component-tab', { hasText: 'ALU' }).click();
await page.waitForTimeout(200);
console.log('alu header after return:', await page.locator('.bench-header h2').innerText());
// CPU select custom ALU and run
await page.getByRole('button', { name: /CPU Lab/i }).first().click();
await page.waitForTimeout(300);
const alu = page.locator('#cpu-slot-alu');
console.log('cpu alu options:', await alu.locator('option').allInnerTexts());
const val = await alu.locator('option', { hasText: 'Custom Low Power ALU' }).first().getAttribute('value');
await alu.selectOption(val);
await page.waitForTimeout(200);
for (let i=0;i<4;i++) { await page.getByRole('button', { name: 'Clock edge', exact: true }).click(); await page.waitForTimeout(100); }
console.log('result:', (await page.locator('.cpu-program-status').innerText()).replace(/\n/g, ' '));
// library open custom component
await page.getByRole('button', { name: /Library/i }).click();
await page.waitForTimeout(250);
await page.getByRole('searchbox', { name: /Search Library/i }).fill('Custom Low Power ALU');
await page.waitForTimeout(250);
console.log('found:', await page.locator('.library-item').count());
await page.locator('.library-item').first().click();
await page.waitForTimeout(150);
await page.locator('.library-detail-actions').getByRole('button', { name: /^Open$/ }).click();
await page.waitForTimeout(400);
console.log('opened lab:', await page.locator('.lab-heading h1').innerText());
console.log('opened bench header:', await page.locator('.bench-header h2').innerText());
console.log('opened template value:', await page.locator('#component-template').inputValue());
console.log(logs.join('\n') || 'no errors');
await browser.close();
