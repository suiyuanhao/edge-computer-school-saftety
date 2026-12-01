import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation, collisionTime, TEMPLATES, validatePolicy } from '../server/simulation.js';
import { runChecks } from '../server/cloud.js';
import { comparePolicies } from '../server/experiment.js';

test('analytical collision prediction rejects receding and wrong-time paths', () => {
  assert.equal(collisionTime({ x: 0, z: 0, vx: 0, vz: 0 }, { x: 12, z: 0, vx: -4, vz: 0 }, 1.5), 2.625);
  assert.equal(collisionTime({ x: 0, z: 0, vx: 0, vz: 0 }, { x: 12, z: 0, vx: 4, vz: 0 }), Infinity);
});
test('seeded motion is reproducible and people move through YUKA', () => {
  const a = new Simulation(), b = new Simulation();
  const initial = a.people[0].z;
  for (let i = 0; i < 50; i++) { a.step(0.05); b.step(0.05); }
  assert.equal(a.people[0].z, b.people[0].z);
  assert.notEqual(a.people[0].z, initial);
  assert.ok(a.people.every(p => Number.isFinite(p.x) && Number.isFinite(p.z)));
});
test('after-school crowd preserves its original volume and prevents pedestrian vehicle overlap', () => {
  const s = new Simulation(); s.preset('peak');
  let overlap = false, alert = false, vehicleMoved = false;
  for (let i = 0; i < 600; i++) {
    s.step(0.05);
    alert ||= s.devices.some(d => d.level > 0);
    vehicleMoved ||= s.cars.some(c => c.speed > 0.2);
    for (const p of s.people) for (const c of s.cars) {
      const length = c.kind === 'bus' ? 7.2 : c.kind === 'bike' ? 1.6 : 4.2;
      const width = c.kind === 'bus' ? 2.25 : c.kind === 'bike' ? 0.8 : 1.85;
      const along = Math.abs(c.axis === 'x' ? p.x - c.x : p.z - c.z);
      const across = Math.abs(c.axis === 'x' ? p.z - c.z : p.x - c.x);
      if (along < length / 2 + 0.18 && across < width / 2 + 0.18) overlap = true;
    }
  }
  assert.equal(s.people.length, 110, 'the after-school crowd size should remain unchanged');
  assert.equal(s.cars.length, 16, 'the after-school traffic count should remain unchanged');
  assert.ok(alert, 'the devices should show a predicted conflict alert');
  assert.ok(vehicleMoved, 'vehicles should keep flowing between yield events');
  assert.equal(overlap, false, 'pedestrian paths should not pass through vehicle footprints');
});
test('policy hot swap preserves live state and rollback blocks replay', () => {
  const s = new Simulation(), d = s.devices[0]; const target = s.people[0]; d.lastVoice = 15;
  const policy = { deviceId: d.id, generation: 2, version: 'P2', name: '高峰', params: TEMPLATES.peak, roiVersion: 1, expiresAt: 999 };
  assert.equal(s.activatePolicy(d.id, policy), null);
  assert.equal(s.people[0], target); assert.equal(d.lastVoice, 15);
  assert.equal(s.devices[1].activeVersion, 'P1');
  assert.equal(s.rollback(d.id), null);
  assert.equal(d.activeVersion, 'P1'); assert.ok(validatePolicy(policy, d));
});
test('built-in regression checks run against actual rule implementations', () => {
  const result = runChecks();
  assert.equal(result.passed, result.total, JSON.stringify(result.results.filter(x => !x.passed)));
});
test('comparison reports reproducible event counts instead of invented gains', () => {
  const a = comparePolicies(2026), b = comparePolicies(2026);
  assert.deepEqual(a.rows, b.rows);
  assert.equal(a.safe + a.dangerous, 120);
  for (const row of a.rows) assert.equal(row.tp + row.fp + row.fn + row.tn, 120);
});
