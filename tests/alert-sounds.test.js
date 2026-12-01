import test from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_SOUNDS, eventSound, AlertSoundRouter, AlertSoundPlayer } from '../src/alert-sounds.js';
const event = (id, type='warning', extra={}) => ({ id, type, deviceId:'E01', detail:'TTC 4s', ...extra });
const state = (time, events=[]) => ({time, events});
test('normal is silent; warning, emergency and protected stop have distinct sound patterns', () => {
  assert.equal(eventSound(event(1,'system')),null);
  assert.equal(eventSound(event(2)), 'warning');
  assert.equal(eventSound(event(3,'danger')), 'danger');
  assert.equal(eventSound(event(4,'danger',{detail:'已触发保护停车'})), 'stop');
  assert.equal(new Set(Object.values(ALERT_SOUNDS).map(s=>JSON.stringify(s.notes))).size,3);
});
test('cold start, mute, backend cooldown and repeated snapshots do not replay alarms', () => {
  const r = new AlertSoundRouter();
  assert.equal(r.next(state(1,[event(10)]),0),null);
  assert.equal(r.next(state(2,[event(11)]),1,true),null);
  assert.equal(r.next(state(2,[event(11)]),2),null);
  assert.equal(r.next(state(3,[event(12,'danger',{detail:'同级语音冷却'})]),3),null);
  assert.equal(r.next(state(4,[event(13,'danger',{audioAllowed:false})]),4),null);
  assert.equal(r.next(state(5,[event(14)]),5),'warning');
  assert.equal(r.next(state(5,[event(14)]),6),null);
});
test('emergency preempts a warning; lower priority and rapid duplicates never form a backlog', () => {
  const r = new AlertSoundRouter();r.rebase(state(0));
  assert.equal(r.next(state(1,[event(1)]),0),'warning');
  assert.equal(r.next(state(2,[event(2,'danger')]),0.1),'danger');
  assert.equal(r.next(state(3,[event(3,'danger')]),0.2),null);
  assert.equal(r.next(state(4,[event(4,'warning',{deviceId:'E02'})]),0.3),null);
  assert.equal(r.next(state(4,[event(4,'warning',{deviceId:'E02'})]),2),null);
  assert.equal(r.next(state(5,[event(5,'warning',{deviceId:'E02'})]),3),'warning');
});
test('a mixed batch picks emergency and consumes lower priority events', () => {
  const r=new AlertSoundRouter();r.rebase(state(0));
  assert.equal(r.next(state(1,[event(3),event(2,'danger'),event(1,'danger',{detail:'保护停车'})]),1),'danger');
  assert.equal(r.next(state(1,[event(3),event(2,'danger')]),5),null);
});
test('reset/restart rebases event ids so new alarms work without replaying old ones', () => {
  const r=new AlertSoundRouter();r.rebase(state(80,[event(100)]));
  assert.equal(r.next(state(0,[event(1,'system')]),1),null);
  assert.equal(r.next(state(1,[event(2,'danger')]),2),'danger');
  assert.equal(r.next(state(2,[event(1,'system')]),3),null);
  assert.equal(r.next(state(3,[event(2)]),4),'warning');
});
test('Web Audio schedules distinct notes, cancels prior playback and releases nodes', () => {
  const oscillators=[];
  const param=()=>({setValueAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){},setTargetAtTime(){}});
  const ctx={state:'running',currentTime:10,destination:{},createOscillator(){const o={frequency:{...param(),setValueAtTime(f){o.frequencyValue=f;}},connect(){},disconnect(){o.disconnected=true;},start(){},stop(){o.stopCount=(o.stopCount||0)+1;}};oscillators.push(o);return o;},createGain(){return {gain:param(),connect(){},disconnect(){}};}};
  const p=new AlertSoundPlayer(ctx);
  assert.equal(p.play('warning'),true);assert.equal(oscillators.length,2);
  p.play('danger');assert.equal(oscillators.length,6);assert.equal(oscillators[0].stopCount,2);
  assert.deepEqual(oscillators.slice(2).map(o=>o.frequencyValue),[1050,740,1050,740]);
  p.stop();for(const o of oscillators)o.onended();assert.equal(p.voices.size,0);
  assert.ok(oscillators.every(o=>o.disconnected));ctx.state='suspended';assert.equal(p.play('danger'),false);
});
