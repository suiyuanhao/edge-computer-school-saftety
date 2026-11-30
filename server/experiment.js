import seedrandom from 'seedrandom';
import { collisionTime } from './simulation.js';

// Labels use closest approach over the full scripted route; detectors see a rolling horizon.
export function comparePolicies(seed = 2026, count = 120) {
  const random = seedrandom(`comparison-${seed}`);
  const cases = [];
  for (let i = 0; i < count; i++) {
    const pv = 0.9 + random() * 0.8, vv = 3 + random() * 7;
    const crossingTime = 1.5 + random() * 6;
    const timeOffset = (random() - 0.5) * 9;
    const rain = i % 3 === 0;
    const p = { x: 0, z: -pv * crossingTime, vx: 0, vz: pv };
    const v = { x: -vv * (crossingTime + timeOffset), z: 0, vx: vv, vz: 0 };
    const dx = p.x - v.x, dz = p.z - v.z, rx = p.vx - v.vx, rz = p.vz - v.vz;
    const closest = Math.max(0, Math.min(12, -(dx * rx + dz * rz) / (rx * rx + rz * rz)));
    const minDistance = Math.hypot(dx + rx * closest, dz + rz * closest);
    cases.push({ id: i + 1, p, v, rain, minDistance, closest, dangerous: minDistance < 1.6 && closest > 0.5 });
  }
  const models = [
    { id: 'B0', name: '有车入区就提示', rule: 'presence' },
    { id: 'B1', name: '轨迹 + TTC', rule: 'ttc' },
    { id: 'B2', name: '环境模式 + 冷却', rule: 'adaptive' },
  ];
  const start = performance.now();
  const rows = models.map(model => {
    let tp = 0, fp = 0, fn = 0, tn = 0, late = 0, voices = 0, sumLead = 0;
    for (const scenario of cases) {
      let first = null, lastVoice = -100;
      const end = Math.min(12, scenario.closest + 2);
      for (let t = 0; t <= end; t += 0.1) {
        const p = { ...scenario.p, x: scenario.p.x + scenario.p.vx * t, z: scenario.p.z + scenario.p.vz * t };
        const v = { ...scenario.v, x: scenario.v.x + scenario.v.vx * t, z: scenario.v.z + scenario.v.vz * t };
        const visible = Math.abs(v.x) < 24 && Math.abs(p.z) < 12;
        const threshold = model.rule === 'adaptive' && scenario.rain ? 6 : 5;
        const trigger = visible && (model.rule === 'presence' || collisionTime(p, v, 1.6, threshold) <= threshold);
        if (trigger) {
          first ??= t;
          const cooldown = model.rule === 'adaptive' ? 5 : 1;
          if (t - lastVoice >= cooldown) { voices++; lastVoice = t; }
        }
      }
      if (scenario.dangerous) {
        if (first !== null && first <= scenario.closest - 0.5) { tp++; sumLead += scenario.closest - first; }
        else { fn++; if (first !== null) late++; }
      } else if (first !== null) fp++; else tn++;
    }
    return { ...model, count, tp, fp, fn, tn, late, voices,
      recall: tp + fn ? +(tp / (tp + fn) * 100).toFixed(1) : null,
      precision: tp + fp ? +(tp / (tp + fp) * 100).toFixed(1) : null,
      lead: tp ? +(sumLead / tp).toFixed(2) : null };
  });
  return { seed, count, elapsedMs: +(performance.now() - start).toFixed(1), ranAt: new Date().toISOString(),
    source: '固定脚本轨迹；独立最近间距标签；提前至少 0.5 秒才计成功', rows,
    dangerous: cases.filter(c => c.dangerous).length, safe: cases.filter(c => !c.dangerous).length };
}
