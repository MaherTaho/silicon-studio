import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /Programming Lab/i }).first().click();
await page.waitForTimeout(300);
console.log('initial loaded:', (await page.locator('.program-toolbar-status').innerText()).replace(/\n/g, ' '));
// run
await page.getByRole('button', { name: /^Run$/ }).click();
await page.waitForTimeout(1500);
console.log('after run status:', await page.locator('.program-success-card').innerText());
console.log('status pill:', await page.locator('.program-toolbar-status .cpu-status-pill').innerText());
// reset, set breakpoint line 3
await page.getByRole('button', { name: /^Reset$/ }).click();
await page.waitForTimeout(200);
await page.getByRole('button', { name: /Toggle breakpoint on line 3/ }).click();
await page.waitForTimeout(150);
await page.getByRole('button', { name: /^Run$/ }).click();
await page.waitForTimeout(1100);
console.log('breakpoint status:', await page.locator('.program-toolbar-status .cpu-status-pill').innerText());
console.log('breakpoint current line:', await page.locator('.gutter-line.is-current').innerText());
// step one instruction
await page.getByRole('button', { name: /^Step$/ }).click();
await page.waitForTimeout(250);
console.log('after step PC (trace?):', await page.locator('.program-toolbar-status').innerText());
// invalid syntax
const editor = page.getByLabel('Assembly source editor');
await editor.fill('LDI 17\nFOO 2');
await page.waitForTimeout(200);
console.log('invalid diagnostics:', (await page.locator('.program-diagnostics').innerText()).replace(/\n/g, ' ').slice(0,400));
console.log('assemble/load disabled:', await page.getByRole('button', { name: /^Assemble$/ }).isDisabled(), await page.getByRole('button', { name: /^Load$/ }).isDisabled());
// valid edit + assemble/load
await editor.fill('LDI 2\nloop: ADDI 1\nJMP loop');
await page.waitForTimeout(200);
console.log('valid diagnostics:', (await page.locator('.program-diagnostics').innerText()).replace(/\n/g, ' ').slice(0,200));
await page.getByRole('button', { name: /^Assemble$/ }).click();
await page.waitForTimeout(200);
console.log('assembled preview:', (await page.locator('.machine-card').innerText()).replace(/\n/g, ' ').slice(0,240));
await page.getByRole('button', { name: /^Load$/ }).click();
await page.waitForTimeout(250);
console.log('after load:', (await page.locator('.program-toolbar-status').innerText()).replace(/\n/g, ' '));
// run infinite loop then pause
await page.getByRole('button', { name: /^Run$/ }).click();
await page.waitForTimeout(900);
console.log('run loop status:', await page.locator('.program-toolbar-status .cpu-status-pill').innerText());
await page.getByRole('button', { name: /^Pause$/ }).click();
await page.waitForTimeout(250);
console.log('paused loop status:', await page.locator('.program-toolbar-status .cpu-status-pill').innerText());
console.log('history rows:', await page.locator('.cpu-trace tbody tr').count());
await page.screenshot({ path: '/tmp/programming-run.png' });
console.log(logs.join('\n') || 'no errors');
await browser.close();
