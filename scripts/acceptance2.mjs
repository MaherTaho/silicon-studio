import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /Transistor Lab/i }).first().click();
await page.waitForTimeout(300);
// default NMOS valid? save
console.log('nmos status:', (await page.locator('.toolbar-status').innerText()).replace(/\n/g, ' '));
console.log('nmos tests:', (await page.locator('.bench-status-row').innerText()).replace(/\n/g, ' '));
await page.getByRole('button', { name: /Save to Library/i }).click();
await page.waitForTimeout(300);
// PMOS switch + compatible materials
await page.getByRole('button', { name: /^PMOS$/ }).click();
await page.getByRole('button', { name: /Use compatible materials/i }).click();
await page.locator('#transistor-name').fill('My saved PMOS');
await page.waitForTimeout(200);
console.log('pmos status:', (await page.locator('.toolbar-status').innerText()).replace(/\n/g, ' '));
console.log('pmos diagnostics count:', await page.locator('.diagnostic-list .info-note').count());
// equal S/D quick test
await page.getByRole('button', { name: /^Equal S\/D$/ }).click();
await page.waitForTimeout(200);
console.log('equal readout:', (await page.locator('.bench-output').innerText()).replace(/\n/g, ' '));
console.log('equal summary:', (await page.locator('.bench-status-row .info-note').innerText()).replace(/\n/g, ' '));
// missing insulation
const insulatorSwitch = page.getByRole('switch', { name: /Gate insulator/i });
await insulatorSwitch.click();
await page.waitForTimeout(200);
console.log('missing insulation diagnostics:', (await page.locator('.diagnostic-list').innerText()).replace(/\n/g, ' '));
console.log('missing insulation status:', (await page.locator('.toolbar-status').innerText()).replace(/\n/g, ' '));
await insulatorSwitch.click();
await page.waitForTimeout(200);
await page.getByRole('button', { name: /Save to Library/i }).click();
await page.waitForTimeout(400);
// Logic palette should contain saved transistor names
await page.getByRole('button', { name: /Logic Gates Lab/i }).first().click();
await page.waitForTimeout(300);
const paletteText = await page.locator('.editor-palette').innerText();
console.log('palette has saved NMOS/PMOS:', paletteText.includes('My saved PMOS'), paletteText.includes('My NMOS'));
console.log(logs.join('\n') || 'no errors');
await browser.close();
