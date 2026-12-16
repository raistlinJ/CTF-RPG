// World coordinates are measured from tile centers. Walk and run share the
// same collision footprint, including when several boundaries cross in a frame.
export const WALK_SPEED = 3;
export const RUN_SPEED = 5.5;
const radius = 0.24;

export function advanceWalk(position, place, input, seconds, solid, cross) {
  let { dx, dy } = input;
  for (let turn = ((input.turn % 4) + 4) % 4; turn > 0; turn--) [dx, dy] = [dy, -dx];
  const distance = Math.min(0.1, seconds) * (input.run ? RUN_SPEED : WALK_SPEED);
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
  const down = key => held.has(key) || pressed.has(key);
  const has = (letter, arrow) => Number(down(letter) || down(arrow));
  return {
    press(key) { held.add(key); pressed.add(key); },
    release(key) { held.delete(key); },
    clear() { held.clear(); pressed.clear(); },
    read(turn) {
      const input = {
        dx: has("d", "arrowright") - has("a", "arrowleft"),
        dy: has("s", "arrowdown") - has("w", "arrowup"),
        run: down("shift"),
        turn,
      };
      pressed.clear();
      return input;
    },
  };
}
