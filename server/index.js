import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Simulation, TEMPLATES, aggregatePayload } from './simulation.js';
import { Cloud, runChecks } from './cloud.js';
import { comparePolicies } from './experiment.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = resolve(root, 'data'); mkdirSync(dataDir, { recursive: true });
const app = express(); app.use(express.json({ limit: '128kb' }));
const server = createServer(app);
const sim = new Simulation();
const cloud = new Cloud();
let checks = null, comparison = null, batchSeq = 0, autoCloud = false, lastAuto = 0, epoch = 0;
const queues = new Map(sim.devices.map(d => [d.id, []]));
const inflight = new Set();

function persist() {
  writeFileSync(resolve(dataDir, 'checkpoint.json'), JSON.stringify({ savedAt: new Date().toISOString(),
    devices: sim.devices.map(d => ({ id: d.id, policy: d.policy, policyName: d.policyName, activeVersion: d.activeVersion,
      desiredVersion: d.desiredVersion, seenGeneration: d.seenGeneration, generation: d.generation })),
    queues: Object.fromEntries(queues) }, null, 2));
}
try {
  const filename = resolve(dataDir, 'checkpoint.json');
  if (existsSync(filename)) {
    const old = JSON.parse(readFileSync(filename, 'utf8'));
    for (const row of old.devices || []) {
      const d = sim.devices.find(x => x.id === row.id); if (d) Object.assign(d, row);
    }
    for (const [id, rows] of Object.entries(old.queues || {})) if (queues.has(id)) queues.set(id, rows);
    sim.addEvent('system', '已恢复本地检查点', '有效策略、发布代次和待上传队列');
  }
} catch (e) { sim.addEvent('security', '检查点无法恢复，使用审核默认', e.message); }

function snapshot() { return { ...sim.snapshot(), cloud: { ...cloud.snapshot(), auto: autoCloud }, checks, comparison }; }
function enqueue(d) {
  const row = aggregatePayload(sim, d, `${Date.now()}-${++batchSeq}`);
  const q = queues.get(d.id); q.push(row); if (q.length > 100) { q.shift(); sim.addEvent('warning', '本地缓存已满，丢弃最旧批次', '', d.id); }
  d.peoplePassages = 0; d.vehiclePassages = 0; d.aggregate = { frames: 0, ttc: 0, samples: 0 };
  d.queue = q.length; persist(); return row;
}
function flush(d) {
  const q = queues.get(d.id);
  if (!d.online || !q.length || inflight.has(d.id)) return;
  const taskEpoch = epoch;
  inflight.add(d.id);
  setTimeout(() => {
    inflight.delete(d.id);
    if (taskEpoch !== epoch || !d.online) return;
    if (sim.rng() * 100 < sim.config.packetLoss) { sim.addEvent('network', '上传丢包，保留待重试', `队列 ${q.length}`, d.id); return; }
    const row = q[0]; if (!row) return;
    const result = cloud.receive(row); q.shift(); d.queue = q.length; d.lastUpload = sim.time; d.uploaded++;
    sim.addEvent('cloud', result.duplicate ? '重复批次已忽略' : '统计已上传云端', `仅聚合数据 · ${row.id.slice(-6)}`, d.id);
    persist();
  }, Math.max(20, sim.config.networkLatency));
}
function deploy(d, template, params, fault = null) {
  if (['downloading', 'validating'].includes(d.updateState)) return '该设备正在更新';
  const generation = d.seenGeneration + 1;
  const candidate = { deviceId: fault === 'wrong-device' ? 'E99' : d.id, generation,
    version: `P${generation}`, name: TEMPLATES[template]?.name || '自定义',
    roiVersion: d.roiVersion, expiresAt: sim.time + 7200, params: { ...(params || TEMPLATES[template] || TEMPLATES.normal) } };
  if (fault === 'bounds') candidate.params.emergency = 9;
  if (fault === 'replay') candidate.generation = d.seenGeneration;
  d.desiredVersion = candidate.version;
  if (!d.online) { d.updateState = 'pending'; d.pendingCandidate = candidate; sim.addEvent('network', '设备离线，策略等待接收', candidate.version, d.id); return null; }
  const taskEpoch = epoch;
  d.updateState = 'downloading'; sim.addEvent('policy', '接收候选策略', `${candidate.version} · 后台下载`, d.id);
  setTimeout(() => {
    if (taskEpoch !== epoch) return;
    if (!d.online) { d.updateState = 'pending'; d.pendingCandidate = candidate; return; }
    d.updateState = 'validating';
    setTimeout(() => {
      if (taskEpoch !== epoch) return;
      if (!d.online) { d.updateState = 'pending'; d.pendingCandidate = candidate; return; }
      sim.activatePolicy(d.id, candidate); persist();
    }, 600);
  }, 700 + sim.config.networkLatency);
  return null;
}

app.get('/api/state', (_, res) => res.json(snapshot()));
app.get('/api/health', (_, res) => res.json({ ok: true, source: 'synthetic-ground-truth', ml: cloud.ml.state }));
app.post('/api/action', (req, res) => {
  const { type, ...data } = req.body || {}; let error = null;
  const d = sim.devices.find(x => x.id === data.deviceId);
  switch (type) {
    case 'config': sim.configure(data.patch || {}); break;
    case 'preset': sim.preset(data.name); break;
    case 'scenario': error = sim.demonstrateScenario(data.key, data.direction ?? null); break;
    case 'inject': sim.inject(data.deviceId); break;
    case 'network': if (d) { d.online = !!data.online; sim.addEvent('network', d.online ? '5G 上行已恢复' : '5G 上行已断开', d.online ? '本地缓存等待补传' : '本地识别与预警继续', d.id);
      if (d.online && d.pendingCandidate) { const c = d.pendingCandidate; d.pendingCandidate = null; sim.activatePolicy(d.id, c); }
    } else error = '设备不存在'; break;
    case 'camera': if (d) { d.camera = !!data.enabled; sim.addEvent('security', d.camera ? '感知已恢复' : '摄像头断流', d.camera ? '' : '故障状态，不显示通畅', d.id); } else error = '设备不存在'; break;
    case 'upload': for (const device of d ? [d] : sim.devices) { enqueue(device); flush(device); } break;
    case 'autoCloud': autoCloud = !!data.enabled; sim.addEvent('cloud', autoCloud ? '周期汇总已启用' : '周期汇总已关闭', '演示周期 30 仿真秒'); break;
    case 'deploy': error = d ? deploy(d, data.template, data.params, data.fault) : '设备不存在'; break;
    case 'recommend': for (const device of d ? [d] : sim.devices) { const row = cloud.rows.find(x => x.deviceId === device.id); if (row) deploy(device, row.prediction.template); else sim.addEvent('warning', '请先上传本段统计', '', device.id); } break;
    case 'rollback': error = d ? sim.rollback(d.id) : '设备不存在'; persist(); break;
    case 'duplicate': if (cloud.rows[0]) { const response = cloud.receive(cloud.rows[0]); sim.addEvent('test', '重复批次幂等测试', response.duplicate ? '已拒绝重复入库' : '未识别重复'); } else error = '请先上传一批统计'; break;
    case 'checks': checks = runChecks(); sim.addEvent('test', '规则验证完成', `${checks.passed}/${checks.total} 通过 · 非视觉性能测试`); break;
    case 'compare': comparison = comparePolicies(sim.config.seed); sim.addEvent('test', '固定轨迹对照完成', `${comparison.count} 个事件 · B0/B1/B2`); break;
    case 'reset': epoch++; sim.reset(Number.isInteger(data.seed) ? data.seed : 2026); queues.forEach(q => q.splice(0)); inflight.clear(); cloud.rows = []; cloud.batchKeys.clear(); checks = null; comparison = null; lastAuto = 0; persist(); break;
    default: error = '未知操作';
  }
  res.status(error ? 400 : 200).json({ ok: !error, error, state: snapshot() });
});
app.get('/api/export', (req, res) => {
  const payload = { exportedAt: new Date().toISOString(), provenance: '轨迹真值规则仿真，未运行摄像头检测，不代表真实道路安全结论', config: sim.config,
    devices: sim.snapshot().devices, aggregates: cloud.rows, events: sim.events, checks, comparison, ml: cloud.ml };
  if (req.query.format === 'csv') {
    const rows = [['time_s', 'device', 'type', 'title', 'detail'], ...sim.events.map(e => [e.time.toFixed(2), e.deviceId || '', e.type, e.title, e.detail])];
    const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    res.setHeader('Content-Disposition', 'attachment; filename="campus-events.csv"'); res.type('text/csv').send(csv);
  } else { res.setHeader('Content-Disposition', 'attachment; filename="campus-experiment.json"'); res.json(payload); }
});

app.use(express.static(resolve(root, 'dist')));
app.get('*', (_, res) => res.sendFile(resolve(root, 'dist/index.html')));
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', socket => { socket.send(JSON.stringify(snapshot())); });
let previous = performance.now(), broadcastAt = 0;
setInterval(() => {
  const now = performance.now(); const dt = (now - previous) / 1000; previous = now; sim.step(dt);
  if (autoCloud && sim.time - lastAuto >= 30) { lastAuto = sim.time; sim.devices.forEach(enqueue); }
  if (now - broadcastAt > 125) { broadcastAt = now; const msg = JSON.stringify(snapshot()); for (const client of wss.clients) if (client.readyState === 1 && client.bufferedAmount < 500_000) client.send(msg); }
}, 50);
setInterval(() => sim.devices.forEach(flush), 2000);

const initialPort = Number(process.env.PORT || 5173);
function listen(port) {
  server.once('error', error => { if (error.code === 'EADDRINUSE') listen(port + 1); else throw error; });
  server.listen(port, '127.0.0.1', () => console.log(`CampusLab ready at http://localhost:${port}`));
}
listen(initialPort);
