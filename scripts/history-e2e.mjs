import { chromium } from 'playwright';
import fs from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /CPU Components Lab/i }).first().click();
await page.waitForTimeout(300);
await page.locator('#component-name').fill('Hist ALU');
await page.locator('.metric-input', { hasText: 'Capacitance' }).locator('input').fill('16');
await page.getByRole('button', { name: /Save to Library/i }).click();
await page.waitForTimeout(300);
// CPU select rev1
await page.getByRole('button', { name: /CPU Lab/i }).first().click();
await page.waitForTimeout(300);
let alu = page.locator('#cpu-slot-alu');
let val = await alu.locator('option', { hasText: 'Hist ALU' }).first().getAttribute('value');
await alu.selectOption(val);
await page.waitForTimeout(200);
for (let i=0;i<4;i++) { await page.getByRole('button', { name: 'Clock edge', exact: true }).click(); await page.waitForTimeout(100); }
console.log('rev1 run:', (await page.locator('.cpu-program-status').innerText()).replace(/\n/g, ' '));
// library open -> components, edit, save rev2
await page.getByRole('button', { name: /Open Library/i }).click();
await page.waitForTimeout(250);
await page.getByRole('searchbox', { name: /Search Library/i }).fill('Hist ALU');
await page.waitForTimeout(250);
await page.locator('.library-item', { hasText: 'Hist ALU' }).first().click();
await page.waitForTimeout(150);
await page.locator('.library-detail-actions').getByRole('button', { name: /^Open$/ }).click();
await page.waitForTimeout(400);
console.log('opened comp template:', await page.locator('#component-template').inputValue());
console.log('opened name:', await page.locator('#component-name').inputValue());
await page.locator('.metric-input', { hasText: 'Capacitance' }).locator('input').fill('8');
await page.getByRole('button', { name: /Save new revision/i }).click();
await page.waitForTimeout(350);
console.log('toast:', await page.locator('.toast').allInnerTexts());
// CPU should pin rev1 and still run
await page.getByRole('button', { name: /CPU Lab/i }).first().click();
await page.waitForTimeout(350);
alu = page.locator('#cpu-slot-alu');
console.log('cpu select value after rev2:', await alu.inputValue());
console.log('cpu options:', await alu.locator('option').allInnerTexts());
await page.getByRole('button', { name: /^Reset$/ }).click();
await page.waitForTimeout(200);
for (let i=0;i<4;i++) { await page.getByRole('button', { name: 'Clock edge', exact: true }).click(); await page.waitForTimeout(100); }
console.log('pinned rev1 run:', (await page.locator('.cpu-program-status').innerText()).replace(/\n/g, ' '));
// energy should show component label with rev1? Check energy text has 'rev 1'
await page.locator('.inspector-tab', { hasText: 'Energy' }).click();
await page.waitForTimeout(250);
const energyText = (await page.locator('.inspector-body').innerText()).replace(/\n/g, ' ');
console.log('energy latched rev1:', energyText.includes('Hist ALU rev 1'));
// export
await page.getByRole('button', { name: /Open Library/i }).click();
await page.waitForTimeout(250);
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export project/i }).click()]);
await download.saveAs('/tmp/history-e2e.json');
await ctx.close();
// import clean
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page2 = await ctx2.newPage();
const logs2 = [];
page2.on('console', (m) => { if (m.type() === 'error') logs2.push(m.text()); });
page2.on('pageerror', (e) => logs2.push('pageerror: ' + e.message));
await page2.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page2.getByRole('button', { name: /Open Library/i }).click();
await page2.waitForTimeout(250);
await page2.locator('input[type=file]').setInputFiles('/tmp/history-e2e.json');
await page2.waitForTimeout(400);
console.log('import panel:', (await page2.locator('.import-panel').innerText()).slice(0,220).replace(/\n/g, ' '));
await page2.getByRole('button', { name: /Replace current project/i }).click();
await page2.waitForTimeout(500);
console.log('after import lab:', await page2.locator('.lab-heading h1').innerText());
await page2.getByRole('button', { name: /CPU Lab/i }).first().click();
await page2.waitForTimeout(350);
for (let i=0;i<4;i++) { await page2.getByRole('button', { name: 'Clock edge', exact: true }).click(); await page2.waitForTimeout(100); }
console.log('imported run:', (await page2.locator('.cpu-program-status').innerText()).replace(/\n/g, ' '));
console.log('imported alu select:', await page2.locator('#cpu-slot-alu').inputValue());
console.log('logs:', logs.join(' | ') || 'none', '|', logs2.join(' | ') || 'none');
await browser.close();
