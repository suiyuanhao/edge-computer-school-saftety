import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../server/simulation.js';

test('predicted conflict and serialized velocities remain available to the existing trajectory display', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0 }); sim.inject('E01');
  let checked = false;
  for (let i = 0; i < 130; i++) {
    sim.step(0.05);
    const state = sim.snapshot(), node = state.devices[0];
    assert.ok(state.cars.every(c => Number.isFinite(c.vx) && Number.isFinite(c.vz)));
    if (!node.conflict || node.ttc === null) continue;
    const person = state.people.find(p => p.id === node.conflict.personId);
    const car = state.cars.find(c => c.id === node.conflict.vehicleId);
    assert.ok(person && car);
    assert.ok(Math.abs(node.conflict.x - (person.x + person.vx * node.ttc)) < 0.02);
    assert.ok(Math.abs(node.conflict.z - (person.z + person.vz * node.ttc)) < 0.02);
    checked = true;
  }
  assert.ok(checked, 'injected crossing must supply a finite prediction to the original display');
});

test('stopped yielding car retains the original banner target contract', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0, speed: 36 });
  const person = sim.makePerson(0, [[-10, 2.1], [-10, 12]]); person.body.maxSpeed = 0;
  const car = sim.makeCar({ kind: 'car', x: -25, z: 2.1, axis: 'x', direction: 1, speed: 10, factor: 1, reckless: false, angle: Math.PI / 2 });
  sim.config.population = sim.config.vehicles = 1;
  for (let i = 0; i < 200; i++) sim.step(0.05);
  assert.equal(car.speed, 0);
  assert.deepEqual(sim.devices[0].waitingVehicle, { personId: person.id, vehicleId: car.id });
  const serialized = sim.snapshot().cars[0];
  assert.equal(serialized.yielding, true); assert.equal(serialized.yieldingFor, person.id);
  assert.ok(Number.isFinite(serialized.yieldPoint.x) && Number.isFinite(serialized.yieldPoint.z));
});

test('camera failure clears all presentation state instead of showing stale paths or waiting targets', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0 }); sim.inject('E01');
  for (let i = 0; i < 80 && !sim.devices[0].conflict; i++) sim.step(0.05);
  assert.ok(sim.devices[0].conflict, 'test must observe an actual conflict first');
  sim.devices[0].camera = false; sim.step(0.05);
  const node = sim.snapshot().devices[0];
  assert.equal(node.level, -1); assert.equal(node.ttc, null);
  assert.equal(node.conflict, null); assert.equal(node.waitingVehicle, null); assert.equal(node.riskPair, null);
});
