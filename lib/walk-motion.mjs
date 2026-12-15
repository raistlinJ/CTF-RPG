// The local avatar and camera share a continuous path through accepted tiles.
// Measure time in steps. Each step ramps up, cruises,
// then ramps down while the next step ramps up. Their speeds add to exactly
// one tile per interval while walking, with no prediction past a blocked tile.
const RAMP = 2 / 3;
function progress(t) {
  if (t <= 0) return 0;
  if (t < RAMP) return (t * t) / (2 * RAMP);
  if (t < 1) return t - RAMP / 2;
  return 1 - (1 + RAMP - t) ** 2 / (2 * RAMP);
}

export function walkMotion(interval) {
  const steps = [];
  let x,
    z,
    lastFrame = -Infinity;
  let pending = false;
  return {
    move(nextX, nextZ, now) {
      if (nextX === x && nextZ === z) return;
      const dx = nextX - x,
        dz = nextZ - z;
      if (x === undefined || Math.abs(dx) + Math.abs(dz) !== 1) {
        // Spawn, teleport and resync should never sweep through the room.
        steps.length = 0;
      } else {
        const previous = steps.at(-1);
        let start = Math.max(previous?.start ?? now, now);
        // A timer can land on either side of a render. Keep a held direction
        // on cadence without revising any frame the player has already seen.
        if (previous && previous.dx === dx && previous.dz === dz) {
          const expected = previous.start + interval;
          if (now > expected - 0.25 * interval && now < expected + RAMP * interval)
            start = Math.max(lastFrame, expected);
        }
        steps.push({ dx, dz, start });
      }
      x = nextX;
      z = nextZ;
      pending = true;
    },
    sample(now) {
      if (!pending) return null;
      lastFrame = now;
      while (steps.length && now - steps[0].start >= (1 + RAMP) * interval) steps.shift();
      let px = x,
        pz = z;
      for (const { dx, dz, start } of steps) {
        const remaining = 1 - progress((now - start) / interval);
        px -= dx * remaining;
        pz -= dz * remaining;
      }
      pending = steps.length > 0;
      return { x: px, z: pz, moving: pending };
    },
  };
}
