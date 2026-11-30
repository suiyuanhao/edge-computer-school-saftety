import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VEHICLE_SIZE } from '../shared/geometry.js';

const palette = ['#245b75', '#e6b34d', '#da746c', '#4b8b79', '#c6cbd1', '#785e86', '#31434a', '#e4e9e1'];
const paint = ['#edece6', '#4e739a', '#a8b8b2', '#d0b877', '#a95f59', '#57666d', '#f2f3f2'];
const materials = new Map();
function mat(color, extra = {}) {
  const key = color + JSON.stringify(extra);
  if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.76, ...extra }));
  return materials.get(key);
}
const geo = { box: new THREE.BoxGeometry(1, 1, 1), sphere: new THREE.SphereGeometry(1, 10, 8), cylinder: new THREE.CylinderGeometry(1, 1, 1, 12) };
function box(parent, w, h, d, x, y, z, color, extra = {}) {
  const mesh = new THREE.Mesh(geo.box, typeof color === 'object' ? color : mat(color, extra));
  mesh.scale.set(w, h, d); mesh.position.set(x, y, z); mesh.castShadow = h > 0.2; mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
function sphere(parent, r, x, y, z, color, scale = [1, 1, 1]) {
  const mesh = new THREE.Mesh(geo.sphere, mat(color)); mesh.scale.set(r * scale[0], r * scale[1], r * scale[2]); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh;
}
function cylinder(parent, radius, height, x, y, z, color) {
  const mesh = new THREE.Mesh(geo.cylinder, mat(color)); mesh.scale.set(radius, height, radius); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh;
}
function textTexture(text, fg = '#264248', bg = null, size = 72, height = 256) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = height;
  const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, 1024, height);
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, height); }
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 ${size}px "Microsoft YaHei", sans-serif`; ctx.fillText(text, 512, height / 2);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}
function sign(parent, text, w, h, x, y, z, fg = '#264248', bg = null, size = 72) {
  const tex = textTexture(text, fg, bg, size); const m = new THREE.MeshBasicMaterial({ map: tex, transparent: !bg, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z); parent.add(mesh); return mesh;
}
function sprite(text, color = '#147b6c') {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(text, '#ffffff', color, 72), depthTest: false, transparent: true }));
  s.scale.set(5, 1.25, 1); return s;
}
function roadTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#657075'; x.fillRect(0, 0, 256, 256);
  let seed = 2026;
  for (let i = 0; i < 14000; i++) { seed = (seed * 16807) % 2147483647; const a = seed / 2147483647; seed = (seed * 16807) % 2147483647; x.fillStyle = i % 2 ? '#747d81' : '#5c666c'; x.globalAlpha = 0.35; x.fillRect(a * 256, seed / 2147483647 * 256, 1, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(12, 3); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function personModel(data) {
  const group = new THREE.Group(); const shirt = palette[data.color % palette.length];
  const pants = data.color % 3 === 0 ? '#34424e' : '#5c686c';
  box(group, 0.43, 0.58, 0.26, 0, 1.08, 0, shirt);
  sphere(group, 0.14, -0.2, 1.27, 0, shirt, [0.8, 1, 0.9]);
  sphere(group, 0.14, 0.2, 1.27, 0, shirt, [0.8, 1, 0.9]);
  cylinder(group, 0.065, 0.16, 0, 1.4, 0, '#d9b093');
  sphere(group, 0.16, 0, 1.54, 0, '#d9b093', [0.92, 1.08, 0.9]);
  sphere(group, 0.163, 0, 1.63, -0.02, '#2d3030', [1, 0.65, 1]);
  const leftLeg = new THREE.Group(), rightLeg = new THREE.Group(), leftArm = new THREE.Group(), rightArm = new THREE.Group();
  leftLeg.position.set(-0.12, 0.8, 0); rightLeg.position.set(0.12, 0.8, 0);
  box(leftLeg, 0.15, 0.65, 0.17, 0, -0.32, 0, pants); box(rightLeg, 0.15, 0.65, 0.17, 0, -0.32, 0, pants);
  box(leftLeg, 0.17, 0.1, 0.28, 0, -0.66, 0.05, '#f0efeb'); box(rightLeg, 0.17, 0.1, 0.28, 0, -0.66, 0.05, '#f0efeb');
  leftArm.position.set(-0.29, 1.31, 0); rightArm.position.set(0.29, 1.31, 0);
  box(leftArm, 0.13, 0.4, 0.16, 0, -0.16, 0, shirt); box(rightArm, 0.13, 0.4, 0.16, 0, -0.16, 0, shirt);
  box(leftArm, 0.11, 0.2, 0.12, 0, -0.43, 0, '#d9b093'); box(rightArm, 0.11, 0.2, 0.12, 0, -0.43, 0, '#d9b093');
  sphere(leftArm, 0.065, 0, -0.56, 0, '#d9b093'); sphere(rightArm, 0.065, 0, -0.56, 0, '#d9b093');
  group.add(leftLeg, rightLeg, leftArm, rightArm);
  if (data.backpack) box(group, 0.34, 0.43, 0.16, 0, 1.13, -0.2, data.color % 2 ? '#b6936a' : '#334e58');
  const umbrella = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.69, 0.23, 12), mat(shirt)); canopy.position.y = 2.12; umbrella.add(canopy);
  cylinder(umbrella, 0.017, 0.8, 0.16, 1.74, 0, '#cbd5d8'); group.add(umbrella); umbrella.visible = data.umbrella;
  group.scale.setScalar(data.height || 1);
  const halo = groundHalo(0.65, 0.65); group.add(halo);
  group.userData = { leftLeg, rightLeg, leftArm, rightArm, umbrella, halo };
  return group;
}
function carModel(data) {
  const g = new THREE.Group();
  g.userData.wheels = [];
  if (data.kind === 'bike') {
    const rubber = mat('#2b3334'); const rims = new THREE.TorusGeometry(0.3, 0.045, 5, 16);
    for (const z of [-0.62, 0.62]) { const wheel = new THREE.Mesh(rims, rubber); wheel.rotation.y = Math.PI / 2; wheel.position.set(0, 0.35, z); g.add(wheel); g.userData.wheels.push({ mesh: wheel, axis: 'z', radius: 0.3 }); }
    box(g, 0.14, 0.2, 1.03, 0, 0.61, 0, '#3e827a'); box(g, 0.48, 0.07, 0.12, 0, 1.05, 0.55, '#3d4546');
    box(g, 0.11, 0.55, 0.12, 0, 0.8, 0.54, '#3b4244'); box(g, 0.3, 0.12, 0.3, 0, 0.84, -0.18, '#2c3438');
    const rider = personModel({ color: data.color, height: 0.9, backpack: false, umbrella: false }); rider.position.y = 0.25;
    rider.userData.leftLeg.rotation.x = -0.65; rider.userData.rightLeg.rotation.x = -0.65; g.add(rider);
    box(g, 0.48, 0.4, 0.45, 0, 1.06, -0.7, '#e4b73c');
  } else {
    const bus = data.kind === 'bus'; const { length, width } = VEHICLE_SIZE[data.kind] || VEHICLE_SIZE.car;
    const color = bus ? '#71a99b' : paint[data.color % paint.length];
    box(g, width, bus ? 1.7 : 0.58, length, 0, bus ? 1.42 : 0.72, 0, color, { metalness: 0.2, roughness: 0.4 });
    box(g, width - 0.14, bus ? 0.7 : 0.62, bus ? length - 0.5 : 2.24, 0, bus ? 1.83 : 1.25, -0.2, '#395765', { metalness: 0.3, roughness: 0.18 });
    box(g, width - 0.1, 0.1, bus ? length - 0.25 : 2.55, 0, bus ? 2.25 : 1.6, -0.2, color);
    if (bus) for (let z = -2.6; z <= 2.6; z += 1.05) box(g, width, 0.74, 0.045, 0, 1.8, z, color);
    const wheelGeo = new THREE.CylinderGeometry(bus ? 0.43 : 0.34, bus ? 0.43 : 0.34, 0.19, 12);
    for (const x of [-width / 2, width / 2]) for (const z of [-length * 0.32, length * 0.32]) {
      const wheel = new THREE.Mesh(wheelGeo, mat('#283034')); wheel.rotation.z = Math.PI / 2; wheel.position.set(x, 0.39, z); g.add(wheel);
      g.userData.wheels.push({ mesh: wheel, axis: 'y', radius: bus ? 0.43 : 0.34 });
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.205, 12), mat('#aab4b6', { metalness: 0.7 })); rim.rotation.z = Math.PI / 2; rim.position.copy(wheel.position); g.add(rim);
    }
    for (const x of [-width * 0.33, width * 0.33]) {
      box(g, 0.36, 0.14, 0.05, x, 0.76, length / 2 + 0.02, '#fff0bd', { emissive: '#fbe5aa', emissiveIntensity: 0.3 });
    }
    const brakeMat = new THREE.MeshStandardMaterial({ color: '#a13f3b', emissive: '#f53223', emissiveIntensity: 0 });
    for (const x of [-width * 0.34, width * 0.34]) box(g, 0.34, 0.15, 0.05, x, 0.76, -length / 2 - 0.02, brakeMat);
    g.userData.brakeMat = brakeMat;
    box(g, width * 0.55, 0.07, 0.05, 0, bus ? 2.14 : 1.49, bus ? -length / 2 - 0.03 : -1.34, brakeMat);
    for (const x of [-width / 2 - 0.06, width / 2 + 0.06]) box(g, 0.12, 0.16, 0.25, x, bus ? 1.6 : 1.17, length * 0.18, color);
    for (const x of [-width / 2 - 0.005, width / 2 + 0.005]) for (const z of [-0.6, 0.5]) box(g, 0.025, 0.04, 0.2, x, bus ? 1.2 : 0.96, z, '#b8c7c8');
    box(g, 0.55, 0.16, 0.04, 0, 0.59, length / 2 + 0.035, '#6c858f');
  }
  const size = VEHICLE_SIZE[data.kind] || VEHICLE_SIZE.car;
  const halo = groundHalo(size.width / 2 + 0.45, size.length / 2 + 0.45); g.add(halo);
  const statusLabel = sprite('礼让行人', '#156753'); statusLabel.position.set(0, data.kind === 'bus' ? 3.25 : 2.55, 0); statusLabel.scale.set(5.8, 0.9, 1); statusLabel.visible = false; g.add(statusLabel);
  g.userData.halo = halo; g.userData.statusLabel = statusLabel;
  g.userData.kind = data.kind;
  return g;
}

function groundHalo(x, z) {
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.87, 1, 40), new THREE.MeshBasicMaterial({ color: '#ef493b', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
  halo.rotation.x = -Math.PI / 2; halo.position.y = 0.07; halo.scale.set(x, z, 1); halo.visible = false;
  return halo;
}

function releaseEntity(group) {
  const shared = new Set(Object.values(geo));
  const released = new Set();
  group.traverse(object => {
    if (object.geometry && !shared.has(object.geometry) && !released.has(object.geometry)) {
      released.add(object.geometry); object.geometry.dispose();
    }
  });
  group.userData.brakeMat?.dispose();
  group.traverse(object => {
    if (object.isSprite) { object.material.map?.dispose(); object.material.dispose(); }
    object.userData.halo?.material.dispose();
  });
}

export class CampusScene {
  constructor(host, onSelect) {
    this.host = host; this.onSelect = onSelect; this.personMeshes = new Map(); this.carMeshes = new Map(); this.devices = new Map(); this.trails = new Map();
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#cbdce3');
    this.scene.fog = new THREE.Fog('#cbdce3', 100, 240);
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.1, 350); this.camera.position.set(55, 51, 70);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6)); this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.22;
    host.appendChild(this.renderer.domElement); this.renderer.domElement.setAttribute('aria-label', '校园教学楼路口三维仿真');
    this.renderer.domElement.dataset.testid = 'campus-canvas';
    this.controls = new OrbitControls(this.camera, this.renderer.domElement); this.controls.target.set(0, 0, 0); this.controls.enableDamping = true;
    this.controls.minDistance = 16; this.controls.maxDistance = 150; this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.addEventListener('start', () => { this.targetPosition = null; });
    this.ambient = new THREE.HemisphereLight('#e2f0ff', '#7c8d67', 2.6); this.scene.add(this.ambient);
    this.sun = new THREE.DirectionalLight('#fff1d6', 3.3); this.sun.position.set(-25, 65, 35); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); Object.assign(this.sun.shadow.camera, { left: -68, right: 68, top: 60, bottom: -60, near: 1, far: 160 });
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.03; this.scene.add(this.sun);
    this.world = new THREE.Group(); this.scene.add(this.world); this.createCampus();
    this.rainGeo = new THREE.BufferGeometry(); const rain = new Float32Array(900 * 6);
    for (let i = 0; i < 900; i++) { const x = (Math.random() - 0.5) * 100, z = (Math.random() - 0.5) * 80, y = Math.random() * 32; rain.set([x, y, z, x - 0.2, y - 0.7, z], i * 6); }
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(rain, 3)); this.rainMesh = new THREE.LineSegments(this.rainGeo, new THREE.LineBasicMaterial({ color: '#c9dbe5', transparent: true, opacity: 0.4 })); this.scene.add(this.rainMesh); this.rainMesh.visible = false;
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(host); this.resize();
    this.pointerDown = null; this.handleDown = e => { this.pointerDown = [e.clientX, e.clientY]; };
    this.handleUp = e => {
      if (!this.pointerDown || Math.hypot(e.clientX - this.pointerDown[0], e.clientY - this.pointerDown[1]) > 5) return;
      const rect = this.renderer.domElement.getBoundingClientRect(); const mouse = new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(mouse, this.camera);
      const hits = ray.intersectObjects([...this.devices.values()].map(d => d.group), true);
      if (hits.length) { let obj = hits[0].object; while (obj && !obj.userData.deviceId) obj = obj.parent; if (obj) this.onSelect(obj.userData.deviceId); }
    };
    this.renderer.domElement.addEventListener('pointerdown', this.handleDown); this.renderer.domElement.addEventListener('pointerup', this.handleUp);
    this.last = performance.now(); this.frame = 0; this.render();
  }
  createCampus() {
    const w = this.world;
    box(w, 150, 0.3, 120, 0, -0.25, 0, '#91a687');
    box(w, 98, 0.08, 30, -8, -0.03, -10, '#c8cebf');
    const roadMat = new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.92 }); this.roadMat = roadMat;
    box(w, 106, 0.07, 10.5, 0, 0.01, 4.2, roadMat);
    box(w, 9, 0.08, 83, 22.5, 0.02, 0, roadMat);
    for (const z of [-2.1, 10.5]) {
      box(w, 106, 0.22, 1.7, 0, 0.08, z, '#d6d7cd');
      box(w, 106, 0.12, 0.16, 0, 0.08, z + (z > 0 ? -0.85 : 0.85), '#edefe3');
    }
    for (const x of [16.8, 28.1]) box(w, 1.6, 0.2, 79, x, 0.07, 0, '#d4d7ce');
    for (let x = -49; x < 50; x += 5) if (x < 14 || x > 30) box(w, 2.7, 0.014, 0.1, x, 0.065, 4.2, '#eadb92');
    for (let z = -37; z < 40; z += 5) if (z < -2 || z > 11) box(w, 0.1, 0.014, 2.7, 22.5, 0.07, z, '#eadb92');
    for (const x of [-10, 31]) for (let z = 0; z < 10; z += 1.3) box(w, 4.8, 0.018, 0.7, x, 0.07, z, '#eeeee4');
    for (let x = 18.7; x < 27; x += 1.2) box(w, 0.65, 0.018, 3.5, x, 0.08, 19, '#eeeee4');
    box(w, 5, 0.02, 0.22, -14.1, 0.075, 0.1, '#f2f2e8').rotation.y = Math.PI / 2;
    this.createBuilding(-13, -23, 43, 15, 13.8);
    this.createBuilding(49, -25, 23, 18, 11.8, true);
    const plaza = box(w, 27, 0.16, 9, -11, 0.04, -7, '#ddded2');
    for (let i = 0; i < 3; i++) box(w, 12 + i * 0.8, 0.2 + (2 - i) * 0.13, 0.9, -11, 0.1 + (2 - i) * 0.065, -10.7 + i * 0.8, '#c8cabe');
    for (let x = -34; x <= 11; x += 7) if (Math.abs(x + 10) > 4) {
      this.tree(x, -4.2, 1.1); this.tree(x, 16.4, 1.15);
      box(w, 2.8, 0.3, 2.8, x, 0.05, -4.2, '#9aab87');
    }
    for (const [x, z] of [[33, -13], [35, 13], [14, 26], [31, 29], [-34, -31], [-41, 22], [42, 25], [-27, 24], [4, 25]]) this.tree(x, z, 1.15);
    for (const x of [-30, 5]) { this.bench(x, -6); this.bench(x, 15); }
    for (let i = 0; i < 7; i++) {
      const bike = carModel({ kind: 'bike', color: i % 7 }); bike.scale.setScalar(0.85); bike.position.set(-28 + i * 1.15, 0.1, -9.5); bike.rotation.y = Math.PI / 3; w.add(bike);
    }
    this.blocker = new THREE.Group(); box(this.blocker, 2, 2.5, 9, 31, 1.2, 24, '#829a6e');
    for (let i = 0; i < 5; i++) sphere(this.blocker, 1.2, 31, 2.2, 20 + i * 1.6, '#789463'); w.add(this.blocker);
    this.streetLamp(-30, -2); this.streetLamp(3, -2); this.streetLamp(34, 11); this.streetLamp(29, -13);
    for (const d of [ { id: 'E01', x: -10, z: 1, poleX: -17, poleZ: -2, radius: 10, color: '#1a9d89' }, { id: 'E02', x: 21, z: 4, poleX: 15, poleZ: -2, radius: 10, color: '#4586d4' }, { id: 'E03', x: 23, z: 19, poleX: 17, poleZ: 17, radius: 8, color: '#c18a32' } ]) this.createDevice(d);
    sign(w, 'CAMPUS  /  明理路', 10, 2.5, -32, 0.11, 4, '#f1f2e9').rotation.x = -Math.PI / 2;
  }
  createBuilding(x, z, width, depth, height, distant = false) {
    const g = new THREE.Group(); this.world.add(g); g.position.set(x, 0, z);
    box(g, width, height, depth, 0, height / 2, 0, '#e5e2d6');
    box(g, width + 0.5, 0.45, depth + 0.5, 0, height + 0.15, 0, '#c7cfc9');
    box(g, width, 0.6, depth + 0.3, 0, 0.4, 0, '#a8b1a7');
    const front = depth / 2 + 0.025;
    for (let y = 3.8; y < height - 1; y += 3) {
      box(g, width + 0.2, 0.15, 0.3, 0, y - 1.4, front, '#c2c9bd');
      for (let xx = -width / 2 + 2; xx < width / 2 - 1; xx += 3.4) {
        box(g, 2.15, 1.75, 0.13, xx, y, front, '#6892a0', { metalness: 0.3, roughness: 0.22 });
        box(g, 0.09, 1.8, 0.17, xx, y, front + 0.05, '#ced6cd');
      }
    }
    for (let xx = -width / 2 + 0.6; xx < width / 2; xx += 10.5) box(g, 0.55, height - 0.3, 0.5, xx, height / 2, front, '#d0d1c5');
    if (!distant) {
      box(g, 10.8, 3.2, 0.2, 2, 1.7, front + 0.1, '#416775', { metalness: 0.3, roughness: 0.3 });
      for (let i = -2; i <= 6; i += 2) box(g, 0.12, 3.3, 0.4, i, 1.6, front + 0.2, '#c7d1ca');
      box(g, 14.5, 0.34, 4, 2, 3.7, front + 1.1, '#c8d4c9');
      sign(g, '综 合 教 学 楼', 19, 3.6, 0, height - 1.3, front + 0.3, '#355a5d', null, 70);
      sign(g, 'TEACHING BUILDING  /  A', 10.4, 2.6, 2, 3.45, front + 3.14, '#3e625f', '#d4ded2', 46);
    }
  }
  tree(x, z, scale = 1) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(scale);
    cylinder(g, 0.2, 3.2, 0, 1.6, 0, '#8a8370');
    sphere(g, 1.7, 0, 4.2, 0, '#6d956d', [1.1, 1.3, 1]);
    sphere(g, 1.4, -0.9, 3.6, 0.3, '#7d9f72'); sphere(g, 1.35, 0.9, 3.7, 0, '#5c875f'); this.world.add(g);
  }
  bench(x, z) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    box(g, 2.5, 0.14, 0.65, 0, 0.65, 0, '#a58e70'); box(g, 2.5, 0.55, 0.13, 0, 1.02, -0.3, '#a58e70');
    for (const xx of [-0.85, 0.85]) box(g, 0.12, 0.6, 0.55, xx, 0.3, 0, '#526464'); this.world.add(g);
  }
  streetLamp(x, z) {
    cylinder(this.world, 0.1, 6.5, x, 3.25, z, '#657877');
    box(this.world, 1.6, 0.1, 0.15, x + 0.7, 6.4, z, '#657877'); box(this.world, 0.8, 0.12, 0.38, x + 1.2, 6.32, z, '#f0ead9');
  }
  createDevice(data) {
    const g = new THREE.Group(); g.position.set(data.poleX, 0, data.poleZ); g.userData.deviceId = data.id;
    cylinder(g, 0.14, 6.3, 0, 3.15, 0, '#607b7b');
    box(g, 0.65, 0.9, 0.44, 0, 2.9, 0.18, '#f1f1e8'); box(g, 0.4, 0.025, 0.03, 0, 3, 0.42, '#819796');
    box(g, 1.6, 0.13, 0.15, 0.6, 5.9, 0, '#778c88');
    const cam = new THREE.Group(); cam.position.set(1.15, 5.7, 0); cam.rotation.x = Math.PI / 8;
    box(cam, 0.45, 0.34, 0.8, 0, 0, 0, '#eeeae2'); box(cam, 0.33, 0.23, 0.04, 0, 0, 0.42, '#26444e'); g.add(cam);
    box(g, 3.1, 1.15, 0.2, 0, 4.45, 0.15, '#304247');
    const led = sign(g, '保持观察', 2.85, 0.92, 0, 4.45, 0.27, '#71e5ac', '#173e39', 90);
    const lampMat = new THREE.MeshStandardMaterial({ color: '#47c69b', emissive: '#47c69b', emissiveIntensity: 1.2 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 8), lampMat); lamp.position.set(0, 5.2, 0.1); g.add(lamp);
    const caption = sprite(data.id, data.color); caption.position.set(0, 7.3, 0); g.add(caption);
    const roiMat = new THREE.MeshBasicMaterial({ color: data.color, transparent: true, opacity: 0.055, depthWrite: false });
    const roi = new THREE.Mesh(new THREE.CircleGeometry(data.radius, 64), roiMat); roi.rotation.x = -Math.PI / 2; roi.position.set(data.x, 0.13, data.z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(data.radius - 0.18, data.radius, 64), new THREE.MeshBasicMaterial({ color: data.color, transparent: true, opacity: 0.65, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.copy(roi.position);
    const beacon = new THREE.PointLight('#42c997', 0, 10, 2); beacon.position.set(0, 5.3, 0); g.add(beacon);
    const conflictLine = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color: '#f04438', transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }));
    conflictLine.visible = false; conflictLine.frustumCulled = false;
    this.world.add(g, roi, ring, conflictLine); this.devices.set(data.id, { group: g, led, lampMat, roi, ring, beacon, conflictLine, lastLevel: null, lastOnline: null });
  }
  setView(view) {
    const views = { overview: [[55, 51, 70], [0, 0, -1]], street: [[-27, 8, 30], [-8, 2, -3]], top: [[0, 100, 0.2], [0, 0, 0]],
      E01: [[6, 20, 26], [-10, 0, 1]], E02: [[45, 24, 31], [21, 0, 4]], E03: [[42, 20, 38], [23, 0, 18]] };
    const entry = views[view] || views.overview;
    this.targetPosition = new THREE.Vector3(...entry[0]); this.targetLook = new THREE.Vector3(...entry[1]);
  }
  update(state) {
    this.state = state; const ids = new Set(state.people.map(p => p.id));
    const risk = new Map();
    for (const d of state.devices) if (d.level > 0 && d.riskPair) {
      for (const id of [d.riskPair.personId, d.riskPair.carId]) risk.set(id, Math.max(risk.get(id) || 0, d.level));
    }
    for (const [id, mesh] of this.personMeshes) if (!ids.has(id)) { this.scene.remove(mesh); releaseEntity(mesh); this.personMeshes.delete(id); }
    for (const p of state.people) {
      let mesh = this.personMeshes.get(p.id);
      if (!mesh) { mesh = personModel(p); mesh.position.set(p.x, 0.15, p.z); this.scene.add(mesh); this.personMeshes.set(p.id, mesh); }
      mesh.userData.target = p; mesh.userData.umbrella.visible = p.umbrella;
      mesh.userData.halo.visible = risk.has(p.id);
      mesh.userData.halo.material.color.set(risk.get(p.id) === 2 ? '#f04438' : '#f5ac21');
    }
    const cars = new Set(state.cars.map(c => c.id));
    for (const [id, mesh] of this.carMeshes) if (!cars.has(id)) { this.scene.remove(mesh); releaseEntity(mesh); this.carMeshes.delete(id); }
    for (const c of state.cars) {
      let mesh = this.carMeshes.get(c.id);
      if (!mesh) { mesh = carModel(c); mesh.position.set(c.x, 0.08, c.z); this.scene.add(mesh); this.carMeshes.set(c.id, mesh); }
      mesh.userData.target = c;
      if (mesh.userData.brakeMat) mesh.userData.brakeMat.emissiveIntensity = c.brake ? 5 : 0.1;
      mesh.userData.halo.visible = risk.has(c.id);
      mesh.userData.halo.material.color.set(risk.get(c.id) === 2 ? '#f04438' : '#f5ac21');
      const label = mesh.userData.statusLabel;
      const nearNode = state.devices.some(d => Math.hypot(c.x - d.x, c.z - d.z) < 13);
      label.visible = c.brake && !!c.stopReason && nearNode;
      const text = c.speed < 0.15 ? `${c.stopReason} · 已停稳` : c.stopReason === '礼让行人' ? '减速礼让' : c.stopReason;
      if (label.visible && mesh.userData.statusText !== text) {
        label.material.map.dispose(); label.material.map = textTexture(text, '#ffffff', c.safetyStop ? '#b52f27' : '#17664f', 86, 112); mesh.userData.statusText = text;
      }
    }
    for (const d of state.devices) {
      const m = this.devices.get(d.id); if (!m) continue;
      const color = d.level < 0 ? '#7b7f82' : d.level === 2 ? '#ee5c4a' : d.level === 1 ? '#f5b82f' : '#42c997';
      m.roi.visible = m.ring.visible = state.config.roi;
      m.roi.material.color.set(color); m.roi.material.opacity = d.level > 0 ? 0.18 : 0.035;
      m.ring.material.color.set(color); m.beacon.color.set(color);
      m.lampMat.color.set(color); m.lampMat.emissive.set(color);
      const person = state.people.find(p => p.id === d.riskPair?.personId), car = state.cars.find(c => c.id === d.riskPair?.carId);
      m.conflictLine.visible = d.level > 0 && !!person && !!car;
      if (m.conflictLine.visible) {
        m.conflictLine.geometry.attributes.position.array.set([person.x, 0.3, person.z, car.x, 0.3, car.z]);
        m.conflictLine.geometry.attributes.position.needsUpdate = true; m.conflictLine.material.color.set(color);
      }
      if (m.lastLevel !== d.level || m.lastOnline !== d.online) {
        m.led.material.map.dispose(); m.led.material.map = textTexture(d.level < 0 ? '感知故障' : d.level === 2 ? '危险 · 避让' : d.level === 1 ? '注意来车' : '保持观察', color, '#1b3439', 88);
        m.lastLevel = d.level; m.lastOnline = d.online;
      }
    }
    const rain = state.config.rain / 100; this.rainMesh.visible = rain > 0.1;
    const hour = state.config.hour;
    const daylight = Math.max(0.12, Math.sin(Math.max(0, Math.min(1, (hour - 6) / 13)) * Math.PI));
    this.sun.intensity = (0.6 + daylight * 2.7) * (1 - rain * 0.55);
    this.sun.position.set((hour - 12) * 7, 20 + daylight * 45, 30);
    this.sun.color.set(hour > 16 && hour < 20 ? '#ffdab2' : '#fff1d6');
    this.ambient.intensity = 1.1 + daylight * 1.5;
    const sky = new THREE.Color(hour >= 19 ? '#718591' : hour > 16 ? '#d8d5c7' : '#cbdce3'); sky.lerp(new THREE.Color('#a8bbc4'), rain * 0.65);
    this.scene.background.copy(sky); this.scene.fog.color.copy(sky); this.roadMat.roughness = 0.95 - rain * 0.65;
    this.blocker.scale.y = 0.3 + state.config.obstruction / 100;
    this.updateTrails(state);
  }
  updateTrails(state) {
    const active = new Set();
    for (const entity of [...state.people.slice(0, 55), ...state.cars]) {
      active.add(entity.id); let trail = this.trails.get(entity.id);
      if (!trail) { const geo = new THREE.BufferGeometry(); const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: entity.kind ? '#f5e2a4' : '#418b7f', transparent: true, opacity: 0.5, depthWrite: false })); this.scene.add(line); trail = { points: [], line }; this.trails.set(entity.id, trail); }
      if (trail.points.length && Math.hypot(entity.x - trail.points.at(-1).x, entity.z - trail.points.at(-1).z) > 15) trail.points = [];
      trail.points.push(new THREE.Vector3(entity.x, 0.14, entity.z)); trail.points = trail.points.slice(-20);
      trail.line.geometry.dispose(); trail.line.geometry = new THREE.BufferGeometry().setFromPoints(trail.points); trail.line.visible = state.config.trajectories;
    }
    for (const [id, t] of this.trails) if (!active.has(id)) { this.scene.remove(t.line); t.line.geometry.dispose(); t.line.material.dispose(); this.trails.delete(id); }
  }
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  render = () => {
    this.animation = requestAnimationFrame(this.render);
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.1); this.last = now; this.frame++;
    const blend = this.state?.config.paused ? 1 : 1 - Math.exp(-dt * 22);
    for (const mesh of this.personMeshes.values()) {
      const p = mesh.userData.target; if (!p) continue;
      mesh.position.x = THREE.MathUtils.lerp(mesh.position.x, p.x, blend); mesh.position.z = THREE.MathUtils.lerp(mesh.position.z, p.z, blend); mesh.rotation.y = p.angle;
      const swing = Math.sin(p.phase) * 0.47 * Math.min(1, Math.hypot(p.vx, p.vz) / 0.4);
      mesh.userData.leftLeg.rotation.x = swing; mesh.userData.rightLeg.rotation.x = -swing; mesh.userData.leftArm.rotation.x = -swing * 0.65; mesh.userData.rightArm.rotation.x = swing * 0.65;
    }
    for (const mesh of this.carMeshes.values()) {
      const p = mesh.userData.target; if (!p) continue;
      if (Math.hypot(mesh.position.x - p.x, mesh.position.z - p.z) > 20) mesh.position.set(p.x, 0.08, p.z);
      else { mesh.position.x = THREE.MathUtils.lerp(mesh.position.x, p.x, blend); mesh.position.z = THREE.MathUtils.lerp(mesh.position.z, p.z, blend); }
      mesh.rotation.y = p.angle;
      if (!this.state?.config.paused) for (const wheel of mesh.userData.wheels) {
        if (wheel.axis === 'y') wheel.mesh.rotateY(p.speed * dt / wheel.radius);
        else wheel.mesh.rotateZ(p.speed * dt / wheel.radius);
      }
    }
    const pulse = 0.65 + Math.sin((this.state?.time || 0) * 7) * 0.35;
    for (const m of this.devices.values()) {
      const level = m.lastLevel || 0;
      m.lampMat.emissiveIntensity = level > 0 ? 2 + pulse * 4 : 0.6;
      m.beacon.intensity = level > 0 ? 10 + pulse * 14 : 0;
      m.ring.material.opacity = level > 0 ? 0.6 + pulse * 0.4 : 0.4;
    }
    if (this.rainMesh.visible && !this.state?.config.paused) {
      const positions = this.rainGeo.attributes.position.array;
      for (let i = 0; i < positions.length; i += 6) { positions[i + 1] -= dt * 19; positions[i + 4] -= dt * 19; if (positions[i + 1] < 0) { positions[i + 1] += 32; positions[i + 4] += 32; } } this.rainGeo.attributes.position.needsUpdate = true;
    }
    if (this.targetPosition) { this.camera.position.lerp(this.targetPosition, 0.09); this.controls.target.lerp(this.targetLook, 0.09); if (this.camera.position.distanceTo(this.targetPosition) < 0.02) this.targetPosition = null; }
    this.controls.update(); this.renderer.render(this.scene, this.camera);
    if (this.frame % 60 === 0) window.__campusRender = { frame: this.frame, people: this.personMeshes.size, vehicles: this.carMeshes.size, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, canvasWidth: this.renderer.domElement.width, canvasHeight: this.renderer.domElement.height };
  };
  capture() { return this.renderer.domElement.toDataURL('image/png'); }
  dispose() {
    cancelAnimationFrame(this.animation); this.resizeObserver.disconnect(); this.controls.dispose();
    this.renderer.domElement.removeEventListener('pointerdown', this.handleDown); this.renderer.domElement.removeEventListener('pointerup', this.handleUp);
    this.scene.traverse(o => { if (o.geometry && !Object.values(geo).includes(o.geometry)) o.geometry.dispose(); });
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
