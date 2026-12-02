// Metres and radians; shared by the simulation and the scene annotations.
export const SHARP_TURN = { startX: 12, startZ: 2.1, cornerX: 22.1, radius: 2.4, exitZ: 29 };
export function sharpTurnPose(distance) {
  const { startX, startZ, cornerX, radius } = SHARP_TURN;
  const approach = cornerX - startX, arc = radius * Math.PI / 2;
  if (distance < approach) return { x: startX + distance, z: startZ, angle: Math.PI / 2, phase: 'approach' };
  if (distance < approach + arc) {
    const t = (distance - approach) / radius;
    return { x: cornerX + radius * Math.sin(t), z: startZ + radius * (1 - Math.cos(t)), angle: Math.PI / 2 - t, phase: 'turning' };
  }
  return { x: cornerX + radius, z: startZ + radius + distance - approach - arc, angle: 0, phase: 'leaving' };
}

// Both variants begin heading east along a sidewalk, then abruptly enter the road.
export function ghostTurnPlan(direction = 'right') {
  const left = direction === 'left', z = left ? 10.4 : -1.8;
  return {
    direction, route: [[8, z], [14, z], [14, left ? -5 : 14]],
    car: { x: left ? 33 : -3, z: left ? 6.4 : 2.1, axis: 'x', direction: left ? -1 : 1,
      angle: left ? -Math.PI / 2 : Math.PI / 2, speed: left ? 3.8 : 3.4 },
  };
}
