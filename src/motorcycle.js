import * as THREE from 'three';

// A compact road motorcycle, facing +Z. Dimensions fit the shared 2.15 × 0.88m footprint.
const colors = new Map();
function material(color, metalness = 0) {
  const key = `${color}/${metalness}`;
  if (!colors.has(key)) colors.set(key, new THREE.MeshStandardMaterial({ color, metalness, roughness: metalness ? 0.34 : 0.7 }));
  return colors.get(key);
}
function part(parent, geometry, color, position, scale = [1, 1, 1], metalness = 0) {
  const mesh = new THREE.Mesh(geometry, typeof color === 'string' ? material(color, metalness) : color);
  mesh.position.set(...position); mesh.scale.set(...scale); mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function block(parent, size, position, color, metalness = 0) {
  return part(parent, new THREE.BoxGeometry(...size), color, position, [1, 1, 1], metalness);
}
function oval(parent, size, position, color, metalness = 0) {
  return part(parent, new THREE.SphereGeometry(1, 16, 12), color, position, size, metalness);
}
function rod(parent, a, b, radius, color, metalness = 0) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), vector = end.clone().sub(start);
  const mesh = part(parent, new THREE.CylinderGeometry(radius, radius, vector.length(), 8), color, start.clone().add(end).multiplyScalar(0.5).toArray(), [1, 1, 1], metalness);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vector.normalize()); return mesh;
}
function wheel(parent, z, wheels) {
  const g = new THREE.Group(); g.position.set(0, 0.33, z); parent.add(g);
  const tyre = part(g, new THREE.CylinderGeometry(0.32, 0.32, 0.17, 20), '#22292e', [0, 0, 0]); tyre.rotation.z = Math.PI / 2;
  for (const side of [-1, 1]) {
    const rim = part(g, new THREE.TorusGeometry(0.235, 0.023, 6, 20), '#bac5c9', [side * 0.089, 0, 0], [1, 1, 1], 0.8); rim.rotation.y = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      rod(g, [side * 0.091, 0, 0], [side * 0.091, Math.sin(a) * 0.225, Math.cos(a) * 0.225], 0.012, '#98a7ad', 0.7);
    }
  }
  const hub = part(g, new THREE.CylinderGeometry(0.105, 0.105, 0.19, 12), '#657680', [0, 0, 0], [1, 1, 1], 0.75); hub.rotation.z = Math.PI / 2;
  wheels.push({ mesh: g, axis: 'x', radius: 0.32 });
}

export function motorcycleModel() {
  const g = new THREE.Group(), wheels = [];
  g.name = 'road-motorcycle';
  wheel(g, -0.73, wheels);
  const front = new THREE.Group(); g.add(front); wheel(front, 0.73, wheels);
  // Open frame, swing arm, engine fins and exhaust keep the silhouette distinct from a bicycle.
  for (const side of [-1, 1]) {
    const x = side * 0.15;
    rod(g, [x, 0.34, -0.73], [x, 0.54, 0], 0.045, '#64747c', 0.65);
    rod(g, [x, 0.41, -0.68], [x, 0.87, -0.36], 0.035, '#c7cfd0', 0.8);
    rod(g, [x, 0.87, -0.5], [x, 0.48, -0.08], 0.036, '#26363d');
    rod(g, [x, 0.48, -0.08], [x, 0.98, 0.38], 0.036, '#26363d');
    rod(g, [x, 0.87, -0.5], [x, 0.98, 0.38], 0.036, '#26363d');
    rod(front, [x, 0.33, 0.73], [x, 1.01, 0.47], 0.034, '#d0d6d5', 0.85);
    rod(g, [side * 0.2, 0.56, -0.05], [side * 0.34, 0.54, -0.05], 0.035, '#343f45');
  }
  oval(g, [0.23, 0.23, 0.26], [0, 0.55, -0.06], '#65737b', 0.65);
  for (let y = 0.54; y <= 0.75; y += 0.045) block(g, [0.43, 0.022, 0.28], [0, y, 0.08], '#a8b0b1', 0.7);
  rod(g, [0.2, 0.55, 0.14], [0.3, 0.32, -0.18], 0.045, '#acb7bc', 0.8);
  rod(g, [0.3, 0.32, -0.18], [0.3, 0.39, -0.86], 0.075, '#b7c1c5', 0.8);
  oval(g, [0.255, 0.19, 0.37], [0, 0.93, 0.12], '#b94436', 0.25); // fuel tank
  block(g, [0.035, 0.024, 0.45], [0, 1.108, 0.12], '#ead9b0');
  oval(g, [0.225, 0.07, 0.34], [0, 0.94, -0.42], '#252e34'); // saddle
  oval(g, [0.22, 0.1, 0.29], [0, 0.82, -0.67], '#b94436', 0.25);
  oval(front, [0.125, 0.055, 0.32], [0, 0.665, 0.73], '#b94436', 0.25); // front mudguard
  rod(front, [-0.38, 1.055, 0.46], [0.38, 1.055, 0.46], 0.024, '#b6c1c6', 0.8);
  for (const side of [-1, 1]) {
    rod(front, [side * 0.28, 1.06, 0.46], [side * 0.39, 1.06, 0.46], 0.038, '#273238');
    rod(front, [side * 0.29, 1.06, 0.46], [side * 0.37, 1.3, 0.49], 0.014, '#71838c', 0.8);
    oval(front, [0.065, 0.045, 0.03], [side * 0.37, 1.3, 0.49], '#b4cfdb', 0.7);
    oval(front, [0.047, 0.038, 0.03], [side * 0.2, 0.86, 0.69], '#efb54c');
  }
  const lamp = part(front, new THREE.CylinderGeometry(0.125, 0.125, 0.12, 16), '#f9e8b5', [0, 0.9, 0.68]); lamp.rotation.x = Math.PI / 2;
  const brakeMat = new THREE.MeshStandardMaterial({ color: '#a13f3b', emissive: '#f53223', emissiveIntensity: 0.1 });
  block(g, [0.25, 0.07, 0.05], [0, 0.83, -0.94], brakeMat);
  block(g, [0.19, 0.12, 0.025], [0, 0.68, -0.96], '#e7ebdf');
  // Seated rider: bent knees, boots on pegs, hands actually meet the handlebar.
  const jacket = '#24495c', trousers = '#303a48', skin = '#d9b093';
  const torso = block(g, [0.42, 0.44, 0.24], [0, 1.21, -0.25], jacket); torso.rotation.x = 0.3;
  for (const side of [-1, 1]) {
    rod(g, [side * 0.14, 0.98, -0.43], [side * 0.27, 0.77, 0.07], 0.085, trousers);
    rod(g, [side * 0.27, 0.77, 0.07], [side * 0.27, 0.54, -0.1], 0.068, trousers);
    block(g, [0.14, 0.11, 0.26], [side * 0.27, 0.53, -0.02], '#222c33');
    rod(g, [side * 0.22, 1.38, -0.18], [side * 0.29, 1.17, 0.11], 0.07, jacket);
    rod(g, [side * 0.29, 1.17, 0.11], [side * 0.33, 1.065, 0.46], 0.05, jacket);
    oval(g, [0.055, 0.05, 0.06], [side * 0.33, 1.065, 0.46], skin);
  }
  rod(g, [0, 1.4, -0.15], [0, 1.51, -0.11], 0.06, skin);
  oval(g, [0.19, 0.215, 0.21], [0, 1.64, -0.09], '#e9bd4d');
  oval(g, [0.167, 0.095, 0.075], [0, 1.65, 0.082], '#243e4b', 0.45); // dark helmet visor
  block(g, [0.29, 0.07, 0.1], [0, 1.51, 0.07], '#e9bd4d');
  g.userData = { wheels, brakeMat, front, kind: 'motorcycle' };
  return g;
}
