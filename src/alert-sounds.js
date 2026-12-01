export const ALERT_SOUNDS = {
  warning: { name: '警告 · 双短音', priority: 1, wave: 'sine', volume: 0.065, notes: [[0, 620, 0.14], [0.24, 620, 0.14]] },
  danger: { name: '紧急 · 高低交替', priority: 3, wave: 'triangle', volume: 0.075, notes: [[0, 1050, 0.16], [0.2, 740, 0.16], [0.4, 1050, 0.16], [0.6, 740, 0.2]] },
  stop: { name: '保护停车 · 下降三音', priority: 2, wave: 'sine', volume: 0.065, notes: [[0, 880, 0.16], [0.22, 660, 0.16], [0.44, 440, 0.24]] },
};
export function eventSound(event) {
  if (event.audioAllowed === false || event.detail?.includes('冷却')) return null;
  if (event.type === 'warning') return 'warning';
  if (event.type === 'danger') return event.detail?.includes('保护停车') ? 'stop' : 'danger';
  return null;
}

// Advance the cursor even for suppressed/dropped events: never queue stale alarms.
export class AlertSoundRouter {
  constructor() { this.cursor = null; this.time = null; this.recent = new Map(); this.until = 0; this.priority = 0; }
  rebase(snapshot) {
    this.cursor = Math.max(0, ...snapshot.events.map(e => e.id)); this.time = snapshot.time;
    this.recent.clear(); this.until = 0; this.priority = 0;
  }
  next(snapshot, now, silent = false) {
    const maxId = Math.max(0, ...snapshot.events.map(e => e.id));
    if (this.cursor === null || snapshot.time < this.time || maxId < this.cursor) { this.rebase(snapshot); return null; }
    const fresh = snapshot.events.filter(e => e.id > this.cursor);
    this.cursor = maxId; this.time = snapshot.time;
    if (silent) return null;
    const choices = fresh.map(event => ({ event, kind: eventSound(event) })).filter(x => x.kind)
      .sort((a, b) => ALERT_SOUNDS[b.kind].priority - ALERT_SOUNDS[a.kind].priority || b.event.id - a.event.id);
    for (const { event, kind } of choices) {
      const priority = ALERT_SOUNDS[kind].priority, key = event.deviceId || 'global', previous = this.recent.get(key);
      const upgraded = previous && priority > previous.priority;
      // Extra real-time limiting protects ears at 4x simulation speed, without delaying escalation.
      if (!upgraded && previous && now - previous.at < (kind === 'warning' ? 1.5 : 1)) continue;
      if (now < this.until && priority <= this.priority) continue;
      this.recent.set(key, { at: now, priority });
      const notes = ALERT_SOUNDS[kind].notes, last = notes.at(-1);
      this.until = now + last[0] + last[2] + 0.2; this.priority = priority;
      return kind;
    }
    return null;
  }
}

export class AlertSoundPlayer {
  constructor(context) { this.context = context; this.voices = new Set(); }
  stop() {
    const time = this.context.currentTime;
    for (const voice of this.voices) {
      voice.gain.gain.cancelScheduledValues(time);
      voice.gain.gain.setTargetAtTime(0, time, 0.005);
      try { voice.osc.stop(time + 0.025); } catch { /* Already ended. */ }
    }
    this.voices.clear();
  }
  play(kind) {
    if (this.context.state !== 'running' || !ALERT_SOUNDS[kind]) return false;
    this.stop();
    const spec = ALERT_SOUNDS[kind], start = this.context.currentTime + 0.03;
    for (const [offset, frequency, duration] of spec.notes) {
      const osc = this.context.createOscillator(), gain = this.context.createGain();
      const voice = { osc, gain }, at = start + offset;
      osc.type = spec.wave; osc.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(spec.volume, at + 0.012);
      gain.gain.setValueAtTime(spec.volume, at + duration - 0.03); gain.gain.linearRampToValueAtTime(0, at + duration);
      osc.connect(gain); gain.connect(this.context.destination); this.voices.add(voice);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); this.voices.delete(voice); };
      osc.start(at); osc.stop(at + duration + 0.01);
    }
    return true;
  }
}
