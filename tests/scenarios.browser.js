import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
mkdirSync('artifacts', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const errors = [], checks = [];
const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
page.on('pageerror', e => errors.push(e.message));
const action = async (type, data = {}) => {
  const response = await page.request.post(`${base}/api/action`, { data: { type, ...data } });
  const body = await response.json(); assert.ok(body.ok, body.error); return body.state;
};
try {
  await action('reset', { seed: 2026 });
  await action('config', { patch: { population: 48, vehicles: 9 } });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__campusRender?.frame > 0);
  await page.getByRole('button', { name: '立即演示急转弯', exact: true }).click();
  await page.waitForFunction(() => window.__campusState.cars.some(c => c.scenarioPhase === 'turning'));
  await action('config', { patch: { paused: true } });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'artifacts/sharp-turn.png', fullPage: true });
  const turning = await page.evaluate(() => window.__campusState.cars.find(c => c.scenario === 'sharpTurn'));
  assert.ok(turning.angle > 0 && turning.angle < Math.PI / 2);
  await action('config', { patch: { paused: false } });
  await page.waitForFunction(() => window.__campusState.cars.some(c => c.scenario === 'sharpTurn' && c.scenarioPhase === 'leaving'));
  checks.push('straight approach, short continuous turn and 90-degree exit');

  for (const direction of ['right', 'left']) {
    await action('reset', { seed: 2026 });
    await action('config', { patch: { population: 0, vehicles: 0 } });
    await page.getByRole('button', { name: `立即演示鬼探头${direction === 'left' ? '左转' : '右转'}`, exact: true }).click();
    await page.waitForFunction(() => window.__campusState.people.some(p => p.scenarioPhase === 'approach' && p.x > 10));
    await action('config', { patch: { paused: true } });
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => window.__campusState.people[0]);
    assert.ok(Math.abs(before.angle - Math.PI / 2) < 0.05);
    await page.screenshot({ path: `artifacts/ghost-straight-${direction}.png`, fullPage: true });
    await action('config', { patch: { paused: false } });
    await page.waitForFunction(() => window.__campusState.people.some(p => p.scenarioPhase === 'crossing' && Math.abs(p.angle - Math.PI / 2) > 1));
    const after = await page.evaluate(() => window.__campusState.people[0]);
    assert.ok(Math.abs(Math.abs(after.angle - before.angle) - Math.PI / 2) < 0.05);
    assert.ok(direction === 'left' ? after.vz < 0 : after.vz > 0);
    await page.waitForFunction(() => window.__campusState.cars.some(c => c.scenario === 'ghostProbe' && c.safetyStop));
    await action('config', { patch: { paused: true } });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `artifacts/ghost-${direction}-turn.png`, fullPage: true });
    assert.ok(await page.evaluate(() => window.__campusState.events.some(e => e.deviceId === 'E02' && e.type === 'danger')));
    checks.push(`pedestrian straight approach, sudden ${direction} turn, E02 danger and protected stop`);
  }

  await action('reset', { seed: 2026 });
  await action('config', { patch: { population: 0, vehicles: 0 } });
  await page.getByRole('button', { name: '立即演示摩托车', exact: true }).click();
  await page.waitForFunction(() => window.__campusState.cars.some(c => c.kind === 'motorcycle' && c.z > 13));
  await action('config', { patch: { paused: true } });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => window.__campusState.cars.find(c => c.kind === 'motorcycle').speed * 3.6 >= 35));
  await page.screenshot({ path: 'artifacts/motorcycle-scene.png', fullPage: true });
  checks.push('motorcycle rendered in E03 with highway-risk speed');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.getByRole('button', { name: /^立即演示/ }).count(), 4);
  checks.push('mobile layout and all four demonstration controls');
  assert.deepEqual(errors, []);
  writeFileSync('artifacts/scenarios-browser-result.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally { await browser.close(); }
