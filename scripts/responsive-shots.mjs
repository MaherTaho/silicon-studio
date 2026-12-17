import { chromium } from 'playwright';
const browser = await chromium.launch();
for (const [name, width, height] of [['tablet', 1024, 768], ['phone', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/tmp/${name}-atomic.png` });
  console.log(name, 'body scroll:', await page.evaluate(() => ({w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, vw: innerWidth, vh: innerHeight})));
  // open inspector on tablet/phone
  const inspectorToggle = page.getByRole('button', { name: /Open inspector|Collapse inspector/i }).first();
  console.log(name, 'inspector button count', await inspectorToggle.count());
  await inspectorToggle.click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `/tmp/${name}-inspector.png` });
  // close and switch to CPU Lab
  await page.locator('.inspector-close').click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /CPU/i }).first().click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/tmp/${name}-cpu.png` });
  console.log(name, 'logs:', logs.join(' | ') || 'no errors');
  await page.close();
}
await browser.close();
