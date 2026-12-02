import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
mkdirSync('artifacts', { recursive: true });
for (let attempt = 0; attempt < 30; attempt++) {
  try { const response = await fetch(`${base}/api/health`); if (response.ok) break; } catch {}
  if (attempt === 29) throw new Error(`Simulation server not ready at ${base}`);
  await new Promise(resolve => setTimeout(resolve, 500));
}
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const result = { base, errors: [], checks: [] };
let context;
try {
  context = await browser.newContext({ viewport: { width: 1512, height: 982 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', e => result.errors.push(e.message));
  const action = async (type, more = {}) => {
    const response = await page.request.post(`${base}/api/action`, { data: { type, ...more } });
    const body = await response.json(); assert.ok(body.ok, body.error); return body.state;
  };
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__campusState?.devices.length === 3);
  await action('reset', { seed: 2026 });
  await action('config', { patch: { population: 0, vehicles: 0 } });
  await action('inject', { deviceId: 'E01' });
  await page.waitForFunction(() => window.__campusState?.devices[0]?.conflict && window.__campusState.devices[0].ttc > 1, null, { timeout: 20000 });
  await action('config', { patch: { paused: true } });
  await page.waitForFunction(() => window.__campusState?.config.paused);
  await page.getByRole('button', { name: '聚焦所选边缘设备', exact: true }).click();
  await page.waitForTimeout(2200);
  const banner = page.locator('.risk-banner');
  assert.ok(await banner.isVisible(), 'the original center warning banner must remain visible');
  assert.equal(await page.locator('.scene-alert,.stop-summary').count(), 0, 'version-two replacement UI must not be introduced');
  const metrics = await page.evaluate(() => {
    const box = document.querySelector('.risk-banner').getBoundingClientRect();
    const viewport = document.querySelector('.viewport').getBoundingClientRect();
    const canvas = document.querySelector('[data-testid="campus-canvas"]');
    const copy = document.createElement('canvas'); copy.width = copy.height = 100;
    const ctx = copy.getContext('2d'); ctx.drawImage(canvas, 0, 0, 100, 100);
    const pixels = ctx.getImageData(0, 0, 100, 100).data, colors = new Set();
    for (let i = 0; i < pixels.length; i += 4) colors.add(`${pixels[i] >> 4}/${pixels[i + 1] >> 4}/${pixels[i + 2] >> 4}`);
    return { centerOffset: Math.abs(box.x + box.width / 2 - viewport.x - viewport.width / 2), colors: colors.size,
      prediction: window.__campusState.devices[0].conflict, waitingVehicle: window.__campusState.devices[0].waitingVehicle,
      cars: window.__campusState.cars.map(c => ({ id: c.id, vx: c.vx, vz: c.vz })) };
  });
  assert.ok(metrics.centerOffset < 2, 'the banner must keep its centered position');
  assert.ok(metrics.colors > 25, 'the canvas must contain a rendered 3D scene');
  assert.ok((metrics.prediction || metrics.waitingVehicle) && metrics.cars.every(c => Number.isFinite(c.vx) && Number.isFinite(c.vz)));
  await page.screenshot({ path: 'artifacts/integrated-warning-desktop.png', fullPage: true });
  result.checks.push({ name: 'original warning presentation and prediction data', ...metrics });

  const personId = metrics.prediction?.personId || metrics.waitingVehicle.personId;
  const vehicleId = metrics.prediction?.vehicleId || metrics.waitingVehicle.vehicleId;
  await page.getByLabel('观察对象').selectOption(personId);
  await page.getByRole('button', { name: '跟随观察目标' }).click();
  await page.waitForFunction(id => document.querySelector('.viewport')?.dataset.cameraMode === 'follow'
    && document.querySelector('.viewport')?.dataset.observerId === id, personId);
  await page.getByRole('button', { name: '第一人称视角' }).click();
  await page.waitForFunction(id => window.__campusView?.mode === 'firstPerson' && window.__campusView.targetId === id,
    personId);
  assert.ok(await page.locator('.observer-person').isVisible(), 'person first-person view should show its observer label');
  await page.screenshot({ path: 'artifacts/first-person-pedestrian.png' });
  await page.getByLabel('观察对象').selectOption(vehicleId);
  await page.waitForFunction(id => window.__campusView?.targetId === id, vehicleId);
  assert.ok(await page.locator('.car-cockpit').isVisible(), 'car first-person view should show the cockpit foreground');
  await page.screenshot({ path: 'artifacts/first-person-car.png' });
  await page.getByRole('button', { name: '返回全景' }).click();
  await page.waitForFunction(() => document.querySelector('.viewport')?.dataset.cameraMode === 'overview');
  result.checks.push({ name: 'selectable follow, person/vehicle first-person, return to overview', passed: true });

  await action('config', { patch: { paused: false } });
  const generation = (await action('upload')).devices[0].seenGeneration;
  await page.getByRole('tab', { name: '策略', exact: true }).click();
  await page.getByRole('button', { name: '高峰', exact: true }).click();
  await page.getByRole('button', { name: '下发并热更新', exact: true }).click();
  await page.waitForFunction(g => window.__campusState.devices[0].seenGeneration > g, generation);
  const versions = await page.evaluate(() => window.__campusState.devices.map(d => d.activeVersion));
  assert.equal(versions[1], 'P1'); assert.equal(versions[2], 'P1');
  await page.getByRole('tab', { name: '验证', exact: true }).click();
  await page.getByRole('button', { name: '运行 10 项检查' }).click();
  await page.waitForFunction(() => window.__campusState.checks?.passed === 10);
  await page.getByRole('switch', { name: '摄像头数据流', exact: true }).uncheck();
  await page.waitForFunction(() => window.__campusState.devices[0].level === -1 && window.__campusState.devices[0].conflict === null);
  await page.getByRole('switch', { name: '摄像头数据流', exact: true }).check();
  await page.getByRole('button', { name: '注入越界策略', exact: true }).click();
  await page.waitForFunction(() => window.__campusState.devices[0].updateState === 'rejected');
  result.checks.push({ name: 'per-device hot update, camera failure, invalid policy rejection', versions });

  await action('config', { patch: { population: 160, vehicles: 24, speed: 50, timeScale: 4 } });
  await page.waitForFunction(() => window.__campusState.people.filter(p => !p.injected && !p.scenario).length === 160
    && window.__campusState.cars.filter(c => !c.injected && !c.scenario).length === 24);
  await page.waitForTimeout(1800);
  await action('config', { patch: { paused: true } });
  await page.getByRole('tab', { name: '场景', exact: true }).click();
  await page.locator('.panel-body').evaluate(el => { el.scrollTop = 0; });
  await page.getByRole('button', { name: '路口全景', exact: true }).click();
  await page.waitForTimeout(1400);
  await page.screenshot({ path: 'artifacts/integrated-stress-desktop.png', fullPage: true });
  result.checks.push({ name: '160 people / 24 vehicles / 50kmh / 4x', passed: true });
  await context.close(); context = null;

  context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const mobile = await context.newPage(); mobile.on('pageerror', e => result.errors.push(e.message));
  await mobile.goto(base, { waitUntil: 'networkidle' });
  await mobile.waitForFunction(() => window.__campusState?.devices.length === 3 && document.querySelector('[data-testid="campus-canvas"]'));
  await mobile.waitForTimeout(2000);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await mobile.locator('.scene-alert,.stop-summary').count(), 0);
  const mobileTarget = await mobile.evaluate(() => window.__campusState.people[0]?.id || window.__campusState.cars[0]?.id);
  await mobile.getByLabel('观察对象').selectOption(mobileTarget);
  await mobile.getByRole('button', { name: '第一人称视角' }).click();
  await mobile.waitForFunction(id => window.__campusView?.mode === 'firstPerson' && window.__campusView.targetId === id, mobileTarget);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile observer controls must not overflow');
  await mobile.screenshot({ path: 'artifacts/first-person-mobile.png', fullPage: true });
  await mobile.screenshot({ path: 'artifacts/integrated-mobile.png', fullPage: true });
  result.checks.push({ name: 'mobile layout', passed: true });
  await mobile.request.post(`${base}/api/action`, { data: { type: 'reset', seed: 2026 } });
  assert.equal(result.errors.length, 0, result.errors.join('\n'));
  writeFileSync('artifacts/integration-results.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally { await context?.close(); await browser.close(); }
