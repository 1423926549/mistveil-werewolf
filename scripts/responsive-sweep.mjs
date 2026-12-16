import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: 'C:/Users/he142/AppData/Local/ms-playwright/chromium-1181/chrome-win/chrome.exe', headless: true });
const sizes = [
  { w: 2560, h: 1080, name: '2560' },
  { w: 1280, h: 720, name: '1280' },
  { w: 768, h: 1024, name: '768' },
  { w: 390, h: 844, name: '390' },
];
let failed = [];

for (const { w, h, name } of sizes) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('http://127.0.0.1:4318', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  let m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight }));
  console.log(name, 'landing', JSON.stringify(m), 'overflow', m.sw - m.cw);
  await page.screenshot({ path: `screenshots/responsive-landing-${name}.png`, fullPage: true });
  if (m.sw > m.cw + 1) failed.push(`${name} landing overflow ${m.sw - m.cw}`);

  await page.locator('[data-action="go-setup"]').click();
  await page.waitForTimeout(300);
  m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight }));
  console.log(name, 'setup', JSON.stringify(m), 'overflow', m.sw - m.cw);
  await page.screenshot({ path: `screenshots/responsive-setup-${name}.png`, fullPage: true });
  if (m.sw > m.cw + 1) failed.push(`${name} setup overflow ${m.sw - m.cw}`);

  await page.locator('[data-action="start-demo"]').click();
  await page.waitForSelector('.role-card');
  await page.waitForTimeout(300);
  m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight }));
  console.log(name, 'roleReveal', JSON.stringify(m), 'overflow', m.sw - m.cw);
  await page.screenshot({ path: `screenshots/responsive-role-${name}.png` });
  if (m.sw > m.cw + 1) failed.push(`${name} roleReveal overflow ${m.sw - m.cw}`);

  await page.locator('[data-action="confirm-role"]').click();
  await page.waitForFunction(() => window.__MISTVEIL__.app.prompt !== null, null, { timeout: 15000 });
  await page.waitForTimeout(350);
  m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, kind: window.__MISTVEIL__.app.prompt?.kind }));
  console.log(name, 'gamePrompt', JSON.stringify(m), 'overflow', m.sw - m.cw);
  await page.screenshot({ path: `screenshots/responsive-game-${name}.png`, fullPage: false });
  if (m.sw > m.cw + 1) failed.push(`${name} game overflow ${m.sw - m.cw}`);
  if (errs.length) failed.push(`${name} errors: ${errs.join(' | ')}`);
  await context.close();
}

await browser.close();
console.log('FAILED', failed.length ? failed : 'none');
process.exit(failed.length ? 1 : 0);
