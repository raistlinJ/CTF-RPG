// Third-person distances are in tiles. User zoom and temporary clearance are
// independent so a row of obstacles never changes the player's chosen zoom.
const MIN_DISTANCE = 2.45;
const MAX_DISTANCE = 9.2;
const DEFAULT_DISTANCE = 4.4;
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
function smooth(min, max, x) {
  const t = clamp((x - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
}
function ease(value, target, rate, dt) {
  const next = target + (value - target) * Math.exp(-rate * dt);
  return Math.abs(target - next) < 0.001 ? target : next;
}

// Keep angles unwrapped so a drag across north always returns by the short arc.
// This exact quarter turn is also the one used by keyboard and touch movement.
const quarter = Math.PI / 2;
export const cameraTurn = (yaw) => Math.round(yaw / quarter) || 0;

export function startSnap(yaw, now) {
  const target = cameraTurn(yaw) * quarter;
  return target === yaw ? null : { from: yaw, target, start: now + 250 };
}

export function snapYaw(snap, now) {
  if (now <= snap.start) return snap.from;
  if (now >= snap.start + 500) return snap.target;
  return snap.from + (snap.target - snap.from) * smooth(0, 500, now - snap.start);
}

export function walkZoom(scale) {
  return clamp(scale, DEFAULT_DISTANCE / MAX_DISTANCE, DEFAULT_DISTANCE / MIN_DISTANCE);
}

// Project the bounds onto the camera's horizontal axes. Test a tapered corridor
// from the player's silhouette to the lens, including the ray to the feet.
// The soft margins start clearing nearby props before they cover the player.
function obstruction(box, player, sin, cos, reach, height) {
  const { min, max } = box;
  const dx = (min.x + max.x) * 0.5 - player.x;
  const dz = (min.z + max.z) * 0.5 - player.z;
  const rx = (max.x - min.x) * 0.5;
  const rz = (max.z - min.z) * 0.5;
  const depth = dx * sin + dz * cos;
  const radius = rx * Math.abs(sin) + rz * Math.abs(cos);
  const near = depth - radius;
  if (near > reach + 0.16 || depth + radius <= 0) return 0;
  const side = Math.abs(dx * cos - dz * sin) - rx * Math.abs(cos) - rz * Math.abs(sin);
  const fraction = clamp(near / reach, 0, 1);
  const width = 1 - smooth(0.36 - fraction * 0.26, 0.92 - fraction * 0.62, side);
  const lower = 0.19 + (height - 0.19) * fraction;
  const vertical = smooth(-0.12, 0.26, max.y - lower);
  // A marker or another player may share the avatar's tile. Keep objects
  // alongside the player visible unless they actually overlap.
  const overlap = 1 - smooth(0, 0.25, side);
  const between = smooth(0, 0.46, depth + radius * overlap);
  return width * vertical * between * (1 - smooth(reach, reach + 0.16, near));
}

export function followCamera(initialScale = 1) {
  let distance = DEFAULT_DISTANCE / walkZoom(initialScale);
  let pressure = 0;
  let first = true;

  return function update(player, yaw, pitch, scale, objects, dt) {
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const target = DEFAULT_DISTANCE / walkZoom(scale);
    distance = ease(distance, target, 11, dt);
    const desiredReach = distance * Math.cos(pitch);
    const desiredHeight = 1.06 + distance * Math.sin(pitch);

    // Measure against the uncorrected boom to avoid oscillating as the
    // correction clears the obstacle. Decorative items only need to fade.
    let wanted = 0;
    for (const obj of objects) {
      if (obj.solid)
        wanted = Math.max(
          wanted,
          obstruction(obj.bounds, player, sin, cos, desiredReach, desiredHeight),
        );
    }
    pressure = first ? wanted : ease(pressure, wanted, wanted > pressure ? 10 : 5.5, dt);
    const reach = desiredReach * (1 - 0.14 * pressure);
    const height = desiredHeight + 0.28 * pressure;
    let moving = distance !== target || pressure !== wanted;

    for (const obj of objects) {
      const coverage = obstruction(obj.bounds, player, sin, cos, reach, height);
      // A prop may have several overlapping layers of glass, trim and lights.
      const alpha = 1 - 0.94 * coverage;
      const next = first ? alpha : ease(obj.opacity, alpha, alpha < obj.opacity ? 29 : 10, dt);
      if (next !== obj.opacity) obj.fade(next);
      obj.opacity = next;
      if (next !== alpha) moving = true;
    }
    first = false;
    return { reach, height, moving };
  };
}

// As the lens crosses the room boundary, gradually cut away the near wall.
export function wallOpacity(clearance) {
  return smooth(0.05, 0.8, clearance);
}
