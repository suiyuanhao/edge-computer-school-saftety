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
