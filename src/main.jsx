import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDownToLine, ArrowUpFromLine, ArrowUpRight, AudioLines, Bell, Camera, Check,
  CheckCircle2, ChevronDown, ChevronRight, Cloud, CloudUpload, Code2, Database, Download,
  Eye, FlaskConical, Focus, Gauge, GraduationCap, Layers3, Link2, ListFilter, LoaderCircle,
  Map, MapPin, Maximize2, Monitor, Moon, MoreHorizontal, Network, Pause, Play, Radio,
  RotateCcw, Route, Send, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, Sun,
  TriangleAlert, Users, Video, Volume2, VolumeX, Wifi, WifiOff, X, Zap,
} from 'lucide-react';
import { CampusScene } from './scene.js';
import { ALERT_SOUNDS, AlertSoundRouter, AlertSoundPlayer } from './alert-sounds.js';
import './style.css';

const LEVEL = { '-1': '感知故障', 0: '常态监测', 1: '来车警告', 2: '紧急避让' };
const TEMPLATE = { normal: { name: '常态', warning: 5, emergency: 2.5, crowd: 8, cooldown: 5 }, peak: { name: '高峰', warning: 5.5, emergency: 3, crowd: 6, cooldown: 5 }, protect: { name: '加强保护', warning: 6, emergency: 3.5, crowd: 4, cooldown: 3 } };
const STATUS = { active: '已生效', pending: '等待联网', downloading: '接收候选', validating: '校验中', rejected: '已拒绝', rolled_back: '已回退' };
const NAV = [{ id: 'scene', name: '场景', icon: SlidersHorizontal }, { id: 'policy', name: '策略', icon: Settings2 }, { id: 'cloud', name: '云端', icon: Cloud }, { id: 'tests', name: '验证', icon: FlaskConical }, { id: 'logs', name: '记录', icon: ListFilter }];
const formatTime = t => `${Math.floor(t / 60).toString().padStart(2, '0')}:${Math.floor(t % 60).toString().padStart(2, '0')}`;

function IconButton({ icon: Icon, label, onClick, active, ...props }) {
  return <button type="button" className={`icon-btn ${active ? 'active' : ''}`} aria-label={label} data-tooltip={label} onClick={onClick} {...props}><Icon size={17} /></button>;
}
function Slider({ label, value, unit = '', min = 0, max = 100, step = 1, onChange, id }) {
  return <label className="slider-field" htmlFor={id}><span className="field-heading"><span>{label}</span><strong>{value}<small>{unit}</small></strong></span><input id={id} aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} style={{ '--fill': `${(value - min) / (max - min) * 100}%` }} /><span className="range-ends"><span>{min}{unit}</span><span>{max}{unit}</span></span></label>;
}
function Toggle({ label, checked, onChange, icon: Icon }) {
  return <label className="toggle-row"><span>{Icon && <Icon size={15} />}{label}</span><input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} /><span className="switch" aria-hidden="true" /></label>;
}
function Section({ title, children, extra }) {
  return <section className="control-section"><div className="section-title"><h3>{title}</h3>{extra}</div>{children}</section>;
}
function Sparkline({ values = [], color = '#17917e', threshold }) {
  const data = values.length ? values : [7, 7, 7, 7];
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(data.length - 1, 1) * 240).toFixed(1)},${(49 - Math.max(0, Math.min(7, v)) / 7 * 43).toFixed(1)}`).join(' ');
  return <svg className="sparkline" viewBox="0 0 240 54" preserveAspectRatio="none" role="img" aria-label="近 40 秒 TTC 趋势"><path d="M0 49 H240 M0 27 H240 M0 6 H240" stroke="#e4e9e7" strokeWidth="0.7" fill="none" />{threshold && <line x1="0" x2="240" y1={49 - threshold / 7 * 43} y2={49 - threshold / 7 * 43} stroke="#dc9b46" strokeDasharray="3 4" strokeWidth="0.7" />}<path d={d} fill="none" stroke={color} strokeWidth="1.7" vectorEffect="non-scaling-stroke" /></svg>;
}
function Scene({ state, selected, onSelect, view, observerId, sceneRef }) {
  const host = useRef();
  const callback = useRef(onSelect); callback.current = onSelect;
  useEffect(() => {
    try { sceneRef.current = new CampusScene(host.current, id => callback.current(id)); }
    catch (e) { host.current.innerHTML = `<div class="canvas-error">三维渲染未能启动：${String(e.message).replace(/[<>]/g, '')}</div>`; }
    return () => { sceneRef.current?.dispose(); sceneRef.current = null; };
  }, []);
  useEffect(() => { if (state) sceneRef.current?.update(state); }, [state]);
  useEffect(() => {
    if (view === 'follow' || view === 'firstPerson') sceneRef.current?.setObserver(observerId, view);
    else sceneRef.current?.setView(view);
  }, [view, observerId]);
  return <div className="scene-host" ref={host} />;
}

function App() {
  const [state, setState] = useState(null), [connected, setConnected] = useState(false), [tab, setTab] = useState('scene');
  const [selected, setSelected] = useState('E01'), [view, setView] = useState('overview'), [observerId, setObserverId] = useState(null), [toast, setToast] = useState(null);
  const [template, setTemplate] = useState('normal'), [draft, setDraft] = useState({ ...TEMPLATE.normal });
  const [sound, setSound] = useState(false), [showAbout, setShowAbout] = useState(false), [logFilter, setLogFilter] = useState('all');
  const sceneRef = useRef(), audio = useRef(), player = useRef(), soundRouter = useRef(new AlertSoundRouter()), latest = useRef(null);
  latest.current = state;
  const wasPaused = useRef(false);
  function notice(text, error = false) { setToast({ text, error }); }
  async function act(type, data = {}) {
    if (type === 'config') setState(s => {
      if (!s) return s;
      const config = { ...s.config, ...data.patch };
      if (data.patch.scenarios) config.scenarios = { ...s.config.scenarios, ...data.patch.scenarios };
      return { ...s, config };
    });
    if (type === 'network' || type === 'camera') setState(s => s ? { ...s, devices: s.devices.map(d => d.id === data.deviceId ? { ...d, ...(type === 'network' ? { online: data.online } : { camera: data.enabled }) } : d) } : s);
    try {
      const response = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, ...data }) });
      const body = await response.json();
      if (!body.ok) { notice(body.error, true); return; }
      if (body.state) setState(body.state);
      return body;
    } catch { notice('服务连接失败，请检查本地服务', true); }
  }
  useEffect(() => {
    let ws, retry, disposed = false;
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.onopen = () => { setConnected(true); };
      ws.onmessage = e => { const data = JSON.parse(e.data); setState(data); window.__campusState = data; };
      ws.onclose = () => { setConnected(false); if (!disposed) retry = setTimeout(connect, 1500); };
    };
    connect(); return () => { disposed = true; clearTimeout(retry); ws?.close(); };
  }, []);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4200); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => {
    if (!state) return;
    if (state.config.paused && !wasPaused.current) player.current?.stop();
    wasPaused.current = state.config.paused;
    const kind = soundRouter.current.next(state, performance.now() / 1000, !sound || state.config.paused || audio.current?.state !== 'running');
    if (kind) player.current?.play(kind);
  }, [state, sound]);
  useEffect(() => () => { player.current?.stop(); audio.current?.close(); }, []);
  async function enableSound() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('当前浏览器不支持提示音');
    audio.current ||= new AudioContextClass();
    player.current ||= new AlertSoundPlayer(audio.current);
    await audio.current.resume();
    if (audio.current.state !== 'running') throw new Error('提示音未能启用，请再次点击');
    if (latest.current) soundRouter.current.rebase(latest.current);
    setSound(true);
  }
  async function toggleSound() {
    if (sound) { player.current?.stop(); setSound(false); return; }
    try { await enableSound(); notice('提示音已开启：警告双短音，紧急高低交替，停车下降三音'); }
    catch (error) { notice(error.message, true); }
  }
  async function previewSound(kind) {
    try {
      await enableSound(); player.current.play(kind);
      const spec = ALERT_SOUNDS[kind], last = spec.notes.at(-1);
      soundRouter.current.until = performance.now() / 1000 + last[0] + last[2] + 0.2;
      soundRouter.current.priority = spec.priority;
      notice(`试听：${spec.name}`);
    }
    catch (error) { notice(error.message, true); }
  }
  async function demonstrate(key, direction = null) {
    const result = await act('scenario', { key, direction });
    if (!result) return;
    await act('config', { patch: { paused: false, timeScale: 0.5 } });
    const focus = key === 'highSpeedMotorcycle' ? 'E03' : 'turnDemo';
    setSelected(key === 'highSpeedMotorcycle' ? 'E03' : 'E02'); setView(focus); sceneRef.current?.setView(focus);
    if (window.matchMedia('(max-width: 760px)').matches) document.querySelector('.viewport')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    notice('已开始 0.5× 演示，并聚焦路口；橙色轨迹显示转向过程');
  }
  const config = state?.config || {};
  const devices = state?.devices || [];
  const device = devices.find(d => d.id === selected);
  const configChange = patch => act('config', { patch });
  const select = id => { setSelected(id); };
  const minTtc = devices.reduce((n, d) => d.ttc === null ? n : Math.min(n, d.ttc), Infinity);
  const alerts = devices.filter(d => d.level > 0).length;
  const activeAlert = devices.filter(d => d.level > 0 || d.waitingVehicle).sort((a, b) => (a.ttc ?? Infinity) - (b.ttc ?? Infinity))[0];
  const alertPair = activeAlert?.lastPair?.split('/') || (activeAlert?.waitingVehicle ? [activeAlert.waitingVehicle.personId, activeAlert.waitingVehicle.vehicleId] : []);
  const alertVehicle = state?.cars.find(c => c.id === alertPair[1]);
  const entities = [...(state?.people || []), ...(state?.cars || [])];
  const entitiesById = new globalThis.Map(entities.map(entity => [entity.id, entity]));
  const alertEntities = alertPair.map(id => entitiesById.get(id)).filter(Boolean);
  const demoEntities = entities.filter(entity => entity.scenario && entity.scenario !== 'manual');
  const priorityIds = new Set([...alertEntities, ...demoEntities].map(entity => entity.id));
  const observerOptions = [
    { label: '当前预警目标', items: alertEntities },
    { label: '演示场景目标', items: demoEntities.filter(entity => !alertEntities.some(alertEntity => alertEntity.id === entity.id)) },
    { label: '全部场景目标', items: entities.filter(entity => !priorityIds.has(entity.id)) },
  ].filter(group => group.items.length);
  const observerEntity = observerId ? entitiesById.get(observerId) : null;
  const events = state?.events || [];
  const visibleEvents = events.filter(e => logFilter === 'all' || e.type === logFilter);
  const canApply = Number(draft.warning) > Number(draft.emergency) && draft.warning >= 4 && draft.warning <= 7 && draft.emergency >= 2 && draft.emergency <= 4 && draft.crowd >= 3 && draft.crowd <= 20 && draft.cooldown >= 1 && draft.cooldown <= 10;
  const field = (key, value) => setDraft(d => ({ ...d, [key]: Number(value) }));
  const downloadCapture = () => { const url = sceneRef.current?.capture(); if (url) { const a = document.createElement('a'); a.href = url; a.download = `campus-${Math.floor(state?.time || 0)}s.png`; a.click(); notice('场景快照已导出'); } };
  const observe = mode => {
    const targetId = observerId || alertEntities[0]?.id || demoEntities[0]?.id || entities[0]?.id;
    if (!targetId) { notice('当前场景没有可观察的人或车辆', true); return; }
    setObserverId(targetId); setView(mode);
  };
  const exitObserver = () => { setObserverId(null); setView('overview'); };
  const sceneSelect = target => {
    if (target.type === 'entity') { setObserverId(target.id); setView('follow'); }
    else setSelected(target.id);
  };
  useEffect(() => {
    if (observerId && state && !entitiesById.has(observerId)) {
      setObserverId(null); setView('overview'); notice('观察目标已离开场景，已返回全景');
    }
  }, [state?.people, state?.cars, observerId]);

  return <div className="app-shell">
    <header className="app-header">
      <a className="brand" href="/" aria-label="CampusLab 首页"><span className="brand-symbol"><GraduationCap size={23} /></span><span><strong>Campus<span>Lab</span></strong><small>校园路口安全仿真实验室</small></span></a>
      <div className="header-site"><span className="site-separator" /><MapPin size={15} /><span>明理路 · 综合教学楼</span><span className="tag muted">三节点场景</span></div>
      <div className="header-actions"><span className={`connection ${connected ? '' : 'offline'}`}><i />{connected ? '仿真服务在线' : '正在连接服务'}</span><IconButton icon={Download} label="导出完整实验 JSON" onClick={() => location.assign('/api/export')} /><IconButton icon={Code2} label="实验数据来源" onClick={() => setShowAbout(true)} /></div>
    </header>
    <div className="workspace">
      <aside className="left-panel">
        <nav className="main-tabs" aria-label="实验控制">{NAV.map(({ id, name, icon: Icon }) => <button role="tab" aria-selected={tab === id} key={id} onClick={() => setTab(id)} className={tab === id ? 'selected' : ''}><Icon size={17} /><span>{name}</span></button>)}</nav>
        <div className="panel-body">
          {tab === 'scene' && <>
            <div className="panel-heading"><div><span className="eyebrow">SCENE CONTROL</span><h2>路口环境</h2></div><span className="live-dot">LIVE</span></div>
            <Section title="场景预设"><div className="preset-grid">{[{ id: 'normal', name: '日常通行', icon: Sun }, { id: 'peak', name: '下课高峰', icon: Users }, { id: 'rain', name: '雨天湿滑', icon: Cloud }, { id: 'blind', name: '转角盲区', icon: Eye }].map(({ id, name, icon: Icon }) => <button key={id} className={`preset ${config.pressure === id ? 'chosen' : ''}`} onClick={() => act('preset', { name: id })}><Icon size={18} /><span>{name}</span></button>)}</div></Section>
            <Section title="人车通行" extra={<Users size={15} />}>
              <Slider id="population" label="行人数" value={config.population || 0} max={160} unit="人" onChange={v => configChange({ population: v })} />
              <Slider id="vehicles" label="背景车辆数" value={config.vehicles || 0} max={24} unit="辆" onChange={v => configChange({ vehicles: v })} />
              <Slider id="speed" label="期望车速" value={config.speed || 22} min={5} max={50} unit="km/h" onChange={v => configChange({ speed: v })} />
              <Slider id="compliance" label="驾驶礼让率" value={config.compliance ?? 88} unit="%" onChange={v => configChange({ compliance: v })} />
              <span className="meta-line">普通车流：自行车 / 汽车约 8:2；特殊摩托单独注入</span>
            </Section>
            <Section title="特殊交通事件">
              <Toggle label="高速摩托 35-45 km/h" icon={Zap} checked={config.scenarios?.highSpeedMotorcycle ?? false} onChange={v => configChange({ scenarios: { highSpeedMotorcycle: v } })} />
              <Toggle label="鬼探头 · 行人突然变向" icon={Eye} checked={config.scenarios?.ghostProbe ?? false} onChange={v => configChange({ scenarios: { ghostProbe: v } })} />
              <Toggle label="车辆急转弯" icon={Route} checked={config.scenarios?.sharpTurn ?? false} onChange={v => configChange({ scenarios: { sharpTurn: v } })} />
              <Toggle label="转角视野盲区" icon={Focus} checked={config.scenarios?.blindSpot ?? false} onChange={v => configChange({ scenarios: { blindSpot: v } })} />
              <div className="scenario-demos">{[{ key: 'highSpeedMotorcycle', name: '摩托车', detail: '独立摩托模型 · 高速接近' }, { key: 'sharpTurn', name: '急转弯', detail: '直行进入十字路口后突然右转 90°' }, { key: 'ghostProbe', name: '鬼探头', detail: '行人先直行，再突然左转或右转进入车道' }].map(item => <div className="scenario-demo" key={item.key}><span><b>{item.name}</b><small>{item.detail}</small></span>{item.key === 'ghostProbe' ? <div className="scenario-demo-actions">{['left', 'right'].map(direction => <button key={direction} className="btn" onClick={() => demonstrate(item.key, direction)} aria-label={`立即演示鬼探头${direction === 'left' ? '左转' : '右转'}`}><Play size={12} />{direction === 'left' ? '左转' : '右转'}</button>)}</div> : <button className="btn" onClick={() => demonstrate(item.key)} aria-label={`立即演示${item.name}`}><Play size={12} />演示</button>}</div>)}</div>
              <span className="meta-line">开关控制周期出现；演示按钮以 0.5× 播放并聚焦路口。鬼探头为行人直行途中突然变向，左右转可分别体验。急转弯车辆优先进入路口；遇到实体障碍仍会停车。橙色轨迹保留转向前后的路线。</span>
            </Section>
            <Section title="天气与环境" extra={<Sun size={15} />}>
              <Slider id="rain" label="降雨强度" value={config.rain || 0} unit="%" onChange={v => configChange({ rain: v })} />
              <Slider id="obstruction" label="转角遮挡压力" value={config.obstruction || 0} max={85} unit="%" onChange={v => configChange({ obstruction: v })} />
              <Slider id="hour" label="场景时刻" value={config.hour || 12} min={6} max={22} unit="时" onChange={v => configChange({ hour: v })} />
            </Section>
            <Section title="预警声音"><Toggle label="分级提示音" icon={Volume2} checked={sound} onChange={toggleSound} /><span className="meta-line">常态保持安静。警告双短音，紧急高低交替，保护停车下降三音；紧急升级优先，重复事件冷却。</span><div className="sound-previews">{Object.entries(ALERT_SOUNDS).map(([kind, spec]) => <button type="button" className="btn" key={kind} onClick={() => previewSound(kind)} aria-label={`试听${spec.name}`}><Volume2 size={14} />{spec.name}</button>)}</div><span className="meta-line">试听会开启声音，不改变场景或触发预警。暂停和关闭提示音会停止自动播报。</span></Section>
            <Section title="画面图层"><Toggle label="设备责任区 ROI" icon={Focus} checked={config.roi ?? true} onChange={v => configChange({ roi: v })} /><Toggle label="运动轨迹" icon={Route} checked={config.trajectories ?? true} onChange={v => configChange({ trajectories: v })} /></Section>
          </>}
          {tab === 'policy' && <>
            <div className="panel-heading"><div><span className="eyebrow">EDGE POLICY</span><h2>策略与在线更新</h2></div><Settings2 size={21} /></div>
            <Section title="发布目标"><label className="select-label">边缘设备<select aria-label="策略目标设备" value={selected} onChange={e => select(e.target.value)}>{devices.map(d => <option key={d.id} value={d.id}>{d.id} · {d.name}</option>)}</select></label><div className="version-pair"><span>当前 <b>{device?.activeVersion}</b></span><ArrowUpRight size={15} /><span>候选 <b>P{(device?.seenGeneration || 1) + 1}</b></span></div></Section>
            <Section title="参数模板"><div className="template-buttons">{Object.entries(TEMPLATE).map(([id, t]) => <button key={id} className={template === id ? 'chosen' : ''} onClick={() => { setTemplate(id); setDraft({ ...t }); }}>{t.name}</button>)}</div></Section>
            <Section title="候选参数"><div className="number-fields">{[{ k: 'warning', name: '警告 TTC', min: 4, max: 7, unit: '秒', step: 0.1 }, { k: 'emergency', name: '紧急 TTC', min: 2, max: 4, unit: '秒', step: 0.1 }, { k: 'crowd', name: '高峰人数', min: 3, max: 20, unit: '人', step: 1 }, { k: 'cooldown', name: '语音冷却', min: 1, max: 10, unit: '秒', step: 0.5 }].map(f => <label key={f.k}>{f.name}<div><input aria-label={f.name} type="number" min={f.min} max={f.max} step={f.step} value={draft[f.k]} onChange={e => field(f.k, e.target.value)} /><span>{f.unit}</span></div></label>)}</div>{!canApply && <p className="error-inline" role="alert">参数越界或警告 TTC 未大于紧急 TTC</p>}<button className="btn primary full" disabled={!canApply || ['downloading', 'validating'].includes(device?.updateState)} onClick={() => act('deploy', { deviceId: selected, template, params: draft })}><Send size={16} />下发并热更新</button><button className="btn full" onClick={() => act('rollback', { deviceId: selected })}><RotateCcw size={15} />回退上一有效版本</button></Section>
            <Section title="版本发布矩阵"><div className="release-matrix">{devices.map(d => <button key={d.id} onClick={() => select(d.id)} className={d.id === selected ? 'selected' : ''}><span><b>{d.id}</b><small>{d.policyName}</small></span><span>{d.activeVersion}<small className={d.updateState === 'rejected' ? 'red' : ''}>{STATUS[d.updateState]}</small></span></button>)}</div></Section>
            <Section title="策略保护"><div className="status-line"><ShieldCheck size={16} /><span>目标、版本、范围、有效期校验</span></div><div className="status-line"><Activity size={16} /><span>现场推理与更新并行</span></div></Section>
          </>}
          {tab === 'cloud' && <>
            <div className="panel-heading"><div><span className="eyebrow">CLOUD COLLABORATION</span><h2>云边协同</h2></div><Cloud size={22} /></div>
            <Section title="数据汇总"><div className="cloud-total"><strong>{state?.cloud.received || 0}</strong><span>已接收批次</span><Database size={26} /></div><button className="btn primary full" onClick={() => act('upload')}><CloudUpload size={16} />汇总上传全部设备</button><Toggle label="周期汇总 · 每 30 仿真秒" icon={RotateCcw} checked={state?.cloud.auto || false} onChange={v => act('autoCloud', { enabled: v })} /><span className="meta-line">部署设计周期 2 小时 · 当前为演示压缩</span></Section>
            <Section title="云端神经网络" extra={<span className={`tag ${state?.cloud.ml.state === 'ready' ? 'green' : 'muted'}`}>{state?.cloud.ml.state === 'ready' ? '就绪' : '训练中'}</span>}><div className="model-name"><Sparkles size={17} />MLP 5 → 12 → 8 → 3</div><div className="key-values"><span>合成训练样本<b>{state?.cloud.ml.samples || 1800}</b></span><span>独立留出样本<b>{state?.cloud.ml.testSamples || 360}</b></span><span>留出集准确率<b>{state?.cloud.ml.accuracy ?? '—'}{state?.cloud.ml.accuracy !== null ? '%' : ''}</b></span></div><span className="meta-line">标签：合成轨迹最近间距 · 非真实道路成绩</span></Section>
            <Section title="分设备风险建议">{devices.map(d => { const row = state?.cloud.rows.find(x => x.deviceId === d.id); return <div key={d.id} className="recommend-row"><span><b>{d.id}</b><small>{row ? `${row.people} 人 · ${row.cars} 车` : '尚未上传'}</small></span><span className="tag muted">{row ? TEMPLATE[row.prediction.template].name : '待分析'}</span></div>; })}<button className="btn full" onClick={() => act('recommend')}><Send size={15} />按设备发布云端建议</button></Section>
            <Section title="数据与隐私"><div className="status-line"><ShieldCheck size={16} /><span>仅上传匿名聚合数值</span></div><div className="key-values"><span>原始人像 / 视频<b>未上传</b></span><span>实验通信<b>本机 HTTP / WS</b></span></div></Section>
          </>}
          {tab === 'tests' && <>
            <div className="panel-heading"><div><span className="eyebrow">FAULT & VALIDATION</span><h2>故障与验证</h2></div><FlaskConical size={22} /></div>
            <Section title="目标节点"><select aria-label="测试设备" value={selected} onChange={e => select(e.target.value)}>{devices.map(d => <option key={d.id} value={d.id}>{d.id} · {d.name}</option>)}</select><Toggle label="5G 上行连接" icon={Wifi} checked={device?.online || false} onChange={v => act('network', { deviceId: selected, online: v })} /><Toggle label="摄像头数据流" icon={Video} checked={device?.camera || false} onChange={v => act('camera', { deviceId: selected, enabled: v })} /></Section>
            <Section title="通信压力"><Slider id="latency" label="模拟往返延迟" value={config.networkLatency || 0} max={3000} step={50} unit="ms" onChange={v => configChange({ networkLatency: v })} /><Slider id="loss" label="上传丢包率" value={config.packetLoss || 0} unit="%" onChange={v => configChange({ packetLoss: v })} /></Section>
            <Section title="安全与场景注入"><button className="btn full" onClick={() => act('inject', { deviceId: selected })}><TriangleAlert size={15} />注入人车交会</button><button className="btn full" onClick={() => act('deploy', { deviceId: selected, template: 'normal', fault: 'bounds' })}><ShieldCheck size={15} />注入越界策略</button><button className="btn full" onClick={() => act('deploy', { deviceId: selected, template: 'normal', fault: 'wrong-device' })}><Network size={15} />注入错设备策略</button><button className="btn full" onClick={() => act('deploy', { deviceId: selected, template: 'normal', fault: 'replay' })}><RotateCcw size={15} />重放旧发布代次</button><button className="btn full" onClick={() => act('duplicate')}><Layers3 size={15} />重复批次测试</button></Section>
            <Section title="规则回归检查" extra={state?.checks && <span className="tag green">{state.checks.passed}/{state.checks.total}</span>}><button className="btn primary full" onClick={() => act('checks')}><Play size={15} />运行 10 项检查</button>{state?.checks?.results.map(r => <div key={r.id} className="check-result"><CheckCircle2 size={15} className={r.passed ? 'green-text' : 'red'} /><span><b>{r.id} · {r.name}</b><small>{r.detail}</small></span></div>)}</Section>
            <Section title="固定轨迹对照" extra={<span className="tag muted">120 事件</span>}><button className="btn full" onClick={() => act('compare')}><Activity size={15} />运行 B0 / B1 / B2 对比</button>{state?.comparison && <><span className="meta-line">危险 {state.comparison.dangerous} · 安全 {state.comparison.safe} · 种子 {state.comparison.seed}</span><div className="comparison-results">{state.comparison.rows.map(row => <div key={row.id}><div><strong>{row.id}</strong><span>{row.name}</span></div><dl><div><dt>及时召回</dt><dd>{row.recall ?? '—'}%</dd></div><div><dt>误报 / 漏报</dt><dd>{row.fp} / {row.fn}</dd></div><div><dt>语音次数</dt><dd>{row.voices}</dd></div><div><dt>平均提前</dt><dd>{row.lead ?? '—'}s</dd></div></dl></div>)}</div><span className="meta-line">独立最近间距标签 · 至少提前 0.5s 才计成功 · 合成场景结果</span></>}</Section>
          </>}
          {tab === 'logs' && <>
            <div className="panel-heading"><div><span className="eyebrow">EXPERIMENT RECORD</span><h2>事件与记录</h2></div><Database size={21} /></div>
            <Section title="导出实验"><a className="btn full primary" href="/api/export"><Download size={15} />实验记录 JSON</a><a className="btn full" href="/api/export?format=csv"><ArrowDownToLine size={15} />事件明细 CSV</a><button className="btn full" onClick={downloadCapture}><Camera size={15} />导出三维场景快照</button></Section>
            <Section title="事件筛选"><select aria-label="事件类型" value={logFilter} onChange={e => setLogFilter(e.target.value)}><option value="all">全部事件</option><option value="danger">紧急预警</option><option value="policy">策略与版本</option><option value="cloud">数据上传</option><option value="security">安全与故障</option><option value="network">网络事件</option></select></Section>
            <div className="long-events">{visibleEvents.map(e => <Event key={e.id} event={e} />)}</div>
          </>}
        </div>
        <div className="panel-footer"><ShieldCheck size={13} /><span>轨迹真值仿真 · 无人像采集</span><button onClick={() => setShowAbout(true)} aria-label="数据来源详情"><ChevronRight size={14} /></button></div>
      </aside>

      <main className="main-stage">
        <div className="metric-bar"><div><Users size={16} /><span>场景行人</span><strong>{state?.people.length || 0}<small>人</small></strong></div><div><Route size={16} /><span>场景车辆</span><strong>{state?.cars.length || 0}<small>辆</small></strong></div><div><Radio size={16} /><span>边缘在线</span><strong>{devices.filter(d => d.online).length}<small>/ 3</small></strong></div><div className={alerts ? 'alert-metric' : ''}><Activity size={16} /><span>最小 TTC</span><strong>{Number.isFinite(minTtc) ? minTtc.toFixed(1) : '—'}<small>s</small></strong></div></div>
        <div className={`viewport ${view === 'firstPerson' ? 'is-first-person' : ''}`} data-camera-mode={view} data-observer-id={observerId || ''}>
          <Scene state={state} selected={selected} onSelect={sceneSelect} view={view} observerId={observerId} sceneRef={sceneRef} />
          <div className="scene-caption"><span className="tag scene-live"><i />{config.paused ? '已暂停' : '实时仿真'}</span><div><h1>综合教学楼路口</h1><span>明理路 × 知行路</span></div></div>
          {activeAlert && <div className={`risk-banner level-${activeAlert.level}`} role="status">
            <span className="risk-banner-icon">{activeAlert.level === 2 ? '!' : '↗'}</span>
            <div><strong>{activeAlert.level === 2 ? '紧急避让' : activeAlert.level === 1 ? '前方人车冲突预警' : '车辆已停让 · 行人通行'} · {activeAlert.name}</strong><small>{alertPair[0] || '行人'} ↔ {alertPair[1] || '车辆'} · {alertVehicle?.yielding ? (alertVehicle.speed < 0.15 ? '车辆等待行人通过后再起步' : '车辆正向交会点前减速') : '预测交会，请注意'}</small></div>
            <b>{activeAlert.ttc === null ? '停让中' : `${activeAlert.ttc.toFixed(1)}s`}</b>
          </div>}
          <div className="view-tools"><IconButton icon={Map} label="路口全景" active={view === 'overview'} onClick={() => setView('overview')} /><IconButton icon={Layers3} label="俯视视角" active={view === 'top'} onClick={() => setView('top')} /><IconButton icon={Eye} label="行人视角" active={view === 'street'} onClick={() => setView('street')} /><span /><IconButton icon={Focus} label="聚焦所选边缘设备" onClick={() => setView(selected)} /><IconButton icon={Camera} label="场景快照" onClick={downloadCapture} /></div>
          <div className="observer-tools">
            <label className="observer-select"><span>观察对象</span><select aria-label="观察对象" value={observerId || ''} onChange={e => e.target.value ? setObserverId(e.target.value) : exitObserver()}>
              <option value="">选择人或车</option>
              {observerOptions.map(group => <optgroup key={group.label} label={group.label}>{group.items.map(entity => <option key={entity.id} value={entity.id}>{entity.scenario ? '演示 · ' : ''}{entity.id} · {entity.kind ? ({ bike: '自行车', motorcycle: '摩托车', car: '汽车', bus: '巴士' }[entity.kind] || '车辆') : '行人'}</option>)}</optgroup>)}
            </select></label>
            <IconButton icon={Focus} label="跟随观察目标" active={view === 'follow'} onClick={() => observe('follow')} />
            <IconButton icon={Eye} label="第一人称视角" active={view === 'firstPerson'} onClick={() => observe('firstPerson')} />
            {(view === 'follow' || view === 'firstPerson') && <IconButton icon={X} label="返回全景" onClick={exitObserver} />}
          </div>
          {view === 'firstPerson' && observerEntity && <div className={`observer-overlay ${observerEntity.kind ? 'observer-vehicle' : 'observer-person'}`} aria-hidden="true">
            <span>{observerEntity.id} · {observerEntity.kind ? '第一人称驾驶视角' : '第一人称行人视角'}</span>
            {observerEntity.kind === 'car' || observerEntity.kind === 'bus' ? <div className="car-cockpit"><i /><b /></div> : observerEntity.kind ? <div className="bike-handlebar"><i /><b /></div> : null}
          </div>}
          {!state && <div className="loading-scene"><LoaderCircle size={25} className="spin" /><span>连接仿真引擎</span></div>}
          <div className="scene-legend"><span><i style={{ background: '#279e8d' }} />出口 E01</span><span><i style={{ background: '#4586d4' }} />交汇 E02</span><span><i style={{ background: '#b88a42' }} />转角 E03</span></div>
          <div className="playback"><IconButton icon={config.paused ? Play : Pause} label={config.paused ? '继续仿真' : '暂停仿真'} onClick={() => configChange({ paused: !config.paused })} /><span className="timecode">{formatTime(state?.time || 0)}</span><div className="speed-buttons">{[0.5, 1, 2, 4].map(n => <button key={n} className={config.timeScale === n ? 'chosen' : ''} onClick={() => configChange({ timeScale: n })}>{n}×</button>)}</div><span className="toolbar-divider" /><IconButton icon={RotateCcw} label="重置固定种子 2026" onClick={() => { act('reset', { seed: 2026 }); notice('已重置，随机种子 2026'); }} /><IconButton icon={sound ? Volume2 : VolumeX} label={sound ? '关闭提示音' : '开启提示音'} active={sound} onClick={toggleSound} /></div>
          <div className="scene-coordinate">N <span>↑</span><small>米制坐标</small></div>
        </div>
        <div className="device-strip" aria-label="边缘节点">{devices.map(d => <button key={d.id} className={`device-summary ${selected === d.id ? 'selected' : ''}`} onClick={() => select(d.id)}><div className="device-title"><span className="device-id" style={{ '--node': d.color }}><Radio size={14} />{d.id}</span><span className={`state-label level-${d.level}`}>{LEVEL[d.level]}</span></div><strong>{d.name}</strong><div className="device-readings"><span>TTC <b>{d.ttc === null ? '—' : d.ttc.toFixed(1)}<small>s</small></b></span><span>{d.people} 人 · {d.cars} 车</span><span className={!d.online ? 'red' : ''}>{d.online ? <Wifi size={12} /> : <WifiOff size={12} />}{d.activeVersion}</span></div></button>)}</div>
        <footer className="stage-footer"><span><i className="tiny-dot" />YUKA 运动引擎 / 米制坐标风险预测</span><span>种子 {config.seed || 2026} · 本地实验</span></footer>
      </main>

      <aside className="right-panel">
        <div className="right-heading"><span>节点监测</span><span className="tag muted">{selected}</span></div>
        {device && <>
          <div className="node-detail"><div className="node-heading"><span className="node-symbol" style={{ background: `${device.color}18`, color: device.color }}><Radio size={22} /></span><div><h2>{device.name}</h2><span>{device.id} · 责任区 {device.radius}m</span></div><button className="focus-small" title="聚焦设备" onClick={() => setView(selected)}><Focus size={16} /></button></div><div className={`risk-display risk-${device.level}`}><span>{LEVEL[device.level]}</span><strong>{device.ttc === null ? '—' : device.ttc.toFixed(2)}<small>TTC / s</small></strong></div><div className="trend-title"><span>TTC 动态趋势</span><small>最近 40s</small></div><Sparkline values={device.history.map(x => x.ttc)} color={device.level === 2 ? '#da6756' : '#17917e'} threshold={device.effective?.emergency || 2.5} /><div className="key-values"><span>有效模式<b>{device.mode || '常态'}</b></span><span>警告 / 紧急<b>{device.effective?.warning || device.policy.warning}s / {device.effective?.emergency || device.policy.emergency}s</b></span><span>同级语音抑制<b>{device.suppressed} 次</b></span><span>上行连接<b className={device.online ? 'green-text' : 'red'}>{device.online ? '5G · 模拟连接' : '离线自治'}</b></span><span>等待补传<b>{device.queue} 批</b></span></div></div>
          <div className="version-detail"><div className="section-title"><h3>运行版本</h3><button className="text-link" onClick={() => setTab('policy')}>管理<ArrowUpRight size={12} /></button></div><div className="version-tags"><span>策略 <b>{device.activeVersion}</b></span><span>运动模型 <b>{device.modelVersion}</b></span></div><div className="version-state"><i className={['downloading', 'validating'].includes(device.updateState) ? 'pulse' : ''} />{STATUS[device.updateState]}<span>ROI v{device.roiVersion}</span></div></div>
        </>}
        <div className="event-heading"><h3>实时事件</h3><span>{events.length}</span><button onClick={() => setTab('logs')} aria-label="全部事件"><MoreHorizontal size={17} /></button></div>
        <div className="recent-events" aria-live="off">{events.slice(0, 10).map(e => <Event key={e.id} event={e} compact />)}</div>
        <div className="right-bottom"><ShieldCheck size={14} /><span>云端仅接收统计结果</span></div>
      </aside>
    </div>
    {toast && <div className={`toast ${toast.error ? 'error' : ''}`} role="status">{toast.error ? <TriangleAlert size={17} /> : <CheckCircle2 size={17} />}<span>{toast.text}</span><button onClick={() => setToast(null)} aria-label="关闭提示"><X size={14} /></button></div>}
    {showAbout && <div className="modal-backdrop" onClick={() => setShowAbout(false)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={e => e.stopPropagation()}><div className="modal-title"><h2 id="about-title">实验来源与能力边界</h2><IconButton icon={X} label="关闭" onClick={() => setShowAbout(false)} /></div><div className="source-table"><div><span>场景输入</span><b>程序生成的米制轨迹真值</b></div><div><span>运动与渲染</span><b>YUKA + Three.js</b></div><div><span>边缘节点</span><b>3 个独立配置的逻辑节点</b></div><div><span>云端预测</span><b>TensorFlow.js 合成数据 MLP</b></div><div><span>通信链路</span><b>本机 HTTP / WebSocket，5G 故障仿真</b></div><div><span>原始人像 / 视频</span><b>未采集，未上传</b></div></div><p>本实验验证轨迹风险规则、策略更新和通信容错；未运行摄像头目标检测，不代表 YOLO 识别率、真实 5G 性能或道路安全认证。云端样本为合成数据，显示成绩只对应合成留出集。</p><p>遮挡压力通过转角可见距离近似影响感知，坐标真值仍用于物理计算，不等同真实视觉漏检。模型或系统程序 OTA 尚未接入，当前在线更新对象为策略参数。</p><button className="btn primary full" onClick={() => setShowAbout(false)}>返回实验</button></div></div>}
  </div>;
}

function Event({ event, compact = false }) {
  const Icon = event.type === 'danger' || event.type === 'warning' ? TriangleAlert : event.type === 'cloud' ? Cloud : event.type === 'policy' ? Settings2 : event.type === 'security' ? ShieldCheck : event.type === 'network' ? Wifi : event.type === 'test' ? FlaskConical : Activity;
  return <div className={`event event-${event.type}`}><div className="event-icon"><Icon size={14} /></div><div><div className="event-first"><strong>{event.title}</strong><time>{formatTime(event.time)}</time></div><p>{event.deviceId && <b>{event.deviceId} · </b>}{event.detail}</p></div></div>;
}

createRoot(document.getElementById('root')).render(<App />);
