import { chromium } from 'playwright';
import fs from 'node:fs';
const browser = await chromium.launch();
const context1 = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await context1.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
// atom
await page.getByRole('button', { name: /Add electron/i }).click();
await page.locator('#atom-name').fill('Export Silicon');
await page.getByRole('button', { name: /Save to Library/i }).click();
await page.waitForTimeout(200);
await page.getByRole('button', { name: /Continue to Semiconductor Lab/i }).first().click();
await page.waitForTimeout(250);
// material
await page.getByRole('button', { name: /^N-type$/ }).click();
await page.locator('#material-name').fill('Export Material');
await page.getByRole('button', { name: /Save to Library/i }).click();
await page.waitForTimeout(300);
// modify inverter and save a circuit copy
await page.getByRole('button', { name: /Logic Gates Lab/i }).first().click();
await page.waitForTimeout(250);
await page.getByRole('button', { name: /Modify a copy/i }).click();
await page.waitForTimeout(250);
await page.locator('.io-toggle').first().click();
await page.getByRole('button', { name: /Save circuit/i }).click();
await page.waitForTimeout(200);
const dialog = page.locator('[role=dialog]');
await dialog.locator('#save-circuit-name').fill('Export Inverter');
await dialog.getByRole('button', { name: /Save verified/i }).click();
await page.waitForTimeout(350);
// export
await page.getByRole('button', { name: /Library/i }).click();
await page.waitForTimeout(300);
const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('button', { name: /Export project/i }).click()
]);
const filePath = '/tmp/exported-silicon.json';
await download.saveAs(filePath);
console.log('export size', fs.statSync(filePath).size);
await page.getByRole('button', { name: /Close Library/i }).click();
// clean context import
await context1.close();
const context2 = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page2 = await context2.newPage();
const logs2 = [];
page2.on('console', (m) => { if (m.type() === 'error') logs2.push(m.text()); });
page2.on('pageerror', (e) => logs2.push('pageerror: ' + e.message));
await page2.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page2.getByRole('button', { name: /Library/i }).click();
await page2.waitForTimeout(250);
await page2.locator('input[type=file]').setInputFiles(filePath);
await page2.waitForTimeout(400);
console.log('import panel:', (await page2.locator('.import-panel').innerText()).slice(0, 280).replace(/\n/g, ' '));
await page2.getByRole('button', { name: /Replace current project/i }).click();
await page2.waitForTimeout(500);
console.log('after import lab:', await page2.locator('.lab-heading h1').innerText());
await page2.getByRole('button', { name: /Library/i }).click();
await page2.waitForTimeout(250);
await page2.getByRole('searchbox', { name: /Search Library/i }).fill('Export');
await page2.waitForTimeout(200);
console.log('exported items:', await page2.locator('.library-item').allInnerTexts());
await page2.locator('.library-item', { hasText: 'Export Material' }).click();
await page2.waitForTimeout(200);
console.log('material detail source mention:', (await page2.locator('.library-detail-pane').innerText()).includes('Export Silicon'));
await page2.getByRole('button', { name: /Close Library/i }).click();
await page2.getByRole('button', { name: /CPU Lab/i }).first().click();
await page2.waitForTimeout(350);
for (let i=0;i<4;i++) { await page2.getByRole('button', { name: 'Clock edge', exact: true }).click(); await page2.waitForTimeout(120); }
console.log('program after import:', (await page2.locator('.cpu-program-status').innerText()).replace(/\n/g, ' '));
console.log('logs1:', logs.join('\n') || 'no errors');
console.log('logs2:', logs2.join('\n') || 'no errors');
await browser.close();
