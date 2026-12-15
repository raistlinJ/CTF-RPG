import test from "node:test";
import assert from "node:assert/strict";
import { MOVE_INTERVAL } from "../../lib/player-movement.mjs";
import { walkMotion } from "../../lib/walk-motion.mjs";

function spawn(interval) {
  const motion = walkMotion(interval);
  motion.move(0, 0, 0);
  assert.deepEqual(motion.sample(0), { x: 0, z: 0, moving: false });
  return motion;
}

test("Held movement keeps constant camera speed through tile boundaries at both walking speeds", () => {
  for (const interval of [MOVE_INTERVAL, 178]) {
    for (const fps of [30, 60, 120]) {
      const motion = spawn(interval);
      const frame = 1000 / fps;
      let previous;
      let steps = 0;
      for (let t = 0; t < 8 * interval; t += frame) {
        while (steps * interval <= t) {
          motion.move(steps + 1, 0, steps * interval);
          steps++;
        }
        const p = motion.sample(t);
        assert.equal(p.moving, true);
        assert.equal(p.z, 0);
        if (t >= interval + frame) assert.ok(Math.abs(p.x - previous - frame / interval) < 1e-8);
        previous = p.x;
      }
      assert.deepEqual(motion.sample(10 * interval), { x: 8, z: 0, moving: false });
      assert.equal(motion.sample(11 * interval), null);
    }
  }
});

test("Slightly late and early ticks keep cadence without restarting on presence updates", () => {
  const motion = spawn(120);
  motion.move(0, -1, 0);
  const a = motion.sample(115);
  motion.move(0, -2, 130);
  const b = motion.sample(140);
  motion.move(0, -2, 170);
  motion.move(0, -3, 225);
  const c = motion.sample(260);
  assert.ok(Math.abs(a.z - b.z - 25 / 120) < 1e-8);
  assert.ok(Math.abs(b.z - c.z - 1) < 1e-8);
});

test("A tap or blocked follow-up eases to the accepted tile and never drifts past it", () => {
  const motion = spawn(120);
  motion.move(1, 0, 0);
  const x = [0, 20, 80, 100, 120, 180, 200].map((t) => motion.sample(t).x);
  assert.equal(x[0], 0);
  assert.equal(x.at(-1), 1);
  assert.ok(x.every((n, i) => !i || n > x[i - 1]));
  assert.ok(x[1] < x[3] - x[2]);
  assert.ok(1 - x[5] < x[4] - x[3]);
  assert.equal(motion.sample(240), null);
});

test("Turns blend smoothly, and teleporting clears pending motion immediately", () => {
  const motion = spawn(120);
  motion.move(1, 0, 0);
  const before = motion.sample(120);
  motion.move(1, 1, 120);
  assert.deepEqual(motion.sample(120), before);
  const turn = motion.sample(160);
  assert.ok(turn.x > before.x && turn.x < 1 && turn.z > 0 && turn.z < 1);
  motion.move(13, 8, 170);
  assert.deepEqual(motion.sample(175), { x: 13, z: 8, moving: false });
  assert.equal(motion.sample(250), null);
});
