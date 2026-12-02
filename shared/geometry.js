// Metres. Used by both the motion constraints and the rendered vehicle bodies.
export const VEHICLE_SIZE = {
  car: { length: 4.2, width: 1.85 },
  bus: { length: 7.2, width: 2.25 },
  bike: { length: 1.95, width: 0.72 },
  motorcycle: { length: 2.15, width: 0.88 },
};
export const personRadius = p => 0.4 * (p.height || 1);
export function vehicleBounds(c) {
  const { length, width } = VEHICLE_SIZE[c.kind] || VEHICLE_SIZE.car;
  if (c.turnPath) {
    const sin = Math.abs(Math.sin(c.angle)), cos = Math.abs(Math.cos(c.angle));
    return { x: c.x, z: c.z, hx: (length * sin + width * cos) / 2, hz: (length * cos + width * sin) / 2 };
  }
  const horizontal = c.axis ? c.axis === 'x' : Math.abs(Math.sin(c.angle || 0)) > 0.5;
  return { x: c.x, z: c.z, hx: (horizontal ? length : width) / 2, hz: (horizontal ? width : length) / 2 };
}
export function boxesOverlap(a, b, margin = 0) {
  return Math.abs(a.x - b.x) < a.hx + b.hx + margin && Math.abs(a.z - b.z) < a.hz + b.hz + margin;
}
export function circleBoxOverlap(p, radius, box, margin = 0) {
  return Math.hypot(Math.max(0, Math.abs(p.x - box.x) - box.hx), Math.max(0, Math.abs(p.z - box.z) - box.hz)) < radius + margin;
}
// Swept motion: stop before the first intersection, including at high time scales.
export function sweepBox(p, dx, dz, box) {
  let enter = -Infinity, leave = Infinity;
  for (const [key, delta, half] of [['x', dx, box.hx], ['z', dz, box.hz]]) {
    const offset = p[key] - box[key];
    if (Math.abs(delta) < 1e-12) {
      if (Math.abs(offset) >= half - 1e-10) return 1;
    } else {
      const a = (-half - offset) / delta, b = (half - offset) / delta;
      enter = Math.max(enter, Math.min(a, b)); leave = Math.min(leave, Math.max(a, b));
    }
  }
  if (leave <= 0 || enter > leave || enter >= 1) return 1;
  return Math.max(0, enter - 1e-5);
}
export function sweepCircle(p, dx, dz, other, radius) {
  const x = p.x - other.x, z = p.z - other.z;
  const a = dx * dx + dz * dz, b = x * dx + z * dz, c = x * x + z * z - radius * radius;
  if (a < 1e-16 || b >= 0) return 1;
  const d = b * b - a * c;
  if (d <= 0) return 1;
  const enter = (-b - Math.sqrt(d)) / a;
  return enter >= 1 ? 1 : Math.max(0, enter - 1e-5);
}
