import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /CPU Lab/i }).first().click();
await page.waitForTimeout(400);
const clock = () => page.getByRole('button', { name: 'Clock edge', exact: true }).click();
const status = async () => (await page.locator('.cpu-program-status').innerText()).replace(/\n/g, ' ');
await clock(); await clock(); await clock(); await clock();
console.log('reference result:', await status());
// select faulty ALU
const alu = page.locator('#cpu-slot-alu');
const faultyValue = await alu.locator('option', { hasText: 'Faulty ALU' }).getAttribute('value');
await alu.selectOption(faultyValue);
await page.waitForTimeout(300);
const readout = (await page.locator('.cpu-program-status').innerText()).replace(/\n/g, ' ');
console.log('after faulty switch (reset):', readout);
for (let i=0;i<4;i++) { await clock(); await page.waitForTimeout(120); }
console.log('faulty ALU result:', await status());
const commit = (await page.locator('.commit-card').innerText()).replace(/\n/g, ' | ');
console.log('faulty commit:', commit.slice(0,180));
// restore reference ALU
const refValue = await alu.locator('option', { hasText: 'Reference ALU' }).getAttribute('value');
await alu.selectOption(refValue);
await page.waitForTimeout(250);
for (let i=0;i<4;i++) { await clock(); await page.waitForTimeout(120); }
console.log('restored result:', await status());
// disable aluToAcc route
const routeRow = page.locator('.route-row', { hasText: 'ALU → ACC' });
await routeRow.locator('input[type=checkbox]').uncheck();
await page.waitForTimeout(250);
// LDI then ADDI, capture diagnostics
await clock(); await clock();
console.log('faulty wiring status:', await status());
console.log('faulty wiring commit:', (await page.locator('.commit-card').innerText()).replace(/\n/g, ' | ').slice(0, 400));
await page.locator('.inspector-tab', { hasText: 'Tests' }).click();
await page.waitForTimeout(150);
console.log('faulty wiring tests:', (await page.locator('.inspector-body').innerText()).slice(0, 500).replace(/\n/g, ' '));
await page.locator('.inspector-tab', { hasText: 'Properties' }).click();
await routeRow.locator('input[type=checkbox]').check();
await page.waitForTimeout(250);
for (let i=0;i<4;i++) { await clock(); await page.waitForTimeout(120); }
console.log('wiring restored result:', await status());
await page.screenshot({ path: '/tmp/acceptance5.png' });
console.log(logs.join('\n') || 'no errors');
await browser.close();
