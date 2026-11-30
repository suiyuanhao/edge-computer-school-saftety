import * as tf from '@tensorflow/tfjs';
import seedrandom from 'seedrandom';
import { collisionTime, TEMPLATES, validatePolicy, Simulation, aggregatePayload } from './simulation.js';

export class Cloud {
  constructor() {
    this.rows = []; this.batchKeys = new Set(); this.pending = []; this.nextId = 1;
    this.ml = { state: 'training', progress: 0, accuracy: null, samples: 1800, testSamples: 360, labelSource: '合成轨迹最近间距', model: 'MLP 5 → 12 → 8 → 3' };
    this.train().catch(error => { this.ml.state = 'error'; this.ml.error = error.message; });
  }
  features(row) { return [row.people / 80, row.cars / 20, row.speed / 50, row.rain / 100, row.obstruction / 100]; }
  async train() {
    const rng = seedrandom('campus-mlp-dataset-v1');
    const xs = [], ys = [];
    for (let i = 0; i < 2160; i++) {
      const row = { people: rng() * 130, cars: rng() * 22, speed: 8 + rng() * 40, rain: rng() * 100, obstruction: rng() * 85 };
      // Labels come from independent synthetic crossing trials, never from the active alarm policy.
      let conflicts = 0;
      for (let n = 0; n < 24; n++) {
        const pv = 0.8 + rng() * 0.9, vv = row.speed / 3.6;
        const p = { x: 0, z: -2 - rng() * 12, vx: 0, vz: pv };
        const v = { x: -4 - rng() * 32, z: 0, vx: vv, vz: 0 };
        if (Number.isFinite(collisionTime(p, v, 1.5 + row.rain / 150, 6))) conflicts++;
      }
      const load = (row.people / 65) * (row.cars / 12) * (conflicts / 24) * (1 + row.obstruction / 180);
      const cls = load > 0.22 ? 2 : load > 0.065 ? 1 : 0;
      xs.push(this.features(row)); ys.push([0, 1, 2].map(n => +(n === cls)));
    }
    this.model = tf.sequential();
    this.model.add(tf.layers.dense({ inputShape: [5], units: 12, activation: 'relu', kernelInitializer: tf.initializers.glorotUniform({ seed: 11 }) }));
    this.model.add(tf.layers.dense({ units: 8, activation: 'relu', kernelInitializer: tf.initializers.glorotUniform({ seed: 12 }) }));
    this.model.add(tf.layers.dense({ units: 3, activation: 'softmax', kernelInitializer: tf.initializers.glorotUniform({ seed: 13 }) }));
    this.model.compile({ optimizer: tf.train.adam(0.012), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });
    const tx = tf.tensor2d(xs.slice(0, 1800)), ty = tf.tensor2d(ys.slice(0, 1800));
    await this.model.fit(tx, ty, { epochs: 24, batchSize: 96, shuffle: false, verbose: 0,
      callbacks: { onEpochEnd: async epoch => { this.ml.progress = Math.round((epoch + 1) / 24 * 100); await tf.nextFrame(); } } });
    tx.dispose(); ty.dispose();
    const testx = tf.tensor2d(xs.slice(1800)), testy = tf.tensor2d(ys.slice(1800));
    const result = this.model.evaluate(testx, testy);
    this.ml.accuracy = Number((result[1].dataSync()[0] * 100).toFixed(1));
    [testx, testy, ...result].forEach(t => t.dispose());
    this.ml.state = 'ready'; this.ml.progress = 100;
  }
  prediction(row) {
    if (this.ml.state !== 'ready') return { template: 'normal', risk: '规则兜底', confidence: null, probabilities: null };
    const values = tf.tidy(() => Array.from(this.model.predict(tf.tensor2d([this.features(row)])).dataSync()));
    const level = values.indexOf(Math.max(...values));
    return { template: ['normal', 'peak', 'protect'][level], risk: ['较低', '中等', '较高'][level], confidence: Math.round(values[level] * 100), probabilities: values };
  }
  receive(batch) {
    const key = `${batch.deviceId}/${batch.id}`;
    if (this.batchKeys.has(key)) return { duplicate: true };
    this.batchKeys.add(key);
    const row = { ...batch, prediction: this.prediction(batch) };
    this.rows.unshift(row); this.rows = this.rows.slice(0, 150);
    return { duplicate: false, row };
  }
  snapshot() { return { rows: this.rows.slice(0, 40), ml: this.ml, received: this.batchKeys.size }; }
}

export function runChecks() {
  const results = [];
  const check = (id, name, fn) => {
    const start = performance.now();
    try { const detail = fn(); results.push({ id, name, passed: true, detail, ms: +(performance.now() - start).toFixed(2) }); }
    catch (e) { results.push({ id, name, passed: false, detail: e.message, ms: +(performance.now() - start).toFixed(2) }); }
  };
  const assert = (v, text) => { if (!v) throw new Error(text); };
  const sim = new Simulation(); const d = sim.devices[0];
  const pack = (more = {}) => ({ deviceId: d.id, generation: 2, version: 'P2', name: '高峰', roiVersion: 1, expiresAt: 1000, params: { ...TEMPLATES.peak }, ...more });
  check('T01', '相向接近与预计交会', () => { const t = collisionTime({ x: 0, z: 0, vx: 0, vz: 0 }, { x: 12, z: 0, vx: -4, vz: 0 }, 1.5); assert(Math.abs(t - 2.625) < 0.001, '交会时间不正确'); return `解析解 ${t.toFixed(3)}s`; });
  check('T02', '远离与错时通过不报警', () => { assert(!Number.isFinite(collisionTime({ x: 0, z: 0, vx: 0, vz: 0 }, { x: 12, z: 0, vx: 4, vz: 0 })), '远离误判'); assert(!Number.isFinite(collisionTime({ x: 0, z: -10, vx: 0, vz: 1 }, { x: -2, z: 0, vx: 5, vz: 0 })), '错时误判'); return '两个安全轨迹均无预测冲突'; });
  check('T03', '跨设备策略拒绝', () => { assert(validatePolicy(pack({ deviceId: 'E02' }), d), '错误目标被接受'); return 'E01 拒绝 E02 包'; });
  check('T04', '越界参数与旧代次拒绝', () => { assert(validatePolicy(pack({ params: { ...TEMPLATES.normal, emergency: 9 } }), d), '越界接受'); assert(validatePolicy(pack({ generation: 1 }), d), '重放接受'); return '范围校验 / 代次校验通过'; });
  check('T05', '热更新保留目标与冷却状态', () => { const count = sim.people.length; d.lastVoice = 42; assert(!sim.activatePolicy(d.id, pack()), '更新失败'); assert(sim.people.length === count && d.lastVoice === 42 && d.activeVersion === 'P2', '状态被清空'); return `${count} 个行人保持，语音计时保留`; });
  check('T06', '回退保留防重放代次', () => { assert(!sim.rollback(d.id), '回退失败'); assert(d.activeVersion === 'P1' && d.seenGeneration === 2, '回退状态错误'); assert(validatePolicy(pack(), d), '重放被接受'); return '恢复 P1，仍拒绝代次 2'; });
  check('T07', '断外网不停止现场检测', () => { d.online = false; sim.inject('E01'); for (let i = 0; i < 100; i++) sim.step(0.05); assert(d.aggregate.frames > 0, '本地没有运行'); return `离线处理 ${d.aggregate.frames} 帧`; });
  check('T08', '摄像头故障不显示通畅', () => { d.camera = false; sim.step(0.05); assert(d.level === -1 && d.ttc === null, '故障被显示正常'); return '感知故障 level=-1'; });
  check('T09', '策略过期回到本地默认', () => { d.camera = true; d.expiresAt = 0; sim.step(0.05); assert(d.activeVersion === 'DEFAULT', '没有兜底'); return '本地审核默认配置生效'; });
  check('T10', '默认载荷不包含视频或个人身份', () => { const payload = aggregatePayload(sim, d, 'privacy-check'); const json = JSON.stringify(payload); assert(!/face|plate|base64|image|personId|"vx"|"vz"/.test(json), '身份或逐人状态外传'); assert(!Array.isArray(payload.people), '逐人轨迹外传'); return '实际上传序列化器只含聚合数值；非完整隐私审计'; });
  return { ranAt: new Date().toISOString(), source: '坐标规则 / 配置单元验证，非真实视觉或 5G 测试', results, passed: results.filter(r => r.passed).length, total: results.length };
}
