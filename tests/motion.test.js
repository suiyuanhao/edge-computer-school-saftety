import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../server/simulation.js';
import { VEHICLE_SIZE, personRadius, vehicleBounds } from '../shared/geometry.js';

function assertClear(sim, context) {
  for (let i = 0; i < sim.people.length; i++) {
    const p = sim.people[i];
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), context);
    for (let j = i + 1; j < sim.people.length; j++) {
      const other = sim.people[j];
      assert.ok(Math.hypot(p.x - other.x, p.z - other.z) >= personRadius(p) + personRadius(other) - 1e-7,
        `${context}: people ${p.id}/${other.id} at ${sim.time}`);
    }
    for (const c of sim.cars) {
      const box = vehicleBounds(c);
      const distance = Math.hypot(Math.max(0, Math.abs(p.x - c.x) - box.hx), Math.max(0, Math.abs(p.z - c.z) - box.hz));
      assert.ok(distance >= personRadius(p) - 1e-7, `${context}: person/car ${p.id}/${c.id} at ${sim.time}`);
    }
  }
  for (let i = 0; i < sim.cars.length; i++) for (let j = i + 1; j < sim.cars.length; j++) {
    const a = vehicleBounds(sim.cars[i]), b = vehicleBounds(sim.cars[j]);
    assert.ok(Math.abs(a.x - b.x) >= a.hx + b.hx - 1e-7 || Math.abs(a.z - b.z) >= a.hz + b.hz - 1e-7,
      `${context}: cars ${sim.cars[i].id}/${sim.cars[j].id} at ${sim.time}`);
  }
}

test('spawn and population changes keep all rendered body sizes apart', () => {
  for (const seed of [2026, 7, 42]) {
    const sim = new Simulation(); sim.reset(seed);
    sim.configure({ population: 160, vehicles: 24 });
    assert.equal(sim.people.length, 160); assert.equal(sim.cars.length, 24);
    assertClear(sim, `spawn seed ${seed}`);
    sim.configure({ population: 20, vehicles: 2 });
    sim.configure({ population: 160, vehicles: 24 });
    assertClear(sim, `resize seed ${seed}`);
  }
});

test('all presets and 4x high speed preserve body separation while traffic moves', () => {
  for (const preset of ['normal', 'peak', 'rain', 'blind']) {
    const sim = new Simulation(); sim.preset(preset);
    sim.configure({ timeScale: 4, speed: 50 });
    const first = sim.cars[0], initial = { x: first.x, z: first.z };
    let travelled = 0;
    for (let frame = 0; frame < 200; frame++) {
      const before = { x: first.x, z: first.z };
      sim.step(0.08); assertClear(sim, preset);
      travelled += Math.hypot(first.x - before.x, first.z - before.z);
    }
    assert.ok(travelled > 10, `${preset}: traffic did not advance from ${JSON.stringify(initial)}`);
    assert.equal(sim.people.length, sim.config.population);
  }
});

test('a yielding car reaches zero speed before a stationary pedestrian', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0, speed: 36 });
  const p = sim.makePerson(0, [[-10, 2.1], [-10, 12]]); p.body.maxSpeed = 0;
  const car = sim.makeCar({ kind: 'car', x: -25, z: 2.1, axis: 'x', direction: 1, speed: 10, factor: 1, reckless: false, angle: Math.PI / 2 });
  sim.config.population = 1; sim.config.vehicles = 1;
  for (let i = 0; i < 200; i++) { sim.step(0.05); assertClear(sim, 'yield'); }
  assert.equal(car.speed, 0); assert.equal(car.stopReason, '礼让行人');
  assert.ok(car.x + VEHICLE_SIZE.car.length / 2 < p.x - personRadius(p));
});

test('dense after-school streams continue walking after sustained congestion', () => {
  for (const population of [110, 160]) {
    const sim = new Simulation(); sim.preset('peak'); sim.configure({ population });
    let samples = 0, movingTotal = 0, speedTotal = 0;
    for (let frame = 0; frame < 1800; frame++) {
      sim.step(0.05);
      if (frame >= 1200 && frame % 100 === 99) {
        assertClear(sim, `crowd ${population}`);
        assert.equal(sim.people.length, population);
        movingTotal += sim.people.filter(p => Math.hypot(p.vx, p.vz) > 0.15).length;
        speedTotal += sim.people.reduce((sum, p) => sum + Math.hypot(p.vx, p.vz), 0);
        samples++;
      }
    }
    assert.ok(movingTotal / (samples * population) > 0.75, `${population}: the crowd became stationary`);
    assert.ok(speedTotal / (samples * population) > 0.35, `${population}: the crowd barely progressed`);
  }
});

test('maximum population survives fast motion, recycling and repeated injections', () => {
  const sim = new Simulation(); sim.reset(42);
  sim.configure({ population: 160, vehicles: 24, timeScale: 4, speed: 50, compliance: 100 });
  for (let frame = 0; frame < 375; frame++) {
    if (frame === 60) sim.inject('E01');
    if (frame === 160) sim.inject('E03');
    sim.step(0.08); assertClear(sim, 'maximum load');
  }
  assert.equal(sim.people.filter(p => !p.injected && !p.scenario).length, sim.config.population);
  assert.equal(sim.cars.filter(c => !c.injected && !c.scenario).length, sim.config.vehicles);
});

test('a pedestrian cannot walk through a stationary car', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0 });
  const c = sim.makeCar({ kind: 'car', x: -10, z: 2.1, axis: 'x', direction: 1, speed: 0, factor: 0, angle: Math.PI / 2 });
  const p = sim.makePerson(0, [[-10, -2.5], [-10, 10]]); p.body.velocity.set(0, 0, 1.4);
  sim.config.population = 1; sim.config.vehicles = 1;
  for (let i = 0; i < 300; i++) { sim.step(0.05); assertClear(sim, 'parked vehicle'); }
  assert.ok(p.z > c.z + vehicleBounds(c).hz, 'pedestrian should detour around the car');
});

test('injected hazards remain observable without passing through people, including bikes', () => {
  for (const device of ['E01', 'E02', 'E03']) {
    const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0, timeScale: 4 });
    sim.inject(device);
    let warned = false, stopped = false;
    for (let i = 0; i < 70; i++) {
      sim.step(0.08); assertClear(sim, device);
      warned ||= sim.events.some(e => e.deviceId === device && ['warning', 'danger'].includes(e.type));
      const safetyStop = sim.cars.some(c => c.safetyStop);
      stopped ||= safetyStop;
      if (safetyStop && device === 'E01') {
        const node = sim.devices.find(d => d.id === device);
        assert.ok(node.protectiveStop, 'protective intervention should remain visible');
        assert.equal(node.ttc, null, 'a protected stop must not fabricate a zero collision time');
      }
    }
    assert.ok(warned, `${device}: missing hazard warning`);
    if (device !== 'E03') assert.ok(stopped, `${device}: injected crossing should cause a safety stop`);
  }
});

test('a blocked vehicle entry stays within the road edge until the loop is clear', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0, speed: 22 });
  const car = { kind: 'car', x: 55, z: 2.1, axis: 'x', direction: 1, speed: 5, factor: 1,
    reckless: true, brake: false, angle: Math.PI / 2 };
  const blocker = { kind: 'car', x: -55.1, z: 2.1, axis: 'x', direction: -1, speed: 0, factor: 0,
    reckless: true, brake: false, angle: -Math.PI / 2 };
  sim.cars.push(car, blocker);
  sim.advance(0.08);
  assert.ok(Math.abs(car.x - 55.1) < 1e-7);
  assert.equal(car.speed, 0);
  assert.equal(car.stopReason, '等待入场');
  sim.cars = [car];
  sim.advance(0.08);
  assert.ok(car.x < 0, 'the waiting vehicle should re-enter after the entry clears');
});

test('a forced vehicle spawn fails instead of drifting beyond the road', () => {
  const sim = new Simulation(); sim.configure({ population: 0, vehicles: 0 });
  let checks = 0; sim.carSpace = () => { checks++; return false; };
  const result = sim.makeCar({ kind: 'motorcycle', x: 24.5, z: -32, axis: 'z', direction: 1,
    speed: 10.5, factor: 1, reckless: true, injected: true, scenario: 'highSpeedMotorcycle' });
  assert.equal(result, null);
  assert.equal(sim.cars.length, 0);
  assert.ok(checks <= 9, `entry search should stay local; checked ${checks} positions`);
});

test('simultaneous special scenarios preserve body separation in background traffic at 4x speed', () => {
  for (const seed of [2026, 42]) {
    const sim = new Simulation(); sim.reset(seed);
    sim.configure({ timeScale: 4, speed: 50, scenarios: {
      highSpeedMotorcycle: true, ghostProbe: true, sharpTurn: true, blindSpot: true,
    } });
    for (let frame = 0; frame < 200; frame++) {
      sim.step(0.08); assertClear(sim, `special scenarios seed ${seed}`);
    }
    assert.ok(sim.events.some(e => e.detail === '急转弯'));
    assert.ok(sim.events.some(e => e.detail === '高速摩托'));
  }
});
