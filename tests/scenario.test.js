import test from 'node:test';
import assert from 'node:assert/strict';
import seedrandom from 'seedrandom';
import { Simulation, sampleVehicleKind } from '../server/simulation.js';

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

test('ghost probe spawns a pedestrian emerging across the vehicle lane', () => {
  const s = new Simulation(); s.configure({ population: 0, vehicles: 0, scenarios: { ghostProbe: true } });
  for (let i = 0; i < 110; i++) s.step(0.05);
  const person = s.people.find(p => p.scenario === 'ghostProbe');
  const car = s.cars.find(c => c.scenario === 'ghostProbe');
  assert.ok(person && car); assert.equal(car.axis, 'z'); assert.ok(person.route[0][0] < 22.5 && person.route[1][0] > 22.5);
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
