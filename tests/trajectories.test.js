import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { CampusScene } from '../src/scene.js';

function harness() {
  const scene = Object.create(CampusScene.prototype);
  scene.trails = new Map(); scene.scene = new Scene(); scene.host = { clientWidth: 1000, clientHeight: 700 };
  return scene;
}
const state = cars => ({ cars, people: [], devices: [], config: { trajectories: true } });

test('turning trail keeps sufficient GPU buffer capacity as it grows and survives paused snapshots', () => {
  const scene = harness();
  const car = { id: 'turn', kind: 'car', scenario: 'sharpTurn', x: 12, z: 2.1 };
  for (const [x, z] of [[12, 2.1], [14, 2.1], [20, 2.1], [23, 2.5], [24.5, 5]]) {
    Object.assign(car, { x, z }); scene.updateTrails(state([car]));
    const trail = scene.trails.get(car.id);
    if (trail.points.length > 1) {
      assert.equal(trail.line.geometry.attributes.instanceStart.count, 99, 'capacity must be fixed before the first draw');
      assert.equal(trail.line.geometry.instanceCount, trail.points.length - 1);
    }
  }
  for (let i = 0; i < 150; i++) scene.updateTrails(state([car]));
  const trail = scene.trails.get(car.id);
  assert.equal(trail.points.length, 5, 'paused frames must not replace the actual route with repeated points');
  assert.deepEqual(trail.points[0].toArray(), [12, 0.24, 2.1]);
  assert.deepEqual(trail.points.at(-1).toArray(), [24.5, 0.24, 5]);
});

test('special pedestrian retains its trail even beyond the normal crowd display limit', () => {
  const scene = harness(), people = Array.from({ length: 48 }, (_, i) => ({ id: `P${i}`, x: i, z: -7 }));
  people.push({ id: 'ghost', x: 8, z: -1.8, scenario: 'ghostProbe' });
  scene.updateTrails({ ...state([]), people });
  people.at(-1).x = 10;
  scene.updateTrails({ ...state([]), people });
  assert.equal(scene.trails.get('ghost').points.length, 2);
  assert.equal(scene.trails.get('ghost').line.visible, true);
});
