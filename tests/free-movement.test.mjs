import test from "node:test";
import assert from "node:assert/strict";
import { advanceWalk, walkInput, joystickVector, walkGait, WALK_SPEED, RUN_SPEED } from "../lib/free-movement.mjs";
import { createWorld } from "../lib/world-data.mjs";

const free = () => false;
const enter = (place, dx, dy) => ({ ...place, pos: { x: place.pos.x + dx, y: place.pos.y + dy } });
const origin = { map: "hall", pos: { x: 0, y: 0 } };
const east = { dx: 1, dy: 0, turn: 0, run: false };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
function walk(input, frames, dt, solid = free, cross = enter, place = origin) {
  let state = { point: place.pos, place };
  for (let i = 0; i < frames && !state.stop; i++)
    state = advanceWalk(state.point, state.place, input, dt, solid, cross);
  return state;
}

test("walking and Shift-running cover consistent distances on diagonals at different frame rates", () => {
  for (const rate of [15, 30, 60, 120]) {
    for (const run of [false, true]) {
      const { point, place } = walk({ ...east, dy: -1, run }, rate, 1 / rate);
      close(Math.hypot(point.x, point.y), run ? RUN_SPEED : WALK_SPEED);
      close(point.x, -point.y);
      assert.equal(place.pos.x, Math.round(point.x));
      assert.equal(place.pos.y, Math.round(point.y));
    }
  }
});

test("movement keeps partial steps, honors camera turns and stops without snapping", () => {
  const input = walkInput();
  input.press("w");
  input.press("shift");
  const first = walk(input.read(1), 3, 1 / 60);
  close(first.point.x, -RUN_SPEED / 20);
  assert.equal(first.place, origin);
  input.clear();
  assert.deepEqual(advanceWalk(first.point, origin, input.read(0), 0.1, free, enter).point, first.point);
});

test("running slides along blocked cells and cannot cut through diagonal corners", () => {
  const input = { ...east, dy: 1, run: true };
  const slide = walk(input, 10, 0.1, x => x === 1);
  assert.ok(slide.point.x > 0.2 && slide.point.x < 0.27);
  assert.ok(slide.point.y > 3);
  const corner = walk(input, 10, 0.1, (x, y) => x === 1 && y === 0 || y === 1 && x === 0);
  assert.equal(corner.place, origin);
  assert.ok(corner.point.x < 0.27 && corner.point.y < 0.27);
});

test("crossing a locked transport stops once, and unlocked travel resets to the destination spawn", () => {
  const world = createWorld({
    startMap: "hall", buildings: [], entities: [], transports: [
      { id: "gate", map: "hall", location: { x: 1, y: 0 }, to: "lab", lock: { type: "key", color: "blue" } }
    ],
    maps: ["hall", "lab"].map(id => ({ id, spawn: { x: 0, y: 0 }, obstacles: [],
      bounds: { left: 0, top: 0, right: 4, bottom: 4 } }))
  });
  const run = { ...east, run: true };
  let tries = 0;
  const locked = walk(run, 10, 0.1, free, (place, dx, dy) => {
    tries++;
    return world.step(place, dx, dy);
  });
  assert.equal(tries, 1);
  assert.equal(locked.place, origin);
  assert.ok(locked.point.x < 0.5);
  const crossed = walk(run, 10, 0.1, free, (place, dx, dy) => world.step(place, dx, dy, ["gate"]));
  assert.equal(crossed.place.map, "lab");
  assert.deepEqual(crossed.point, { x: 0, y: 0 });
  assert.equal(crossed.place.travel[0].transportId, "gate");
});

test("short taps register once and releasing Shift while walking restores normal speed", () => {
  const input = walkInput();
  input.press("d");
  input.release("d");
  assert.equal(input.read(0).dx, 1);
  assert.equal(input.read(0).dx, 0);
  input.press("arrowup");
  input.press("shift");
  assert.equal(input.read(0).run, true);
  input.release("shift");
  assert.deepEqual(input.read(0), { dx: 0, dy: -1, run: false, turn: 0 });
});

test("joystick has a neutral center and scales smoothly to full speed in every direction", () => {
  for (const [x, y] of [[0, 0], [0.05, -0.08], [0.12, 0]])
    assert.deepEqual(joystickVector(x, y), { dx: 0, dy: 0, speed: 0 });
  for (const [x, y] of [[1, 0], [0, -1], [-0.6, 0.8]]) {
    for (const reach of [0.13, 0.34, 0.56, 0.78, 1, 4]) {
      const vector = joystickVector(x * reach, y * reach);
      const speed = RUN_SPEED * (Math.min(1, reach) - 0.12) / 0.88;
      close(vector.speed, speed);
      close(Math.hypot(vector.dx, vector.dy), Math.min(1, reach));
      for (const rate of [15, 60, 120]) {
        const { point } = walk({ ...vector, turn: 0 }, rate, 1 / rate);
        close(point.x, x * speed);
        close(point.y, y * speed);
      }
    }
  }
});

test("a held joystick follows camera turns and releases independently of the keyboard", () => {
  const input = walkInput();
  let resets = 0;
  const reset = () => resets++;
  input.press("d");
  input.press("shift");
  input.steer(0, -0.56, reset);
  close(walk(input.read(0), 1, 0.1).point.y, -RUN_SPEED / 20);
  close(walk(input.read(1), 1, 0.1).point.x, -RUN_SPEED / 20);
  input.steer(0, 0, reset);
  assert.deepEqual(walk(input.read(0), 1, 0.1).point, origin.pos);
  input.releaseStick();
  assert.equal(resets, 1);
  close(walk(input.read(0), 1, 0.1).point.x, RUN_SPEED / 10);
  input.steer(3, 0, reset);
  assert.ok(walk(input.read(0), 4, 0.1, x => x === 1).point.x < 0.27);
  input.clear();
  input.releaseStick();
  assert.equal(resets, 2);
  assert.deepEqual(walk(input.read(0), 1, 0.1).point, origin.pos);
});

test("the pace of the avatar's steps follows the distance traveled", () => {
  assert.deepEqual(walkGait(0), { cadence: 0, amplitude: 0 });
  assert.deepEqual(walkGait(WALK_SPEED), { cadence: 15, amplitude: 1 });
  assert.deepEqual(walkGait(RUN_SPEED), { cadence: 24, amplitude: 1.3 });
  assert.ok(walkGait(WALK_SPEED / 3).cadence < 15);
  assert.ok(walkGait(4).amplitude > 1 && walkGait(4).amplitude < 1.3);
  assert.deepEqual(walkGait(20), walkGait(RUN_SPEED));
});

test("holding Right stays screen-right with keyboard or joystick at arbitrary camera angles", () => {
  for (const joystick of [false, true]) {
    const input = walkInput();
    if (joystick) input.steer(1, 0);
    else input.press("arrowright");
    for (const turn of [0, -0.3, 0.5, 1, 1.7, -2.5, 5.3]) {
      const yaw = turn * Math.PI / 2;
      const point = walk(input.read(turn), 60, 1 / 60).point;
      close(point.x * Math.cos(yaw) - point.y * Math.sin(yaw), joystick ? RUN_SPEED : WALK_SPEED);
      close(point.x * Math.sin(yaw) + point.y * Math.cos(yaw), 0);
    }
  }
});
