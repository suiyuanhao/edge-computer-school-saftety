import seedrandom from 'seedrandom';
import { Vehicle, Path, FollowPathBehavior, OnPathBehavior, SeparationBehavior, Vector3 } from 'yuka';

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
  pressure: 'normal', networkLatency: 180, packetLoss: 0, seed: 2026,
};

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
  if (vehicle.kind === 'bike') return 1.1;
  return 1.6;
}

function vehicleSize(car) {
  return car.kind === 'bus' ? { length: 7.2, width: 2.25 } : car.kind === 'bike' ? { length: 1.6, width: 0.8 } : { length: 4.2, width: 1.85 };
}

// Segment against the vehicle footprint, expanded by a pedestrian's body radius.
function crossesVehicle(x, z, nextX, nextZ, car) {
  const size = vehicleSize(car), padding = 0.22;
  const hx = (car.axis === 'x' ? size.length : size.width) / 2 + padding;
  const hz = (car.axis === 'z' ? size.length : size.width) / 2 + padding;
  let enter = 0, exit = 1;
  for (const [start, delta, center, half] of [[x, nextX - x, car.x, hx], [z, nextZ - z, car.z, hz]]) {
    if (Math.abs(delta) < 1e-8) { if (Math.abs(start - center) >= half) return false; }
    else {
      const a = (center - half - start) / delta, b = (center + half - start) / delta;
      enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
      if (enter >= exit) return false;
    }
  }
  return enter < exit;
}

function routeConflict(person, car) {
  const route = person.route;
  const start = Math.max(0, Math.min(route.length - 2, (person.path?._index ?? 1) - 1));
  for (let i = start; i < route.length - 1; i++) {
    const a = route[i], b = route[i + 1];
    const lane = car.axis === 'x' ? car.z : car.x;
    const aSide = car.axis === 'x' ? a[1] : a[0], bSide = car.axis === 'x' ? b[1] : b[0];
    if (Math.abs(bSide - aSide) < 0.01 || lane < Math.min(aSide, bSide) || lane > Math.max(aSide, bSide)) continue;
    const f = (lane - aSide) / (bSide - aSide);
    const cross = { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f };
    const currentToCross = Math.hypot(cross.x - person.x, cross.z - person.z);
    if (i === start) {
      const sx = b[0] - a[0], sz = b[1] - a[1];
      if ((cross.x - person.x) * sx + (cross.z - person.z) * sz < -0.25) continue;
    }
    const personEta = currentToCross / Math.max(person.body.maxSpeed, 0.75);
    const carHalfLength = car.kind === 'bus' ? 3.6 : car.kind === 'bike' ? 0.7 : 2.1;
    const along = ((car.axis === 'x' ? cross.x - car.x : cross.z - car.z) * car.direction) - carHalfLength - 0.45;
    if (along < -0.5) continue;
    const carEta = Math.max(0, along) / Math.max(car.speed, 0.5);
    if (carEta <= 8 && Math.abs(carEta - personEta) <= 1.8) return { point: cross, personEta, carEta };
  }
  return null;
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
    this.config = { ...DEFAULT_CONFIG, seed };
    this.rng = seedrandom(String(seed));
    this.time = 0; this.seq = 0; this.people = []; this.cars = []; this.events = []; this.history = []; this.lastHistory = null;
    this.devices = DEVICE_INFO.map(d => ({ ...d, online: true, camera: true, level: 0,
      ttc: null, people: 0, cars: 0, minDistance: null, activeVersion: 'P1', desiredVersion: 'P1',
      seenGeneration: 1, generation: 1, roiVersion: 1, modelVersion: 'KIN-1',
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
  makePerson(index = 0, forced = null) {
    let route;
    const x = -10 + this.random(-1.6, 1.6);
    const choice = this.rng();
    if (choice < 0.55) route = [[x, -10.8], [x, -3], [x, 11.5], [this.random(-30, 2), 16]];
    else if (choice < 0.77) route = [[x, 19], [x, 10.5], [x, -4], [x, -11]];
    else if (choice < 0.9) route = [[13, -7], [18, -7], [29, -7], [36, -7]];
    else route = [[13, 19 + this.random(-1, 1)], [20, 19], [28, 19], [35, 19]];
    if (forced) route = forced;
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
    const id = `P${++this.seq}`;
    const person = { id, body, path, route, end: last, color: Math.floor(this.rng() * 8), height: this.random(0.9, 1.1),
      umbrella: this.rng() < this.config.rain / 100, x: body.position.x, z: body.position.z,
      vx: 0, vz: 0, angle: 0, phase: this.random(0, 6.28), backpack: this.rng() > 0.35 };
    // Keep the existing routes and random stream; only resolve an occupied spawn footprint.
    for (const car of this.cars) {
      if (!crossesVehicle(person.x, person.z, person.x, person.z, car)) continue;
      const size = vehicleSize(car);
      const hx = (car.axis === 'x' ? size.length : size.width) / 2 + 0.3;
      const hz = (car.axis === 'z' ? size.length : size.width) / 2 + 0.3;
      if (hx - Math.abs(person.x - car.x) < hz - Math.abs(person.z - car.z)) person.x = car.x + Math.sign(person.x - car.x || 1) * hx;
      else person.z = car.z + Math.sign(person.z - car.z || 1) * hz;
      body.position.set(person.x, 0, person.z);
    }
    this.people.push(person); return person;
  }
  makeCar(forced = null) {
    const vertical = this.rng() < 0.28;
    const direction = this.rng() < 0.5 ? 1 : -1;
    const bike = this.rng() < 0.3;
    const riskRank = this.rng() * 100;
    const car = { id: `V${++this.seq}`, kind: bike ? 'bike' : this.rng() < 0.13 ? 'bus' : 'car',
      x: vertical ? (direction > 0 ? 24.5 : 20.5) : this.random(-44, 44),
      z: vertical ? this.random(-32, 32) : (direction > 0 ? 2.1 : 6.4),
      axis: vertical ? 'z' : 'x', direction, speed: this.config.speed / 3.6 * this.random(0.7, 1.15),
      factor: this.random(0.75, 1.16), vx: 0, vz: 0,
      angle: vertical ? (direction > 0 ? 0 : Math.PI) : (direction > 0 ? Math.PI / 2 : -Math.PI / 2),
      color: Math.floor(this.rng() * 7), riskRank, reckless: riskRank > this.config.compliance,
      brake: false, injected: false, ...forced };
    this.cars.push(car); return car;
  }
  fillPopulation() {
    while (this.people.length < this.config.population) this.makePerson();
    if (this.people.length > this.config.population) this.people.splice(this.config.population);
    while (this.cars.length < this.config.vehicles) this.makeCar();
    if (this.cars.length > this.config.vehicles) this.cars.splice(this.config.vehicles);
  }
  configure(patch) {
    const range = { population: [0, 160], vehicles: [0, 24], speed: [5, 50], compliance: [0, 100], rain: [0, 100],
      hour: [6, 22], obstruction: [0, 85], timeScale: [0.25, 4], networkLatency: [0, 3000], packetLoss: [0, 100] };
    for (const [key, value] of Object.entries(patch)) {
      if (key in range && Number.isFinite(Number(value))) this.config[key] = Math.max(range[key][0], Math.min(range[key][1], Number(value)));
      else if (['paused', 'roi', 'trajectories'].includes(key)) this.config[key] = !!value;
    }
    this.config.population = Math.round(this.config.population); this.config.vehicles = Math.round(this.config.vehicles);
    if ('rain' in patch) this.people.forEach(p => { p.umbrella = this.rng() < this.config.rain / 100; });
    if ('compliance' in patch) this.cars.forEach(c => { if (!c.injected) c.reckless = c.riskRank > this.config.compliance; });
    this.fillPopulation();
  }
  preset(name) {
    const presets = {
      normal: { population: 42, vehicles: 8, speed: 20, rain: 0, obstruction: 20, compliance: 92, hour: 12 },
      peak: { population: 110, vehicles: 16, speed: 24, rain: 0, obstruction: 35, compliance: 80, hour: 12 },
      rain: { population: 66, vehicles: 13, speed: 24, rain: 85, obstruction: 40, compliance: 75, hour: 17 },
      blind: { population: 55, vehicles: 12, speed: 34, rain: 0, obstruction: 75, compliance: 45, hour: 16 },
    };
    if (presets[name]) { this.configure(presets[name]); this.config.pressure = name; this.addEvent('system', '场景切换', { normal: '日常通行', peak: '下课高峰', rain: '雨天湿滑', blind: '转角盲区' }[name]); }
  }
  inject(deviceId = 'E01') {
    const d = this.devices.find(x => x.id === deviceId) || this.devices[0];
    if (d.id === 'E03') {
      const p = this.makePerson(0, [[17, 19], [28, 19], [36, 19]]); p.body.maxSpeed = 1.5; p.body.velocity.set(1.5, 0, 0);
      this.makeCar({ x: 24.5, z: 2, axis: 'z', direction: 1, speed: 5.5, kind: 'bike', reckless: true, injected: true, angle: 0 });
    } else {
      const px = d.id === 'E01' ? -10 : 20;
      const person = this.makePerson(0, [[px, -2.5], [px, 10], [px, 18]]);
      person.body.velocity.set(0, 0, 1.4); person.body.maxSpeed = 1.4;
      this.makeCar({ x: px - 20, z: 2.1, axis: 'x', direction: 1, speed: 6.3, reckless: true, injected: true, kind: 'car', angle: Math.PI / 2 });
    }
    this.config.population = this.people.length; this.config.vehicles = this.cars.length;
    this.addEvent('test', '注入人车交会', '不礼让来车 · 固定冲突路线', d.id);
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
    this.time += dt;
    for (const person of this.people) {
      person.body.neighbors = this.people.filter(other => other !== person && (other.x - person.x) ** 2 + (other.z - person.z) ** 2 < 0.85 ** 2).map(other => other.body);
    }
    for (let i = this.people.length - 1; i >= 0; i--) {
      const p = this.people[i]; const prevX = p.x, prevZ = p.z;
      p.body.update(dt);
      const obstacle = this.cars.find(car => crossesVehicle(prevX, prevZ, p.body.position.x, p.body.position.z, car));
      if (obstacle && obstacle.speed < 0.15 && !p.detour) {
        const size = vehicleSize(obstacle), padding = 0.65;
        const hx = (obstacle.axis === 'x' ? size.length : size.width) / 2 + padding;
        const hz = (obstacle.axis === 'z' ? size.length : size.width) / 2 + padding;
        const target = p.route[Math.min(p.path._index, p.route.length - 1)];
        if (Math.abs(target[1] - prevZ) >= Math.abs(target[0] - prevX)) {
          const sideX = prevX < obstacle.x ? obstacle.x - hx : obstacle.x + hx;
          const farZ = obstacle.z + Math.sign(target[1] - prevZ || 1) * hz;
          p.detour = [[sideX, prevZ], [sideX, farZ]];
        } else {
          const sideZ = prevZ < obstacle.z ? obstacle.z - hz : obstacle.z + hz;
          const farX = obstacle.x + Math.sign(target[0] - prevX || 1) * hx;
          p.detour = [[prevX, sideZ], [farX, sideZ]];
        }
      }
      if (p.detour?.length) {
        const [x, z] = p.detour[0], distance = Math.hypot(x - prevX, z - prevZ);
        const travel = Math.min(distance, p.body.maxSpeed * dt);
        p.body.position.set(prevX + (x - prevX) / (distance || 1) * travel, 0, prevZ + (z - prevZ) / (distance || 1) * travel);
        if (distance < 0.1) { p.detour.shift(); if (!p.detour.length) p.detour = null; }
      }
      p.waiting = this.cars.some(car => crossesVehicle(prevX, prevZ, p.body.position.x, p.body.position.z, car));
      if (p.waiting) { p.body.position.set(prevX, 0, prevZ); p.body.velocity.set(0, 0, 0); }
      p.x = p.body.position.x; p.z = p.body.position.z;
      p.vx = (p.x - prevX) / dt; p.vz = (p.z - prevZ) / dt;
      if (Math.hypot(p.vx, p.vz) > 0.1) p.angle = Math.atan2(p.vx, p.vz);
      p.phase += Math.hypot(p.vx, p.vz) * dt * 6;
      if (Math.hypot(p.x - p.end[0], p.z - p.end[1]) < 1.2) { this.people.splice(i, 1); this.makePerson(); }
    }
    for (const c of this.cars) {
      let desired = this.config.speed / 3.6 * c.factor * (c.kind === 'bus' ? 0.78 : c.kind === 'bike' ? 0.8 : 1);
      c.brake = false;
      let conflict = null;
      for (const p of this.people) {
        const candidate = routeConflict(p, c);
        if (candidate && (!conflict || candidate.carEta < conflict.carEta)) conflict = { ...candidate, person: p };
      }
      if (!c.yielding && conflict && conflict.carEta <= 5.5) {
        const halfLength = c.kind === 'bus' ? 3.6 : c.kind === 'bike' ? 0.7 : 2.1;
        const stopCoord = (c.axis === 'x' ? conflict.point.x : conflict.point.z) - c.direction * (halfLength + 1.2);
        c.yielding = true; c.yieldingFor = conflict.person.id; c.yieldPoint = conflict.point;
        c.yieldStop = { axis: c.axis, coord: stopCoord }; c.yieldTtc = conflict.carEta;
      }
      if (c.yielding) {
        const p = this.people.find(person => person.id === c.yieldingFor);
        if (!p) { c.yielding = false; c.yieldingFor = null; c.yieldPoint = null; c.yieldStop = null; }
        else {
          const dx = p.x - c.yieldPoint.x, dz = p.z - c.yieldPoint.z;
          if (Math.hypot(dx, dz) > 1.2 && dx * p.vx + dz * p.vz > 0) {
            c.yielding = false; c.yieldingFor = null; c.yieldPoint = null; c.yieldStop = null;
          }
        }
      }
      if (c.yielding) {
        const remaining = (c.yieldStop.coord - (c.axis === 'x' ? c.x : c.z)) * c.direction;
        desired = Math.min(desired, Math.sqrt(2 * 3 * Math.max(0, remaining - 0.3)));
        c.brake = desired < c.speed || c.speed < 0.1;
      }
      if (!c.reckless) {
        const near = this.people.some(p => {
          const along = (c.axis === 'x' ? p.x - c.x : p.z - c.z) * c.direction;
          const side = Math.abs(c.axis === 'x' ? p.z - c.z : p.x - c.x);
          return along > 0 && along < 4 + c.speed * (this.config.rain > 50 ? 2.4 : 1.7) && side < 2.2;
        });
        if (near) { desired = Math.min(desired, 0.5); c.brake = true; }
      }
      for (const other of this.cars) {
        if (other === c || other.axis !== c.axis || other.direction !== c.direction) continue;
        const gap = ((c.axis === 'x' ? other.x - c.x : other.z - c.z)) * c.direction;
        if (gap > 0 && gap < 4.5 + c.speed * 1.1) { desired = Math.min(desired, Math.max(0, other.speed - 1)); c.brake = true; }
      }
      let movementLimit = Infinity;
      const size = vehicleSize(c);
      for (const p of this.people) {
        const along = (c.axis === 'x' ? p.x - c.x : p.z - c.z) * c.direction;
        const side = Math.abs(c.axis === 'x' ? p.z - c.z : p.x - c.x);
        if (along > 0 && side < size.width / 2 + 0.48) movementLimit = Math.min(movementLimit, Math.max(0, along - size.length / 2 - 0.6));
      }
      if (Number.isFinite(movementLimit)) desired = Math.min(desired, Math.sqrt(2 * 5 * movementLimit));
      c.speed += Math.max(-5 * dt, Math.min(2.1 * dt, desired - c.speed));
      if (c.speed * dt > movementLimit) { c.speed = movementLimit / dt; c.brake = true; }
      c.vx = c.axis === 'x' ? c.speed * c.direction : 0; c.vz = c.axis === 'z' ? c.speed * c.direction : 0;
      c.x += c.vx * dt; c.z += c.vz * dt;
      if (c.yielding && c.yieldStop) {
        const position = c.yieldStop.axis === 'x' ? c.x : c.z;
        const pastStop = (position - c.yieldStop.coord) * c.direction > 0;
        const previousPosition = position - (c.axis === 'x' ? c.vx : c.vz) * dt;
        if (pastStop && (previousPosition - c.yieldStop.coord) * c.direction <= 0) {
          if (c.yieldStop.axis === 'x') c.x = c.yieldStop.coord; else c.z = c.yieldStop.coord;
          c.speed = 0; c.vx = 0; c.vz = 0;
        }
      }
      if (Math.abs(c.x) > 48) c.x = -Math.sign(c.x) * 47;
      if (Math.abs(c.z) > 36) c.z = -Math.sign(c.z) * 35;
    }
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
    if (!d.camera) { d.level = -1; d.ttc = null; d.people = 0; d.cars = 0; d.conflict = null; d.waitingVehicle = null; return; }
    const inside = a => Math.hypot(a.x - d.x, a.z - d.z) < d.radius + (a.kind ? 5 : 0);
    const people = this.people.filter(inside);
    const candidates = this.cars.filter(inside);
    const visibleRange = d.id === 'E03' ? Math.max(4.5, 15 - this.config.obstruction * 0.11) : d.radius + 5;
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
    let ttc = Infinity, pair = null, minDistance = Infinity;
    d.conflict = null;
    for (const person of people) for (const car of cars) {
      const r = collisionRadius(car);
      const t = collisionTime(person, car, r);
      minDistance = Math.min(minDistance, Math.hypot(person.x - car.x, person.z - car.z));
      if (t < ttc) {
        ttc = t; pair = `${person.id}/${car.id}`;
        d.conflict = { personId: person.id, vehicleId: car.id, x: person.x + person.vx * t, z: person.z + person.vz * t };
      }
    }
    const waitingCar = cars.find(c => c.yielding && c.speed < 0.15 && people.some(p => p.id === c.yieldingFor));
    d.waitingVehicle = waitingCar ? { personId: waitingCar.yieldingFor, vehicleId: waitingCar.id } : null;
    d.ttc = Number.isFinite(ttc) ? Math.round(ttc * 100) / 100 : null;
    d.minDistance = Number.isFinite(minDistance) ? minDistance : null;
    const level = ttc <= emergency ? 2 : ttc <= warning ? 1 : 0;
    if (level > 0 && (level > d.level || pair !== d.lastPair)) {
      const canVoice = this.time - d.lastVoice >= d.policy.cooldown || level > d.level || (level === 2 && pair !== d.lastPair);
      if (canVoice) { d.lastVoice = this.time; d.alarms++; }
      else d.suppressed++;
      d.warningEvents++;
      this.addEvent(level === 2 ? 'danger' : 'warning', level === 2 ? '紧急避让' : '注意来车', `TTC ${d.ttc}s · ${d.activeVersion}${canVoice ? '' : ' · 同级语音冷却'}`, d.id);
    }
    if (level < d.level && d.level > 0) {
      if (!d.downSince) d.downSince = this.time;
      if (this.time - d.downSince > 1) d.level = level;
    } else { d.level = level; d.downSince = null; }
    d.lastPair = pair;
    d.aggregate.frames++;
    if (Number.isFinite(ttc)) { d.aggregate.ttc += ttc; d.aggregate.samples++; }
    if (!d.history.length || this.time - d.history.at(-1).time > 0.5) {
      d.history.push({ time: this.time, ttc: Number.isFinite(ttc) ? ttc : 7, level: d.level }); d.history = d.history.slice(-80);
    }
  }
  snapshot() {
    return {
      time: this.time, config: this.config,
      people: this.people.map(({ id, x, z, vx, vz, angle, color, height, umbrella, phase, backpack, waiting }) => ({ id, x, z, vx, vz, angle, color, height, umbrella, phase, backpack, waiting })),
      cars: this.cars.map(({ id, kind, x, z, vx, vz, angle, speed, color, brake, yielding, yieldingFor, yieldPoint, reckless, injected }) => ({ id, kind, x, z, vx, vz, angle, speed, color, brake, yielding, yieldingFor, yieldPoint, reckless, injected })),
      devices: this.devices.map(d => ({ ...d, currentPeople: undefined, currentCars: undefined, previous: undefined })),
      events: this.events.slice(0, 80), history: this.history,
    };
  }
}
