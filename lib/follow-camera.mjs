import { WALK_SPEED, RUN_SPEED } from "./free-movement.mjs";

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

// Studio takes cardinal steps. Multiplayer can move at the exact camera angle.
export const cameraTurn = (yaw) => Math.round(yaw / (Math.PI / 2)) || 0;

// Only movement can arm a turn. Looking around while stationary should
// leave the new view alone until the next walk ends.
export function idleCameraTurn() {
  let armed = false, elapsed = 0, start, angle, duration;
  const delay = 0.65;
  return {
    cancel() {
      armed = false;
    },
    update(yaw, facing, moving, steering, dt) {
      if (moving || steering) {
        // A held direction against a wall must not rotate the input axes.
        armed = armed || moving;
        elapsed = 0;
        return yaw;
      }
      if (!armed) return yaw;
      if (elapsed === 0) {
        start = yaw;
        const delta = facing - Math.PI - start;
        angle = Math.atan2(Math.sin(delta), Math.cos(delta));
        duration = 0.8 + 2.4 * Math.abs(angle) / Math.PI;
      }
      elapsed += dt;
      if (elapsed <= delay) return yaw;
      if (elapsed >= delay + duration) armed = false;
      return start + angle * smooth(0, duration, elapsed - delay);
    },
  };
}

// Track velocity on two timescales. The quick response softens the start
// of a step, then a slower one opens up space ahead on sustained movement.
// Both the lens and aim point translate by the same offset, preserving yaw.
function floatingFrame() {
  let lastX, lastZ, pace = 0, lift = 0;
  let fastX = 0, fastZ = 0, slowX = 0, slowZ = 0;
  return (player, dt, auto, limit) => {
    const dx = player.x - (lastX ?? player.x), dz = player.z - (lastZ ?? player.z);
    lastX = player.x;
    lastZ = player.z;
    // Spawn, warp and resync should never pull the view across a room.
    if (dt <= 0 || Math.hypot(dx, dz) > 8 * dt) {
      fastX = fastZ = slowX = slowZ = pace = lift = 0;
    } else {
      const vx = auto ? dx / dt : 0, vz = auto ? dz / dt : 0;
      const fast = -Math.expm1(-21 * dt), slow = -Math.expm1(-4.4 * dt);
      fastX += (vx - fastX) * fast;
      fastZ += (vz - fastZ) * fast;
      slowX += (vx - slowX) * slow;
      slowZ += (vz - slowZ) * slow;
      // Smooth speed separately so rounding a corner doesn't pump the zoom.
      const speed = Math.hypot(vx, vz);
      const stride = 0.7 * Math.min(1, speed / WALK_SPEED) + 0.3 * smooth(WALK_SPEED, RUN_SPEED, speed);
      pace = ease(pace, stride, 9, dt);
      lift = ease(lift, pace, 5, dt);
    }
    const x = slowX * 0.34 - fastX * 0.103;
    const z = slowZ * 0.34 - fastZ * 0.103;
    const scale = Math.min(1, limit / (Math.hypot(x, z) || 1));
    const settling = Math.max(Math.abs(fastX), Math.abs(fastZ), Math.abs(slowX), Math.abs(slowZ)) > 0.006;
    return {
      offsetX: settling ? x * scale : 0, offsetZ: settling ? z * scale : 0,
      lift, settling: settling || lift !== 0 || pace !== 0,
    };
  };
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
  const frame = floatingFrame();
  let pressure = 0;
  let first = true;

  return function update(player, yaw, pitch, scale, objects, dt, auto = true, aspect = 1) {
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const target = DEFAULT_DISTANCE / walkZoom(scale);
    distance = ease(distance, target, 11, dt);
    const baseReach = distance * Math.cos(pitch);
    const limit = Math.min(1.12, distance * 0.25 * Math.min(1, aspect), baseReach * 0.6);
    const { offsetX, offsetZ, settling, lift } = frame(player, dt, auto, limit);
    // Rise and pull back when travelling. Preserve the user's zoom and pitch
    // as the resting view, including when they adjust either during a run.
    const desiredReach = baseReach * (1 + 0.16 * lift);
    const desiredHeight = 1.06 + distance * Math.sin(pitch) + Math.min(1.15, distance * 0.23) * lift;

    // Check visibility from the actual player to the translated camera.
    function sightLine(reach) {
      const x = sin * reach + offsetX, z = cos * reach + offsetZ;
      const length = Math.hypot(x, z);
      return { sin: x / length, cos: z / length, reach: length };
    }
    const desired = sightLine(desiredReach);
    // Measure against the uncorrected boom to avoid oscillating as the
    // correction clears the obstacle. Decorative items only need to fade.
    let wanted = 0;
    for (const obj of objects) {
      if (auto && obj.solid)
        wanted = Math.max(
          wanted,
          obstruction(obj.bounds, player, desired.sin, desired.cos, desired.reach, desiredHeight),
        );
    }
    pressure = first ? wanted : ease(pressure, wanted, wanted > pressure ? 10 : 5.5, dt);
    const reach = desiredReach * (1 - 0.14 * pressure);
    const height = desiredHeight + 0.28 * pressure;
    const actual = sightLine(reach);
    let moving = settling || distance !== target || pressure !== wanted;

    for (const obj of objects) {
      const coverage = obstruction(obj.bounds, player, actual.sin, actual.cos, actual.reach, height);
      // A prop may have several overlapping layers of glass, trim and lights.
      const alpha = 1 - 0.94 * coverage;
      const next = first ? alpha : ease(obj.opacity, alpha, alpha < obj.opacity ? 29 : 10, dt);
      if (next !== obj.opacity) obj.fade(next);
      obj.opacity = next;
      if (next !== alpha) moving = true;
    }
    first = false;
    return { reach, height, moving, offsetX, offsetZ };
  };
}

// As the lens crosses the room boundary, gradually cut away the near wall.
export function wallOpacity(clearance) {
  return smooth(0.05, 0.8, clearance);
}
