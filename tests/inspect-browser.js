import { chromium } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text()); });
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });
  await page.waitForTimeout(8000);
  console.log(await page.evaluate(() => ({ render: window.__campusRender, state: window.__campusState?.devices?.length, text: document.body.innerText.slice(0, 400), html: document.getElementById('root')?.innerHTML.slice(0, 100) })));
  await page.screenshot({ path: 'artifacts/debug.png', fullPage: true });
} finally { await browser.close(); }
