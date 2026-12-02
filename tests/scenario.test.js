import test from 'node:test';
import assert from 'node:assert/strict';
import seedrandom from 'seedrandom';
import { Simulation, sampleVehicleKind } from '../server/simulation.js';
import { vehicleBounds, boxesOverlap, personRadius } from '../shared/geometry.js';
import { SHARP_TURN } from '../shared/traffic-scenarios.js';

test('ordinary background traffic is sampled at an 8:2 bicycle-to-car ratio', () => {
  const rng = seedrandom('ordinary-traffic-mix');
  let bikes = 0, cars = 0;
  for (let i = 0; i < 10_000; i++) sampleVehicleKind(rng) === 'bike' ? bikes++ : cars++;
  assert.equal(bikes + cars, 10_000);
  assert.ok(Math.abs(bikes / (bikes + cars) - 0.8) < 0.01, `bike share=${bikes / (bikes + cars)}`);
});

test('each special traffic example is independently switchable', () => {
  const s = new Simulation();
  s.configure({ scenarios: { highSpeedMotorcycle: true } });
  assert.equal(s.config.scenarios.highSpeedMotorcycle, true);
  assert.equal(s.config.scenarios.ghostProbe, false);
  s.configure({ scenarios: { ghostProbe: true } });
  assert.equal(s.config.scenarios.highSpeedMotorcycle, true);
  assert.equal(s.config.scenarios.ghostProbe, true);
  s.configure({ scenarios: { highSpeedMotorcycle: false } });
  assert.equal(s.config.scenarios.highSpeedMotorcycle, false);
  assert.equal(s.config.scenarios.ghostProbe, true);
});

test('high-speed motorcycle enters at a measurable extreme speed', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { highSpeedMotorcycle: true } });
  for (let i = 0; i < 50; i++) s.step(0.05);
  const motorcycle = s.cars.find(c => c.kind === 'motorcycle' && c.scenario === 'highSpeedMotorcycle');
  assert.ok(motorcycle); assert.ok(motorcycle.speed * 3.6 >= 35);
  assert.ok(s.events.some(e => e.title === '特殊交通事件进入路口' && e.detail === '高速摩托'));
});

test('ghost probe starts with a pedestrian walking straight beside a vehicle lane', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { ghostProbe: true } });
  for (let i = 0; i < 110; i++) s.step(0.05);
  const person = s.people.find(p => p.scenario === 'ghostProbe');
  const car = s.cars.find(c => c.scenario === 'ghostProbe');
  assert.ok(person && car); assert.equal(car.axis, 'x');
  assert.equal(person.route[0][1], person.route[1][1]); assert.notEqual(person.route[1][1], person.route[2][1]);
  assert.equal(person.scenarioPhase, 'approach');
  assert.ok(s.events.some(e => e.detail === '鬼探头'));
});

test('sharp-turn example follows a curved turning path without changing the original banner contract', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { sharpTurn: true } });
  for (let i = 0; i < 170; i++) s.step(0.05);
  const turner = s.cars.find(c => c.scenario === 'sharpTurn');
  assert.ok(turner); assert.ok(Number.isFinite(turner.angle));
  assert.ok(turner.axis === 'x' || turner.axis === 'z');
  assert.ok(s.events.some(e => e.detail === '急转弯'));
});

test('blind-spot option reduces E03 detection range and disabling restores it', () => {
  const s = new Simulation();
  s.configure({ scenarios: { blindSpot: true }, obstruction: 75 }); s.devices.forEach(d => s.assess(d, 0));
  const blind = s.devices.find(d => d.id === 'E03').visibleRange;
  s.configure({ scenarios: { blindSpot: false } }); s.devices.forEach(d => s.assess(d, 0));
  const clear = s.devices.find(d => d.id === 'E03').visibleRange;
  assert.ok(blind < clear); assert.equal(clear, 13);
});

test('disabling a scheduled scenario prevents subsequent automatic injection', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { highSpeedMotorcycle: true } });
  s.step(0.05); s.configure({ scenarios: { highSpeedMotorcycle: false } });
  for (let i = 0; i < 800; i++) s.step(0.05);
  assert.equal(s.cars.filter(c => c.scenario === 'highSpeedMotorcycle').length, 0);
});

test('a special event is not reported when its required vehicle cannot spawn', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { highSpeedMotorcycle: true } });
  s.makeCar = () => null;
  assert.equal(s.injectScenario('highSpeedMotorcycle'), null);
  assert.equal(s.events.some(e => e.title === '特殊交通事件进入路口'), false);
});

test('a failed ghost-probe vehicle spawn rolls back its pedestrian', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { ghostProbe: true } });
  s.makeCar = () => null;
  assert.equal(s.injectScenario('ghostProbe'), null);
  assert.equal(s.people.some(p => p.scenario === 'ghostProbe'), false);
  assert.equal(s.events.some(e => e.title === '特殊交通事件进入路口'), false);
});

test('sharp turn stays straight until the junction, then rotates 90 degrees in under one second', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0 });
  assert.equal(s.demonstrateScenario('sharpTurn'), null);
  const car = s.cars[0]; let began = null, finished = null, previousAngle = car.angle;
  for (let i = 0; i < 200; i++) {
    s.step(0.05);
    if (car.scenarioPhase === 'approach') {
      assert.equal(car.z, SHARP_TURN.startZ); assert.equal(car.angle, Math.PI / 2);
    }
    if (car.scenarioPhase === 'turning') began ??= s.time;
    if (began !== null && car.scenarioPhase === 'leaving') finished ??= s.time;
    assert.ok(car.angle <= previousAngle + 1e-9, 'heading must change continuously in one direction');
    previousAngle = car.angle;
  }
  assert.ok(began !== null && finished !== null);
  assert.ok(finished - began < 1, `turn duration=${finished - began}`);
  assert.equal(car.angle, 0); assert.equal(car.x, 24.5);
  assert.ok(s.events.some(e => e.title.includes('突然右转')));
  assert.equal(s.cars.length, 0, 'finished actors exit instead of looping without another turn');
});

test('rotating car keeps its full body clear of an obstacle at the corner at 4x speed', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, timeScale: 4 });
  s.demonstrateScenario('sharpTurn');
  const car = s.cars[0];
  const obstacle = s.makeCar({ kind: 'bike', x: 25.8, z: 5.5, axis: 'z', angle: 0, direction: 1,
    speed: 0, factor: 0, parked: true, parkedUntil: 100, injected: true });
  assert.ok(obstacle); let stopped = false;
  for (let i = 0; i < 55; i++) {
    s.step(0.08);
    assert.equal(boxesOverlap(vehicleBounds(car), vehicleBounds(obstacle)), false);
    stopped ||= car.brake && car.speed === 0;
  }
  assert.ok(stopped, 'protection must stop the turning car before its rotated body clips the obstacle');
});

for (const direction of ['left', 'right']) test(`ghost probe suddenly turns ${direction} after a straight approach and interrupts the car`, () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0 });
  assert.equal(s.demonstrateScenario('ghostProbe', direction), null);
  const person = s.people[0], car = s.cars[0];
  assert.equal(s.cars.length, 1, 'no bus should be added to the direction-change scenario');
  const startZ = person.z; let turned = false, stopped = false, previousHeading = Math.PI / 2;
  for (let i = 0; i < 750; i++) {
    s.step(0.05);
    if (person.scenarioPhase === 'approach') { assert.equal(person.z, startZ); assert.equal(person.angle, Math.PI / 2); }
    else if (!turned && Math.abs(person.angle - previousHeading) > 1) {
      assert.ok(Math.abs(Math.abs(person.angle - previousHeading) - Math.PI / 2) < 0.05);
      assert.ok(direction === 'left' ? person.vz < 0 : person.vz > 0);
      turned = true;
    }
    if (person.scenarioPhase === 'approach') previousHeading = person.angle;
    stopped ||= car.safetyStop;
    for (const c of s.cars) {
      const b = vehicleBounds(c);
      const clearance = Math.hypot(Math.max(0, Math.abs(person.x - c.x) - b.hx), Math.max(0, Math.abs(person.z - c.z) - b.hz));
      assert.ok(clearance >= personRadius(person) - 1e-7, 'direction change must preserve body separation');
    }
  }
  assert.ok(turned && stopped);
  assert.ok(s.events.some(e => e.title.includes(direction === 'left' ? '突然左转' : '突然右转')));
  assert.ok(s.events.some(e => e.deviceId === 'E02' && ['warning', 'danger'].includes(e.type)));
  assert.equal(s.cars.length, 0); assert.equal(s.people.length, 0);
});

test('one-shot demonstrations preserve periodic switches and reject duplicate or unknown scenarios', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0 });
  assert.ok(s.demonstrateScenario('not-a-scenario'));
  assert.equal(s.demonstrateScenario('sharpTurn'), null);
  assert.equal(s.config.scenarios.sharpTurn, false);
  assert.ok(s.demonstrateScenario('sharpTurn'));
  for (let i = 0; i < 800; i++) s.step(0.05);
  assert.equal(s.cars.length, 0);
  assert.equal(s.events.filter(e => e.detail === '急转弯').length, 1);
});

test('a failed ghost probe leaves no partial actors and invalid directions are rejected', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0 });
  s.makeCar = () => null;
  assert.ok(s.demonstrateScenario('ghostProbe'));
  assert.equal(s.cars.length, 0); assert.equal(s.people.length, 0);
  assert.equal(s.events.some(e => e.title === '特殊交通事件进入路口'), false);
  assert.ok(s.demonstrateScenario('ghostProbe', 'backwards'));
});

test('sharp turn actually completes in default background traffic without trapping its leader', () => {
  for (const seed of [2026, 42, 7]) {
    const s = new Simulation(); s.reset(seed);
    assert.equal(s.demonstrateScenario('sharpTurn'), null);
    const car = s.cars.find(c => c.scenario === 'sharpTurn'); let turning = false, completed = false;
    for (let i = 0; i < 300; i++) {
      s.step(0.05);
      turning ||= car.scenarioPhase === 'turning'; completed ||= car.scenarioPhase === 'leaving';
    }
    assert.ok(turning && completed, `seed ${seed} must visibly turn in normal traffic`);
  }
});
