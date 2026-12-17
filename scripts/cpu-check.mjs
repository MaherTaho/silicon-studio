import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /CPU Lab/i }).first().click();
await page.waitForTimeout(400);
for (let i = 0; i < 4; i += 1) {
  await page.getByRole('button', { name: 'Clock edge', exact: true }).click();
  await page.waitForTimeout(180);
}
console.log('status:', (await page.locator('.cpu-program-status').innerText()).replace(/\n/g, ' '));
console.log('commit:', (await page.locator('.commit-card').innerText()).replace(/\n/g, ' | '));
console.log('trace rows:', await page.locator('.cpu-trace tbody tr').count());
// open why dialog via AC bit 2
const bit = page.getByRole('button', { name: /Ask why Accumulator bit 3 is/i });
await bit.click();
await page.waitForTimeout(200);
console.log('why title:', await page.locator('[role=dialog] h2').innerText());
console.log('why summary:', (await page.locator('.why-copy').innerText()).slice(0, 300).replace(/\n/g, ' '));
await page.screenshot({ path: '/tmp/cpu-why.png' });
await page.getByRole('button', { name: 'Close dialog' }).click();
// Energy tab
await page.locator('.inspector-tab', { hasText: 'Energy' }).click();
await page.waitForTimeout(200);
console.log('energy section:', (await page.locator('.inspector-body').innerText()).slice(0, 450).replace(/\n/g, ' '));
await page.getByRole('button', { name: /Save baseline/i }).click();
await page.waitForTimeout(300);
console.log('saved baseline?', (await page.locator('.inspector-body').innerText()).includes('Comparison with baseline'));
// switch ALU to compact
await page.locator('.inspector-tab', { hasText: 'Properties' }).click();
const aluSelect = page.locator('#cpu-slot-alu');
const options = await aluSelect.locator('option').allTextContents();
console.log('alu options:', options);
const compact = options.find(o => o.includes('Compact'));
const compactValue = await aluSelect.locator('option', { hasText: 'Compact ALU' }).getAttribute('value');
await aluSelect.selectOption(compactValue);
await page.waitForTimeout(300);
await page.locator('.inspector-tab', { hasText: 'Energy' }).click();
await page.waitForTimeout(300);
const body = await page.locator('.inspector-body').innerText();
console.log('comparison?', body.includes('Lower energy with identical results'), body.includes('Comparison rejected'));
console.log('comparison text:', body.slice(body.indexOf('Comparison with baseline'), body.indexOf('Comparison with baseline') + 400).replace(/\n/g, ' '));
await page.screenshot({ path: '/tmp/cpu-energy.png' });
console.log(logs.join('\n') || 'no errors');
await browser.close();
