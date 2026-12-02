import seedrandom from 'seedrandom';
import { Vehicle, Path, FollowPathBehavior, OnPathBehavior, SeparationBehavior, Vector3 } from 'yuka';
import { SHARP_TURN, sharpTurnPose, ghostTurnPlan } from '../shared/traffic-scenarios.js';
import { personRadius, vehicleBounds, boxesOverlap, sweepBox, sweepCircle } from '../shared/geometry.js';

const JUNCTION = { x: 22.5, z: 4.2, hx: 6, hz: 7.3 };
const GAP = 0.2;
const ROAD_LIMITS = { x: 53, z: 41.5 };

export const TEMPLATES = {
  normal: { name: '常态', warning: 5, emergency: 2.5, crowd: 8, cooldown: 5 },
  peak: { name: '高峰', warning: 5.5, emergency: 3, crowd: 6, cooldown: 5 },
  protect: { name: '加强保护', warning: 6, emergency: 3.5, crowd: 4, cooldown: 3 },
};
export const DEVICE_INFO = [
  { id: 'E01', name: '教学楼出口', x: -10, z: 1, poleX: -17, poleZ: -2, radius: 10, color: '#1a9d89' },
  { id: 'E02', name: '主路交汇区', x: 21, z: 4, poleX: 15, poleZ: -2, radius: 10, color: '#4586d4' },
  { id: 'E03', name: '东侧转角', x: 23, z: 19, poleX: 17, poleZ: 17, radius: 8, color: '#c18a32' },
];
export const DEFAULT_CONFIG = {
  population: 48, vehicles: 9, speed: 22, compliance: 88, rain: 0, hour: 12,
  obstruction: 20, timeScale: 1, paused: false, roi: true, trajectories: true,
  scenarios: { highSpeedMotorcycle: false, ghostProbe: false, sharpTurn: false, blindSpot: false },
  pressure: 'normal', networkLatency: 180, packetLoss: 0, seed: 2026,
};
export const SPECIAL_SCENARIOS = {
  highSpeedMotorcycle: { name: '高速摩托', firstIn: 2, repeat: 30 },
  ghostProbe: { name: '鬼探头', firstIn: 5, repeat: 32 },
  sharpTurn: { name: '急转弯', firstIn: 8, repeat: 36 },
  blindSpot: { name: '视野盲区', firstIn: Infinity, repeat: Infinity },
};
export function sampleVehicleKind(random) { return random() < 0.8 ? 'bike' : 'car'; }

export function collisionTime(a, b, radius = 1.4, horizon = 6) {
  const dx = a.x - b.x, dz = a.z - b.z;
  const vx = a.vx - b.vx, vz = a.vz - b.vz;
  const c = dx * dx + dz * dz - radius * radius;
  if (c <= 0) return 0;
  const aa = vx * vx + vz * vz, bb = 2 * (dx * vx + dz * vz);
  if (aa < 0.0001 || bb >= 0) return Infinity;
  const discriminant = bb * bb - 4 * aa * c;
  if (discriminant < 0) return Infinity;
  const t = (-bb - Math.sqrt(discriminant)) / (2 * aa);
  return t >= 0 && t <= horizon ? t : Infinity;
}

function collisionRadius(vehicle) {
  if (vehicle.kind === 'bus') return 2.1;
  if (vehicle.kind === 'motorcycle') return 1.35;
  if (vehicle.kind === 'bike') return 1.1;
  return 1.6;
}

export function validatePolicy(candidate, device, currentTime = 0) {
  if (!candidate || candidate.deviceId !== device.id) return '目标设备不匹配';
  if (!Number.isInteger(candidate.generation) || candidate.generation <= device.seenGeneration) return '发布代次过旧 / 重放';
  if (candidate.expiresAt <= currentTime) return '策略已过期';
  if (candidate.roiVersion !== device.roiVersion) return 'ROI 版本不兼容';
  const p = candidate.params;
  if (!p || ![p.warning, p.emergency, p.crowd, p.cooldown].every(Number.isFinite)) return '参数格式错误';
  if (p.warning <= p.emergency || p.warning < 4 || p.warning > 7 || p.emergency < 2 || p.emergency > 4) return 'TTC 超出审核范围或大小关系错误';
  if (!Number.isInteger(p.crowd) || p.crowd < 3 || p.crowd > 20 || p.cooldown < 1 || p.cooldown > 10) return '人数 / 冷却参数越界';
  return null;
}

export function aggregatePayload(sim, device, id) {
  return { id, deviceId: device.id, segmentId: device.name, time: sim.time,
    people: device.people, cars: device.cars, peoplePassages: device.peoplePassages, vehiclePassages: device.vehiclePassages,
    speed: sim.config.speed, rain: sim.config.rain, obstruction: sim.config.obstruction,
    alarms: device.alarms, meanTtc: device.aggregate.samples ? +(device.aggregate.ttc / device.aggregate.samples).toFixed(2) : null,
    policyVersion: device.activeVersion, modelVersion: device.modelVersion, source: 'synthetic-ground-truth' };
}

export class Simulation {
  constructor(onEvent = () => {}) {
    this.onEvent = onEvent;
    this.reset();
  }
  reset(seed = DEFAULT_CONFIG.seed) {
    this.config = { ...DEFAULT_CONFIG, seed, scenarios: { ...DEFAULT_CONFIG.scenarios } };
    this.rng = seedrandom(String(seed));
    this.time = 0; this.seq = 0; this.people = []; this.cars = []; this.events = []; this.history = []; this.lastHistory = null;
    this.junctionAxis = null; this.junctionUntil = 0; this.junctionPriorityId = null; this.ghostTurnCount = 0;
    this.scenarioSchedule = Object.fromEntries(Object.keys(SPECIAL_SCENARIOS).map(key => [key, Infinity]));
    this.devices = DEVICE_INFO.map(d => ({ ...d, online: true, camera: true, level: 0,
      ttc: null, people: 0, cars: 0, minDistance: null, activeVersion: 'P1', desiredVersion: 'P1',
      seenGeneration: 1, generation: 1, roiVersion: 1, modelVersion: 'KIN-2',
      policy: { ...TEMPLATES.normal }, policyName: '常态', queue: 0, uploaded: 0,
      updateState: 'active', lastUpload: 0, lastVoice: -100, lastPair: null, suppressed: 0,
      alarms: 0, warningEvents: 0, nearMiss: 0, previous: null, expiresAt: Infinity,
      history: [], currentPeople: new Set(), currentCars: new Set(), peoplePassages: 0, vehiclePassages: 0,
      aggregate: { frames: 0, ttc: 0, samples: 0 },
    }));
    this.fillPopulation();
    this.addEvent('system', '仿真已启动', '三个独立路段 · 轨迹真值输入', null);
  }
  random(a, b) { return a + this.rng() * (b - a); }
  addEvent(type, title, detail = '', deviceId = null) {
    const event = { id: ++this.seq, time: this.time, type, title, detail, deviceId };
    this.events.unshift(event); this.events.length = Math.min(this.events.length, 300);
    this.onEvent(event);
    return event;
  }
  personSpace(p) {
    return this.people.every(other => Math.hypot(p.x - other.x, p.z - other.z) >= personRadius(p) + personRadius(other) + 0.08)
      && this.cars.every(c => !boxesOverlap({ ...p, hx: personRadius(p), hz: personRadius(p) }, vehicleBounds(c), GAP));
  }
  carSpace(c, exclude = null) {
    const box = vehicleBounds(c);
    return this.cars.every(other => other === exclude || !boxesOverlap(box, vehicleBounds(other), 0.65))
      && this.people.every(p => !boxesOverlap({ ...p, hx: personRadius(p), hz: personRadius(p) }, box, GAP));
  }
  makePerson(index = 0, forced = null, attempt = 0) {
    let route;
    const x = -10 + this.random(-1.6, 1.6);
    const choice = this.rng();
    if (choice < 0.55) route = [[x, -10.8], [x, -3], [x, 11.5], [this.random(-30, 2), 16]];
    else if (choice < 0.77) route = [[x, 19], [x, 10.5], [x, -4], [x, -11]];
    else if (choice < 0.9) route = [[13, -7], [18, -7], [29, -7], [36, -7]];
    else route = [[13, 19 + this.random(-1, 1)], [20, 19], [28, 19], [35, 19]];
    if (forced) {
      route = forced.map(point => [...point]);
      const dx = route[1][0] - route[0][0], dz = route[1][1] - route[0][1], length = Math.hypot(dx, dz) || 1;
      route[0][0] -= dx / length * attempt * 0.9; route[0][1] -= dz / length * attempt * 0.9;
    }
    const path = new Path(); route.forEach(([px, pz]) => path.add(new Vector3(px, 0, pz)));
    const body = new Vehicle(); body.maxSpeed = this.random(0.9, 1.65); body.maxForce = 2.8;
    const first = route[0], last = route.at(-1);
    const progress = forced ? 0 : this.rng() * (route.length - 1);
    const step = Math.min(Math.floor(progress), route.length - 2), f = progress - step;
    body.position.set(route[step][0] + (route[step + 1][0] - route[step][0]) * f, 0, route[step][1] + (route[step + 1][1] - route[step][1]) * f);
    for (let i = 0; i <= step; i++) path.advance();
    const separation = new SeparationBehavior(); separation.weight = 0.6;
    body.steering.add(separation);
    body.steering.add(new FollowPathBehavior(path, 0.9));
    body.steering.add(new OnPathBehavior(path));
    const person = { body, path, route, end: last, color: Math.floor(this.rng() * 8), height: this.random(0.9, 1.1),
      umbrella: this.rng() < this.config.rain / 100, x: body.position.x, z: body.position.z,
      vx: 0, vz: 0, angle: 0, phase: this.random(0, 6.28), backpack: this.rng() > 0.35 };
    if (!this.personSpace(person)) {
      if (attempt < 40) return this.makePerson(index, forced, attempt + 1);
      const rows = [-10.8, -8.8, -6.8, 13, 15, 17, 19];
      let placed = false;
      for (const row of rows) {
        for (let col = 0; col < 72; col++) {
          const x = -44 + col * 1.25;
          if (forced) break;
          person.x = x; person.z = row; body.position.set(x, 0, row);
          if (this.personSpace(person)) { placed = true; break; }
        }
        if (placed) break;
      }
      if (!placed) return null;
    }
    person.id = `P${++this.seq}`;
    this.people.push(person); return person;
  }
  makeCar(forced = null, attempt = 0) {
    const vertical = this.rng() < 0.28;
    const direction = this.rng() < 0.5 ? 1 : -1;
    const kind = sampleVehicleKind(this.rng);
    const riskRank = this.rng() * 100;
    const car = { kind,
      x: vertical ? (direction > 0 ? 24.5 : 20.5) : this.random(-44, 44),
      z: vertical ? this.random(-32, 32) : (direction > 0 ? 2.1 : 6.4),
      axis: vertical ? 'z' : 'x', direction, speed: this.config.speed / 3.6 * this.random(0.7, 1.15),
      factor: this.random(0.75, 1.16), vx: 0, vz: 0,
      angle: vertical ? (direction > 0 ? 0 : Math.PI) : (direction > 0 ? Math.PI / 2 : -Math.PI / 2),
      color: Math.floor(this.rng() * 7), riskRank, reckless: riskRank > this.config.compliance,
      brake: false, injected: false, ...forced };
    if (forced && attempt) {
      const position = forced[car.axis] - car.direction * attempt * 1.2;
      if (Math.abs(position) > ROAD_LIMITS[car.axis]) return null;
      car[car.axis] = position;
    }
    if (!this.carSpace(car) || (!forced && boxesOverlap(vehicleBounds(car), JUNCTION))) {
      if (attempt < 80) return this.makeCar(forced, attempt + 1);
      if (!forced) {
        const lanes = car.axis === 'x' ? [2.1, 6.4] : [20.5, 24.5];
        for (const lane of lanes) for (let col = 0; col < 54; col++) {
          car[car.axis === 'x' ? 'z' : 'x'] = lane;
          car[car.axis] = -47 + col * 1.8;
          if (!boxesOverlap(vehicleBounds(car), JUNCTION) && this.carSpace(car)) {
            car.id = `V${++this.seq}`; this.cars.push(car); return car;
          }
        }
      }
      return null;
    }
    car.id = `V${++this.seq}`;
    this.cars.push(car); return car;
  }
  fillPopulation() {
    const peopleTarget = this.config.population + this.people.filter(p => p.injected || p.scenario).length;
    while (this.people.length < peopleTarget) if (!this.makePerson()) break;
    while (this.people.length > peopleTarget) {
      const index = this.people.findLastIndex(p => !p.injected && !p.scenario);
      if (index < 0) break;
      this.people.splice(index, 1);
    }
    const vehiclesTarget = this.config.vehicles + this.cars.filter(c => c.injected || c.scenario).length;
    while (this.cars.length < vehiclesTarget) if (!this.makeCar()) break;
    while (this.cars.length > vehiclesTarget) {
      const index = this.cars.findLastIndex(c => !c.injected && !c.scenario);
      if (index < 0) break;
      this.cars.splice(index, 1);
    }
  }
  configure(patch) {
    const range = { population: [0, 160], vehicles: [0, 24], speed: [5, 50], compliance: [0, 100], rain: [0, 100],
      hour: [6, 22], obstruction: [0, 85], timeScale: [0.25, 4], networkLatency: [0, 3000], packetLoss: [0, 100] };
    for (const [key, value] of Object.entries(patch)) {
      if (key in range && Number.isFinite(Number(value))) this.config[key] = Math.max(range[key][0], Math.min(range[key][1], Number(value)));
      else if (['paused', 'roi', 'trajectories'].includes(key)) this.config[key] = !!value;
    }
    this.config.population = Math.round(this.config.population); this.config.vehicles = Math.round(this.config.vehicles);
    if (patch.scenarios && typeof patch.scenarios === 'object') {
      for (const [key, enabled] of Object.entries(patch.scenarios)) {
        if (!(key in SPECIAL_SCENARIOS) || typeof enabled !== 'boolean') continue;
        const previous = this.config.scenarios[key];
        this.config.scenarios[key] = enabled;
        if (!enabled) this.scenarioSchedule[key] = Infinity;
        else if (!previous) this.scenarioSchedule[key] = this.time + SPECIAL_SCENARIOS[key].firstIn;
      }
    }
    if ('rain' in patch) this.people.forEach(p => { p.umbrella = this.rng() < this.config.rain / 100; });
    if ('compliance' in patch) this.cars.forEach(c => { if (!c.injected) c.reckless = c.riskRank > this.config.compliance; });
    this.fillPopulation();
    this.devices.forEach(d => this.assess(d, 0));
  }
  preset(name) {
    const presets = {
      normal: { population: 42, vehicles: 8, speed: 20, rain: 0, obstruction: 20, compliance: 92, hour: 12 },
      peak: { population: 110, vehicles: 16, speed: 24, rain: 0, obstruction: 35, compliance: 80, hour: 12 },
      rain: { population: 66, vehicles: 13, speed: 24, rain: 85, obstruction: 40, compliance: 75, hour: 17 },
      blind: { population: 55, vehicles: 12, speed: 34, rain: 0, obstruction: 75, compliance: 45, hour: 16, scenarios: { blindSpot: true } },
    };
    if (presets[name]) { this.configure(presets[name]); this.config.pressure = name; this.addEvent('system', '场景切换', { normal: '日常通行', peak: '下课高峰', rain: '雨天湿滑', blind: '转角盲区' }[name]); }
  }
  inject(deviceId = 'E01') {
    const d = this.devices.find(x => x.id === deviceId) || this.devices[0];
    if (d.id === 'E03') {
      const p = this.makePerson(0, [[19.8, 19], [28, 19], [36, 19]]);
      if (p) { p.injected = true; p.body.maxSpeed = 1.5; p.body.velocity.set(1.5, 0, 0); }
      this.makeCar({ x: 24.5, z: 2, axis: 'z', direction: 1, speed: 5.5, factor: 5.5 / (this.config.speed / 3.6 * 0.8), kind: 'bike', reckless: true, injected: true, scenario: 'manual', angle: 0 });
    } else {
      const px = d.id === 'E01' ? -10 : 20;
      const person = this.makePerson(0, [[px, -2.5], [px, 10], [px, 18]]);
      if (person) { person.injected = true; person.body.velocity.set(0, 0, 1.4); person.body.maxSpeed = 1.4; }
      this.makeCar({ x: px - 20, z: 2.1, axis: 'x', direction: 1, speed: 6.3, factor: 6.3 / (this.config.speed / 3.6), reckless: true, injected: true, scenario: 'manual', kind: 'car', angle: Math.PI / 2 });
    }
    this.config.population = this.people.filter(p => !p.injected && !p.scenario).length;
    this.config.vehicles = this.cars.filter(c => !c.injected && !c.scenario).length;
    this.addEvent('test', '注入人车交会', '不礼让来车 · 固定冲突路线', d.id);
  }
  injectScenario(key, turnDirection = null) {
    if (!this.config.scenarios[key]) return null;
    let actor = null;
    if (key === 'highSpeedMotorcycle') {
      const speed = 10.5;
      actor = this.makeCar({ kind: 'motorcycle', x: 24.5, z: -32, axis: 'z', direction: 1, speed,
        factor: speed / Math.max(this.config.speed / 3.6, 0.1), reckless: true, injected: true, scenario: key, angle: 0 });
    } else if (key === 'ghostProbe') {
      const direction = turnDirection || (this.ghostTurnCount % 2 === 0 ? 'right' : 'left');
      const plan = ghostTurnPlan(direction);
      actor = this.makePerson(0, plan.route);
      const speed = plan.car.speed;
      const vehicle = actor && this.makeCar({ ...plan.car, kind: 'car',
        factor: speed / Math.max(this.config.speed / 3.6, 0.1), reckless: true, injected: true,
        scenario: key, scenarioPhase: 'approach', color: 4 });
      if (!actor || !vehicle || Math.abs(actor.x - plan.route[0][0]) > 0.1 || Math.abs(vehicle.x - plan.car.x) > 1.3) {
        this.people = this.people.filter(person => person !== actor);
        this.cars = this.cars.filter(car => car !== vehicle);
        return null;
      }
      actor.scenario = key; actor.scenarioPhase = 'approach'; actor.turnDirection = direction;
      actor.ghostLeg = 1; actor.body.maxSpeed = 1.8; actor.body.velocity.set(1.8, 0, 0);
      actor.angle = Math.PI / 2; actor.approachingCarId = vehicle.id;
      this.ghostTurnCount++;
    } else if (key === 'sharpTurn') {
      const speed = 7;
      actor = this.makeCar({ kind: 'car', x: SHARP_TURN.startX, z: SHARP_TURN.startZ, axis: 'x', direction: 1, speed,
        factor: speed / Math.max(this.config.speed / 3.6, 0.1), reckless: true, injected: true, scenario: key, angle: Math.PI / 2, color: 4 });
      if (actor) {
        actor.turnPath = true; actor.turnDistance = actor.x - SHARP_TURN.startX;
        actor.scenarioPhase = 'approach';
      }
    } else if (key === 'blindSpot') {
      this.addEvent('test', '盲区视野压力已启用', `E03 可见距离 ${Math.max(4.5, 15 - this.config.obstruction * 0.11).toFixed(1)}m`, 'E03');
      return null;
    }
    if (!actor) return null;
    this.addEvent('test', '特殊交通事件进入路口', SPECIAL_SCENARIOS[key].name, key === 'ghostProbe' || key === 'sharpTurn' ? 'E02' : 'E03');
    return actor;
  }
  demonstrateScenario(key, turnDirection = null) {
    if (!['highSpeedMotorcycle', 'ghostProbe', 'sharpTurn'].includes(key)) return '未知演示场景';
    if (turnDirection !== null && !['left', 'right'].includes(turnDirection)) return '转向必须为左转或右转';
    if (this.cars.some(c => c.scenario === key) || this.people.some(p => p.scenario === key)) return '该场景正在演示，请等待本轮结束';
    // A one-shot demonstration does not turn on the periodic scenario switch.
    const enabled = this.config.scenarios[key];
    this.config.scenarios[key] = true;
    const actor = this.injectScenario(key, turnDirection);
    this.config.scenarios[key] = enabled;
    if (!actor) return '入口被占用，请稍后重试';
    this.config.paused = false;
    if (enabled) this.scenarioSchedule[key] = this.time + SPECIAL_SCENARIOS[key].repeat;
    return null;
  }
  activatePolicy(id, candidate) {
    const d = this.devices.find(d => d.id === id);
    if (!d) return '设备不存在';
    const error = validatePolicy(candidate, d, this.time);
    if (error) { d.updateState = 'rejected'; this.addEvent('security', '策略已拒绝', error, id); return error; }
    d.previous = { policy: { ...d.policy }, activeVersion: d.activeVersion, policyName: d.policyName };
    d.policy = { ...candidate.params }; d.activeVersion = candidate.version;
    d.policyName = candidate.name; d.seenGeneration = candidate.generation; d.generation = candidate.generation;
    d.expiresAt = candidate.expiresAt; d.updateState = 'active';
    this.addEvent('policy', '策略已热更新', `${candidate.version} · ${candidate.name} · 检测持续运行`, id);
    return null;
  }
  rollback(id) {
    const d = this.devices.find(d => d.id === id);
    if (!d?.previous) return '没有可回退版本';
    const previous = d.previous; d.previous = null;
    Object.assign(d, previous, { updateState: 'rolled_back', expiresAt: Infinity });
    this.addEvent('policy', '已回退上一有效策略', `${d.activeVersion} · 保留已见发布代次 ${d.seenGeneration}`, id);
    return null;
  }
  step(dt) {
    if (this.config.paused) return;
    dt = Math.min(dt, 0.08) * this.config.timeScale;
    if (!(dt > 0)) return;
    const steps = Math.ceil(dt / 0.025);
    for (let i = 0; i < steps; i++) this.advance(dt / steps);
    this.fillPopulation();
  }
  junctionGap(c) {
    const box = vehicleBounds(c), half = c.axis === 'x' ? box.hx : box.hz;
    const edge = JUNCTION[c.axis] - c.direction * (c.axis === 'x' ? JUNCTION.hx : JUNCTION.hz);
    return (edge - c[c.axis]) * c.direction - half;
  }
  mustYieldJunction(c) {
    const priority = this.cars.find(car => car.id === this.junctionPriorityId);
    if (!priority) return c.axis !== this.junctionAxis || this.time >= this.junctionUntil;
    if (c === priority) return false;
    // Let the leader clear first; holding a car ahead of the demonstrator deadlocks the queue.
    if (c.axis === priority.axis && c.direction === priority.direction
      && (c[c.axis] - priority[c.axis]) * c.direction > 0) return false;
    return true;
  }
  updateJunction() {
    // Reserve new entries while the demonstration traverses the junction. Vehicles
    // already inside still move and all participants retain collision protection.
    const priority = this.cars.find(c => c.scenario === 'sharpTurn' && c.turnPath && c.scenarioPhase !== 'leaving')
      || this.cars.find(c => c.scenario === 'ghostProbe' && c.x > 14 && c.direction === -1);
    this.junctionPriorityId = priority?.id || null;
    if (priority) { this.junctionAxis = priority.axis; this.junctionUntil = this.time + 8; return; }
    const inside = this.cars.filter(c => !c.parked && boxesOverlap(vehicleBounds(c), JUNCTION));
    if (inside.length) { this.junctionAxis = inside[0].axis; return; }
    const approaching = this.cars.filter(c => { if (c.parked) return false; const gap = this.junctionGap(c); return gap >= 0 && gap < 14 + c.speed * c.speed / 10; });
    if (this.time < this.junctionUntil && approaching.some(c => c.axis === this.junctionAxis)) return;
    const waiting = approaching.filter(c => c.axis !== this.junctionAxis);
    const next = (waiting.length ? waiting : approaching).sort((a, b) => this.junctionGap(a) / Math.max(a.speed, 1) - this.junctionGap(b) / Math.max(b.speed, 1))[0];
    this.junctionAxis = next?.axis || null; this.junctionUntil = this.time + 8;
  }
  movePerson(p, dx, dz, dt) {
    const nearbyPeople = this.people.filter(other => other !== p && Math.hypot(p.x - other.x, p.z - other.z) < 2.5);
    const nearbyCars = this.cars.filter(c => {
      const box = vehicleBounds(c);
      return Math.abs(p.x - c.x) < box.hx + 2 && Math.abs(p.z - c.z) < box.hz + 2;
    });
    const fractionFor = (mx, mz) => {
      let fraction = 1;
      for (const c of nearbyCars) {
        const box = vehicleBounds(c), r = personRadius(p) + GAP;
        fraction = Math.min(fraction, sweepBox(p, mx, mz, { ...box, hx: box.hx + r, hz: box.hz + r }));
      }
      for (const other of nearbyPeople) {
        fraction = Math.min(fraction, sweepCircle(p, mx, mz, other, personRadius(p) + personRadius(other) + 0.04));
      }
      return fraction;
    };
    if (p.body.maxSpeed <= 0) return;
    const requested = Math.hypot(dx, dz);
    const directFraction = fractionFor(dx, dz);
    // The sudden-turn actor follows explicit straight legs; retain collision
    // constraints without allowing crowd steering to anticipate its turn.
    if (p.scenario === 'ghostProbe') {
      p.x += dx * directFraction; p.z += dz * directFraction; return;
    }
    if (nearbyPeople.length < 2 && nearbyCars.length && requested > 1e-6) {
      // Preserve the existing single-pedestrian vehicle detour outside crowds.
      const move = (mx, mz) => { const f = fractionFor(mx, mz); p.x += mx * f; p.z += mz * f; };
      move(dx, dz);
      if (directFraction < 1) {
        const car = nearbyCars.find(c => {
          const box = vehicleBounds(c), r = personRadius(p) + GAP;
          return sweepBox(p, dx, dz, { ...box, hx: box.hx + r, hz: box.hz + r }) < 1;
        });
        const side = p.body.maxSpeed * 0.65 * dt;
        if (car?.axis === 'x') move(Math.sign(p.x - car.x || 1) * side, 0);
        else if (car) move(0, Math.sign(p.z - car.z || 1) * side);
        move(dx * (1 - directFraction), dz * (1 - directFraction));
      }
      return;
    }
    if (directFraction > 0.98 && requested > p.body.maxSpeed * dt * 0.35 && !p.crowdAvoidUntil) {
      p.x += dx * directFraction; p.z += dz * directFraction; return;
    }
    // Keep seeking the next route waypoint even after a blocked frame reset velocity.
    const target = p.path.current();
    let tx = target.x - p.x, tz = target.z - p.z;
    const distance = Math.hypot(tx, tz) || 1;
    tx /= distance; tz /= distance;
    const speed = p.body.maxSpeed * (nearbyPeople.length >= 3 ? 0.55 : 0.85);
    const travel = Math.min(distance, speed * dt);
    let best = { score: -Infinity, dx: 0, dz: 0 };
    const preferredSide = p.avoidSide || 1;
    // Right-hand passing gives opposing streams complementary lanes; retain the
    // chosen side briefly so agents do not oscillate at the same bottleneck.
    for (const degrees of [0, 25, -25, 50, -50, 75, -75, 90, -90, 110, -110, 135, -135]) {
      const angle = degrees * Math.PI / 180;
      const ux = tx * Math.cos(angle) + tz * Math.sin(angle);
      const uz = tz * Math.cos(angle) - tx * Math.sin(angle);
      const fraction = fractionFor(ux * travel, uz * travel);
      const moved = travel * fraction;
      if (moved < travel * 0.08) continue;
      const forward = Math.cos(angle);
      const sideBonus = Math.sign(degrees) === preferredSide ? 0.1 : 0;
      const continuity = p.avoidX === undefined ? 0 : (ux * p.avoidX + uz * p.avoidZ) * 0.25;
      const score = fraction * (0.9 + forward * 0.8 + sideBonus + continuity);
      if (score > best.score) best = { score, dx: ux * moved, dz: uz * moved, ux, uz, degrees };
    }
    p.x += best.dx; p.z += best.dz;
    if (best.score > -Infinity) {
      p.avoidX = best.ux; p.avoidZ = best.uz;
      if (best.degrees) { p.avoidSide = Math.sign(best.degrees); p.crowdAvoidUntil = this.time + 1.5; }
    }
    if (p.crowdAvoidUntil < this.time && directFraction > 0.98) p.crowdAvoidUntil = null;
  }
  advance(dt) {
    this.time += dt;
    for (const [key, spec] of Object.entries(SPECIAL_SCENARIOS)) {
      if (key !== 'blindSpot' && this.config.scenarios[key] && this.time >= this.scenarioSchedule[key]) {
        const active = this.cars.some(c => c.scenario === key) || this.people.some(p => p.scenario === key);
        const actor = active ? null : this.injectScenario(key);
        this.scenarioSchedule[key] = this.time + (actor ? spec.repeat : 2);
      }
    }
    this.updateJunction();
    for (const person of this.people) {
      person.body.neighbors = this.people.filter(other => other !== person && (other.x - person.x) ** 2 + (other.z - person.z) ** 2 < 1.5 ** 2).map(other => other.body);
    }
    for (let i = this.people.length - 1; i >= 0; i--) {
      const p = this.people[i]; const prevX = p.x, prevZ = p.z;
      if (p.scenario === 'ghostProbe') {
        const target = p.route[p.ghostLeg], dx = target[0] - p.x, dz = target[1] - p.z;
        const distance = Math.hypot(dx, dz), step = Math.min(distance, (p.ghostLeg === 1 ? 1.8 : 2.4) * dt);
        this.movePerson(p, dx / (distance || 1) * step, dz / (distance || 1) * step, dt);
        if (p.ghostLeg === 1 && Math.hypot(p.x - target[0], p.z - target[1]) < 0.02) {
          p.ghostLeg = 2; p.scenarioPhase = 'crossing';
          this.addEvent('test', `鬼探头：行人突然${p.turnDirection === 'left' ? '左' : '右'}转`, '行人先沿人行道直行，再突然转向进入来车车道', 'E02');
          const car = this.cars.find(c => c.id === p.approachingCarId);
          if (car) car.scenarioPhase = 'crossing';
        }
      } else {
        // Intermediate waypoints describe a passage, not a single-file destination.
        // Let a crowded stream round the corner without converging on one point.
        const waypoint = p.path.current();
        if (!p.path.finished() && p.body.neighbors.length >= 2 && Math.hypot(p.x - waypoint.x, p.z - waypoint.z) < 2.2) p.path.advance();
        p.body.update(dt);
        this.movePerson(p, p.body.position.x - prevX, p.body.position.z - prevZ, dt);
      }
      p.body.position.set(p.x, 0, p.z);
      p.vx = (p.x - prevX) / dt; p.vz = (p.z - prevZ) / dt;
      p.body.velocity.set(p.vx, 0, p.vz);
      if (Math.hypot(p.vx, p.vz) > 0.1) p.angle = Math.atan2(p.vx, p.vz);
      p.phase += Math.hypot(p.vx, p.vz) * dt * 6;
      if (Math.hypot(p.x - p.end[0], p.z - p.end[1]) < 1.2) this.people.splice(i, 1);
    }
    const completedCars = new Set();
    for (const c of this.cars) {
      if (c.parked && this.time < c.parkedUntil) {
        c.speed = c.vx = c.vz = 0; c.brake = true; c.stopReason = '临时停靠 · 视线遮挡'; continue;
      }
      c.parked = false;
      let desired = this.config.speed / 3.6 * c.factor * (c.kind === 'bus' ? 0.78 : c.kind === 'bike' ? 0.8 : 1);
      if (c.turnPath) {
        const pose = sharpTurnPose(c.turnDistance);
        if (pose.phase === 'turning' || SHARP_TURN.cornerX - c.x < 4 && pose.phase === 'approach') desired = Math.min(desired, 5.5);
      }
      let box = vehicleBounds(c);
      const half = c.axis === 'x' ? box.hx : box.hz, sideHalf = c.axis === 'x' ? box.hz : box.hx;
      c.brake = false; c.safetyStop = false; c.stopReason = '';
      c.yielding = false; c.yieldingFor = null; c.yieldPoint = null;
      if (!c.reckless) {
        const near = this.people.find(p => {
          const along = (c.axis === 'x' ? p.x - c.x : p.z - c.z) * c.direction;
          const side = Math.abs(c.axis === 'x' ? p.z - c.z : p.x - c.x);
          const sideVelocity = c.axis === 'x' ? p.vz : p.vx;
          const predictedSide = Math.abs((c.axis === 'x' ? p.z - c.z : p.x - c.x) + sideVelocity * Math.min(2, (along - half) / Math.max(c.speed, 1)));
          return along > -half - personRadius(p) && along < half + 2 + c.speed * c.speed / (this.config.rain > 50 ? 6 : 10) + c.speed * 0.8
            && (side < sideHalf + personRadius(p) + 0.7 || predictedSide < sideHalf + personRadius(p) + 0.3);
        });
        if (near) {
          desired = 0; c.brake = true; c.stopReason = '礼让行人';
          c.yielding = true; c.yieldingFor = near.id;
          c.yieldPoint = c.axis === 'x' ? { x: near.x, z: c.z } : { x: c.x, z: near.z };
        }
      }
      const turningPerson = c.scenario === 'ghostProbe' && this.people.find(p => p.approachingCarId === c.id && p.scenarioPhase === 'crossing');
      if (turningPerson && collisionTime(turningPerson, c, collisionRadius(c), 3) < 2) c.ghostYieldFor = turningPerson.id;
      const crossedLane = turningPerson && (turningPerson.turnDirection === 'right'
        ? turningPerson.z > c.z + sideHalf + personRadius(turningPerson) + 0.6
        : turningPerson.z < c.z - sideHalf - personRadius(turningPerson) - 0.6);
      if (c.ghostYieldFor && turningPerson && !crossedLane) {
        desired = 0; c.brake = true; c.stopReason = '避让突然变向行人';
        c.yielding = true; c.yieldingFor = turningPerson.id; c.yieldPoint = { x: turningPerson.x, z: c.z };
      } else c.ghostYieldFor = null;
      const junctionGap = this.junctionGap(c);
      if (junctionGap >= 0 && this.mustYieldJunction(c)) {
        desired = Math.min(desired, Math.sqrt(10 * Math.max(0, junctionGap - 0.5)));
        if (desired < c.speed || junctionGap < 1) { c.brake = true; c.stopReason ||= '路口让行'; }
      }
      for (const other of this.cars) {
        if (other === c || other.axis !== c.axis || other.direction !== c.direction) continue;
        const gap = ((c.axis === 'x' ? other.x - c.x : other.z - c.z)) * c.direction;
        const otherBox = vehicleBounds(other), clearance = gap - half - (c.axis === 'x' ? otherBox.hx : otherBox.hz);
        if (gap > 0 && clearance < 1 + c.speed * 1.1) {
          desired = Math.min(desired, Math.sqrt(10 * Math.max(0, clearance - 0.8)), other.speed);
          c.brake = true; c.stopReason ||= '前车排队';
        }
      }
      c.speed += Math.max(-5 * dt, Math.min(2.1 * dt, desired - c.speed));
      let fraction = 1, blocker = null;
      const nextTurnDistance = c.turnDistance + c.speed * dt;
      const nextPose = c.turnPath ? sharpTurnPose(nextTurnDistance) : null;
      const dx = nextPose ? nextPose.x - c.x : c.axis === 'x' ? c.speed * c.direction * dt : 0;
      const dz = nextPose ? nextPose.z - c.z : c.axis === 'z' ? c.speed * c.direction * dt : 0;
      if (nextPose) {
        const nextBox = vehicleBounds({ ...c, ...nextPose });
        box = { ...box, hx: Math.max(box.hx, nextBox.hx), hz: Math.max(box.hz, nextBox.hz) };
      }
      for (const p of this.people) {
        const r = personRadius(p) + GAP;
        const t = sweepBox(c, dx, dz, { x: p.x, z: p.z, hx: box.hx + r, hz: box.hz + r });
        if (t < fraction) { fraction = t; blocker = p; }
      }
      for (const other of this.cars) {
        if (other === c) continue;
        const b = vehicleBounds(other);
        const t = sweepBox(c, dx, dz, { ...b, hx: b.hx + box.hx + GAP, hz: b.hz + box.hz + GAP });
        if (t < fraction) { fraction = t; blocker = other; }
      }
      if (junctionGap >= 0 && this.mustYieldJunction(c) && c.speed * dt > Math.max(0, junctionGap - 0.3)) {
        fraction = Math.min(fraction, Math.max(0, junctionGap - 0.3) / Math.max(c.speed * dt, 1e-12));
      }
      if (nextPose) {
        c.turnDistance += c.speed * dt * fraction;
        const pose = sharpTurnPose(c.turnDistance);
        c.x = pose.x; c.z = pose.z; c.angle = pose.angle;
        c.axis = Math.abs(Math.sin(c.angle)) >= Math.abs(Math.cos(c.angle)) ? 'x' : 'z'; c.direction = 1;
        if (pose.phase === 'turning' && c.scenarioPhase === 'approach') this.addEvent('test', '急转弯：路口突然右转', '直行后以 2.4m 半径短促转向 90°，注意交叉来车', 'E02');
        c.scenarioPhase = pose.phase;
        if (c.z > SHARP_TURN.exitZ) { c.turnPath = false; c.scenarioPhase = 'leaving'; }
      } else { c.x += dx * fraction; c.z += dz * fraction; }
      if (fraction < 1) {
        c.speed = 0; c.brake = true;
        c.safetyStop = !!blocker && !blocker.kind;
        c.stopReason = c.safetyStop ? '安全停车' : c.stopReason || '保持车距';
        if (c.safetyStop) {
          c.blockedBy = blocker.id; c.safetyUntil = this.time + 1;
          c.yielding = true; c.yieldingFor = blocker.id;
          c.yieldPoint = { x: blocker.x, z: blocker.z };
        }
      }
      if (c.ghostYieldFor && c.speed < 0.15) {
        c.safetyStop = true; c.blockedBy = c.ghostYieldFor; c.safetyUntil = this.time + 1;
      }
      c.vx = c.speed * Math.sin(c.angle); c.vz = c.speed * Math.cos(c.angle);
      const boundary = (c.axis === 'x' ? 53 : 41.5) + half;
      if (c[c.axis] * c.direction > boundary) {
        if (c.scenario && c.scenario !== 'manual') { completedCars.add(c); continue; }
        const candidate = { ...c, [c.axis]: -boundary * c.direction };
        if (this.carSpace(candidate, c)) Object.assign(c, candidate);
        else {
          c[c.axis] = boundary * c.direction;
          c.speed = c.vx = c.vz = 0; c.brake = true; c.stopReason = '等待入场';
        }
      }
    }
    this.cars = this.cars.filter(c => !completedCars.has(c));
    for (const d of this.devices) this.assess(d, dt);
    if (!this.lastHistory || this.time - this.lastHistory > 1) {
      this.lastHistory = this.time;
      this.history.push({ time: this.time, people: this.people.length, alarms: this.devices.reduce((s, d) => s + d.alarms, 0) });
      this.history = this.history.slice(-90);
    }
  }
  assess(d, dt) {
    if (d.expiresAt < this.time) {
      d.policy = { ...TEMPLATES.normal }; d.policyName = '本地默认'; d.activeVersion = 'DEFAULT'; d.expiresAt = Infinity;
      this.addEvent('policy', '策略到期，恢复本地默认', '', d.id);
    }
    if (!d.camera) {
      d.level = -1; d.ttc = null; d.people = 0; d.cars = 0;
      d.riskPair = null; d.conflict = null; d.waitingVehicle = null; d.lastPair = null; d.protectiveStop = false;
      return;
    }
    const inside = a => Math.hypot(a.x - d.x, a.z - d.z) < d.radius + (a.kind ? 5 : 0);
    const people = this.people.filter(inside);
    const candidates = this.cars.filter(c => !c.parked && inside(c));
    const visibleRange = d.id === 'E03' && this.config.scenarios.blindSpot
      ? Math.max(4.5, 15 - this.config.obstruction * 0.11) : d.radius + 5;
    const cars = candidates.filter(c => Math.hypot(c.x - d.x, c.z - d.z) < visibleRange);
    d.hiddenVehicles = candidates.length - cars.length; d.visibleRange = visibleRange;
    d.people = people.length; d.cars = cars.length;
    const currentPeople = new Set(people.map(p => p.id));
    const currentCars = new Set(cars.map(c => c.id));
    for (const id of currentPeople) if (!d.currentPeople.has(id)) d.peoplePassages++;
    for (const id of currentCars) if (!d.currentCars.has(id)) d.vehiclePassages++;
    d.currentPeople = currentPeople; d.currentCars = currentCars;
    const peak = people.length >= d.policy.crowd;
    const env = this.config.rain > 50 ? TEMPLATES.protect : peak ? TEMPLATES.peak : TEMPLATES.normal;
    const warning = Math.max(d.policy.warning, env.warning), emergency = Math.max(d.policy.emergency, env.emergency);
    d.effective = { warning, emergency, crowd: d.policy.crowd, cooldown: d.policy.cooldown };
    d.mode = this.config.rain > 50 ? '雨天保护' : peak ? '高峰保护' : d.policyName;
    let ttc = Infinity, pair = null, protectivePair = null, minDistance = Infinity;
    d.conflict = null;
    for (const person of people) for (const car of cars) {
      const r = collisionRadius(car);
      const t = collisionTime(person, car, r);
      if (car.blockedBy === person.id && car.safetyUntil > this.time) protectivePair = `${person.id}/${car.id}`;
      minDistance = Math.min(minDistance, Math.hypot(person.x - car.x, person.z - car.z));
      if (t < ttc) {
        ttc = t; pair = `${person.id}/${car.id}`;
        d.conflict = { personId: person.id, vehicleId: car.id, x: person.x + person.vx * t, z: person.z + person.vz * t };
      }
    }
    d.ttc = Number.isFinite(ttc) ? Math.round(ttc * 100) / 100 : null;
    d.minDistance = Number.isFinite(minDistance) ? minDistance : null;
    d.protectiveStop = !!protectivePair;
    pair = protectivePair || pair;
    // A completed safety stop has no predicted impact time or future intersection to draw.
    if (protectivePair) { d.ttc = null; d.conflict = null; }
    const waitingCar = cars.find(c => c.yielding && c.speed < 0.15 && people.some(p => p.id === c.yieldingFor));
    d.waitingVehicle = waitingCar ? { personId: waitingCar.yieldingFor, vehicleId: waitingCar.id } : null;
    const level = protectivePair ? 2 : ttc <= emergency ? 2 : ttc <= warning ? 1 : 0;
    if (level > 0 && (level > d.level || pair !== d.lastPair)) {
      const canVoice = this.time - d.lastVoice >= d.policy.cooldown || level > d.level || (level === 2 && pair !== d.lastPair);
      if (canVoice) { d.lastVoice = this.time; d.alarms++; }
      else d.suppressed++;
      d.warningEvents++;
      const detail = protectivePair ? '已触发保护停车，保持实体间距' : `TTC ${d.ttc}s`;
      this.addEvent(level === 2 ? 'danger' : 'warning', level === 2 ? '紧急避让' : '注意来车', `${detail} · ${d.activeVersion}${canVoice ? '' : ' · 同级语音冷却'}`, d.id);
    }
    if (level < d.level && d.level > 0) {
      if (!d.downSince) d.downSince = this.time;
      if (this.time - d.downSince > 1) d.level = level;
    } else { d.level = level; d.downSince = null; }
    d.lastPair = pair;
    d.riskPair = pair ? { personId: pair.split('/')[0], carId: pair.split('/')[1] } : d.level > 0 ? d.riskPair : null;
    d.aggregate.frames++;
    if (Number.isFinite(ttc)) { d.aggregate.ttc += ttc; d.aggregate.samples++; }
    if (!d.history.length || this.time - d.history.at(-1).time > 0.5) {
      d.history.push({ time: this.time, ttc: Number.isFinite(ttc) ? ttc : 7, level: d.level }); d.history = d.history.slice(-80);
    }
  }
  snapshot() {
    return {
      time: this.time, config: this.config,
      people: this.people.map(({ id, x, z, vx, vz, angle, color, height, umbrella, phase, backpack, injected, scenario, scenarioPhase, turnDirection }) => ({ id, x, z, vx, vz, angle, color, height, umbrella, phase, backpack, injected, scenario, scenarioPhase, turnDirection })),
      cars: this.cars.map(({ id, kind, x, z, vx, vz, angle, speed, color, brake, reckless, injected, scenario, stopReason, safetyStop, yielding, yieldingFor, yieldPoint, scenarioPhase, parked, role }) => ({ id, kind, x, z, vx, vz, angle, speed, color, brake, reckless, injected, scenario, stopReason, safetyStop, yielding, yieldingFor, yieldPoint, scenarioPhase, parked, role })),
      devices: this.devices.map(d => ({ ...d, currentPeople: undefined, currentCars: undefined, previous: undefined })),
      events: this.events.slice(0, 80), history: this.history,
    };
  }
}
