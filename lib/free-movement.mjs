// World coordinates are measured from tile centers. Walk and run share the
// same collision footprint, including when several boundaries cross in a frame.
export const WALK_SPEED = 3;
export const RUN_SPEED = 5.5;
const radius = 0.24;
const deadZone = 0.12;

// x and y are offsets in units of thumb travel. Clamp radially so pushing
// past the rim or steering diagonally never exceeds the keyboard run speed.
export function joystickVector(x, y) {
  const distance = Math.hypot(x, y);
  if (distance <= deadZone) return { dx: 0, dy: 0, speed: 0 };
  const reach = Math.min(1, distance);
  const speed = RUN_SPEED * (reach - deadZone) / (1 - deadZone);
  return { dx: x * reach / distance, dy: y * reach / distance, speed };
}

// Ease into shorter, slower steps at low speeds. Preserve the existing
// walking and running poses at their respective keyboard speeds.
export function walkGait(speed) {
  const walk = Math.sqrt(Math.min(1, speed / WALK_SPEED));
  const run = Math.max(0, Math.min(1, (speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)));
  return { cadence: 15 * walk + 9 * run, amplitude: walk + 0.3 * run };
}

export function advanceWalk(position, place, input, seconds, solid, cross) {
  let { dx, dy } = input;
  if (Number.isInteger(input.turn)) {
    for (let turn = ((input.turn % 4) + 4) % 4; turn > 0; turn--) [dx, dy] = [dy, -dx];
  } else if (input.turn) {
    const yaw = input.turn * Math.PI / 2;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    [dx, dy] = [dx * c + dy * s, dy * c - dx * s];
  }
  const speed = input.speed ?? (input.run ? RUN_SPEED : WALK_SPEED);
  const distance = Math.min(0.1, seconds) * speed;
  const steps = Math.ceil(distance / 0.075);
  const scale = distance / (steps * Math.hypot(dx, dy) || 1);
  const point = { ...position };
  // Slide along walls one axis at a time. Testing both leading corners
  // prevents diagonal movement from squeezing between two solid squares.
  for (let i = 0; i < steps; i++) {
    for (const axis of ["x", "y"]) {
      const delta = (axis === "x" ? dx : dy) * scale;
      if (!delta) continue;
      const other = point[axis === "x" ? "y" : "x"];
      const sign = Math.sign(delta);
      let candidate = point[axis] + delta;
      const edge = Math.round(candidate + sign * radius);
      const wall = (side) => axis === "x" ? solid(edge, side) : solid(side, edge);
      if (wall(Math.round(other - radius)) || wall(Math.round(other + radius))) {
        const limit = edge - sign * (0.5 + radius + 0.00001);
        candidate = sign > 0 ? Math.min(candidate, limit) : Math.max(candidate, limit);
      }
      const change = Math.round(candidate) - place.pos[axis];
      if (change) {
        const next = cross(place, axis === "x" ? change : 0, axis === "y" ? change : 0);
        if (next === place) return { point, place, stop: true };
        // Doors and return stairs place the player at a new spawn. Do not
        // apply the remainder of the previous room's movement there.
        if (next.map !== place.map || next.travel !== place.travel || next.pos[axis] !== Math.round(candidate))
          return { point: { ...next.pos }, place: next, stop: true };
        place = next;
      }
      point[axis] = candidate;
    }
  }
  return { point, place, stop: false };
}

export function walkInput() {
  // Keep a tap shorter than one render frame as a single small nudge.
  const held = new Set(), pressed = new Set();
  let stick, onRelease;
  function releaseStick() {
    const reset = onRelease;
    stick = onRelease = undefined;
    reset?.();
  }
  const down = key => held.has(key) || pressed.has(key);
  const has = (letter, arrow) => Number(down(letter) || down(arrow));
  return {
    press(key) { held.add(key); pressed.add(key); },
    release(key) { held.delete(key); },
    steer(x, y, reset) {
      onRelease = reset;
      stick = joystickVector(x, y);
      return stick;
    },
    releaseStick,
    clear() { held.clear(); pressed.clear(); releaseStick(); },
    read(turn) {
      const input = {
        dx: has("d", "arrowright") - has("a", "arrowleft"),
        dy: has("s", "arrowdown") - has("w", "arrowup"),
        run: down("shift"),
        turn,
      };
      pressed.clear();
      return stick ? { ...stick, turn } : input;
    },
  };
}
