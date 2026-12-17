import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  cameraTurn,
  followCamera,
  idleCameraTurn,
  walkZoom,
  wallOpacity,
} from "../../lib/follow-camera.mjs";
import { fadeObject, fadingBatch } from "../../lib/scene-fade.mjs";

const origin = { x: 0, z: 0 };
const frame = 1 / 60;
function prop(x, z, height = 2, solid = true) {
  const obj = fadeObject(solid);
  obj.bounds.min.set(x - 0.45, 0, z - 0.45);
  obj.bounds.max.set(x + 0.45, height, z + 0.45);
  return obj;
}
function settle(step) {
  for (let i = 0; i < 180; i++) {
    const result = step();
    if (!result.moving) return result;
  }
  assert.fail("Camera did not come to rest");
}

test("Zoom eases at the same speed across frame rates and clamps in both directions", () => {
  const reach = (fps) => {
    const update = followCamera();
    let view;
    for (let i = 0; i < fps / 10; i++) view = update(origin, 0, 0.41, 1.6, [], 1 / fps);
    return view.reach;
  };
  assert.ok(reach(60) < 4 && reach(60) > 2.6);
  for (const fps of [30, 120]) assert.ok(Math.abs(reach(fps) - reach(60)) < 1e-6);
  assert.ok(walkZoom(0.01) > 0.4 && walkZoom(100) < 2);
  const update = followCamera();
  const near = settle(() => update(origin, 0, 0.41, 10, [], frame));
  const next = update(origin, 0, 0.41, 0.1, [], frame);
  const far = settle(() => update(origin, 0, 0.41, 0.1, [], frame));
  assert.ok(near.reach < next.reach && next.reach < far.reach);
});

test("Multiple blockers fade quickly, limit camera movement, then restore the selected zoom", () => {
  const update = followCamera(1.3);
  const objects = [prop(0, 1), prop(0, 2, 3)];
  const step = (yaw) => update(origin, yaw, 0.41, 1.3, objects, frame);
  const initial = step(Math.PI);
  const entering = step(0);
  assert.ok(entering.reach < initial.reach && entering.reach > initial.reach * 0.96);
  assert.ok(objects.every((o) => o.opacity > 0.1 && o.opacity < 1));
  const blocked = settle(() => step(0));
  assert.ok(blocked.reach >= initial.reach * 0.85 && blocked.reach < initial.reach);
  assert.ok(blocked.height > initial.height && blocked.height <= initial.height + 0.3);
  assert.ok(objects.every((o) => o.opacity > 0 && o.opacity < 0.1));
  const leaving = step(Math.PI);
  assert.ok(blocked.reach < leaving.reach && leaving.reach < initial.reach);
  assert.ok(objects.every((o) => o.opacity < 1));
  assert.deepEqual(
    settle(() => step(Math.PI)),
    initial,
  );
  assert.ok(objects.every((o) => o.opacity === 1));
});

test("Low or off-axis scenery stays solid while a marker can fade without moving the camera", () => {
  const clear = [prop(0, 2, 0.75), prop(0, -1), prop(1, 0), prop(-2, 1), prop(0, 6, 5)];
  const marker = prop(0, 1, 1.3, false);
  const view = (objects) => followCamera()(origin, 0, 0.41, 1, [...objects], frame);
  assert.deepEqual(view([...clear, marker]), view([]));
  assert.ok(clear.every((o) => o.opacity === 1));
  assert.ok(marker.opacity < 0.1);
  const side = prop(1, 1);
  view([side]);
  assert.ok(side.opacity > 0.1 && side.opacity < 0.65);
  const rotated = prop(1, 0);
  followCamera()(origin, Math.PI / 2, 0.41, 1, [rotated], frame);
  assert.ok(rotated.opacity < 0.1);
  const overhead = prop(0, 1);
  followCamera()(origin, 0, 1.48, 1, [overhead], frame);
  assert.equal(overhead.opacity, 1);
  assert.equal(wallOpacity(0), 0);
  assert.ok(wallOpacity(0.4) > 0 && wallOpacity(0.4) < 1);
  assert.equal(wallOpacity(1), 1);
});

test("Fading one composite object keeps the other instances and shared character materials intact", () => {
  const a = prop(0, 1),
    b = prop(2, 1);
  const surface = new T.MeshBasicMaterial(),
    shape = new T.BoxGeometry();
  const mesh = new T.Mesh(shape, surface);
  const sprite = new T.Sprite(new T.SpriteMaterial({ opacity: 0.4 }));
  a.model(mesh);
  a.sprite(sprite);
  const list = [a, b, a].map((object) => ({ object, matrix: new T.Matrix4(), color: new T.Color() }));
  const opaque = fadingBatch({ list, shape }, surface, []);
  const blend = opaque.children[0];
  const alphas = (pass) => list.map((_, i) => pass.geometry.attributes.color.getW(i));
  assert.equal(blend.visible, false);
  a.fade(0.125);
  assert.equal(blend.visible, true);
  assert.deepEqual(alphas(opaque), [0, 1, 0]);
  assert.deepEqual(alphas(blend), [0.125, 0, 0.125]);
  assert.equal(mesh.material.opacity, 0.125);
  assert.equal(surface.opacity, 1);
  assert.equal(sprite.material.opacity, 0.05);
  b.fade(0.5);
  a.fade(1);
  assert.equal(mesh.material, surface);
  assert.equal(sprite.material.opacity, 0.4);
  assert.equal(blend.visible, true);
  b.fade(1);
  assert.equal(blend.visible, false);
  assert.deepEqual(alphas(opaque), [1, 1, 1]);
});

test("Auto eases into movement, looks ahead and settles without orbiting", () => {
  for (const fps of [30, 60, 120]) {
    const update = followCamera();
    const player = { x: 0, z: 0 };
    const step = () => update(player, 0, 0.4, 1, [], 1 / fps);
    const initial = step();
    player.x += 3 / fps;
    const first = step();
    assert.ok(first.offsetX < 0 && first.offsetX > -player.x);
    let view;
    for (let i = 1; i < 2 * fps; i++) {
      player.x += 3 / fps;
      view = step();
      assert.equal(view.offsetZ, 0);
      assert.ok(view.reach >= initial.reach);
    }
    assert.ok(Math.abs(view.offsetX - 0.711) < 0.001);
    assert.ok(view.height > initial.height + 0.65);
    assert.ok(view.reach > initial.reach * 1.1);
    assert.deepEqual(settle(step), initial);
    player.x = -42;
    assert.deepEqual(step(), initial);
  }
  assert.equal(cameraTurn(-1.4), -1);
});

test("Manual keeps the selected framing and fades blockers without moving the lens", () => {
  const update = followCamera();
  const blocker = prop(0, 1, 3);
  const clear = update(origin, 0, 0.4, 1, [], frame, false);
  const blocked = settle(() => update(origin, 0, 0.4, 1, [blocker], frame, false));
  assert.deepEqual(blocked, clear);
  assert.ok(blocker.opacity < 0.1);
  assert.deepEqual(update({x: 0.05, z: 0}, 0, 0.4, 1, [], frame, false), clear);
  const auto = settle(() => update(origin, 0, 0.4, 1, [blocker], frame, true));
  assert.ok(auto.reach < clear.reach && auto.height > clear.height);
  assert.deepEqual(settle(() => update(origin, 0, 0.4, 1, [blocker], frame, false)), clear);
});

test("Auto holds its height around corners and Manual recenters without moving the heading", () => {
  const camera = followCamera();
  const player = { x: 0, z: 0 };
  const step = (auto = true) => camera(player, 0.57, 0.4, 1, [], frame, auto);
  const rest = step();
  for (let i = 0; i < 120; i++) { player.x += 0.05; step(); }
  const cruising = step();
  for (let i = 0; i < 90; i++) {
    player.z -= 0.05;
    const view = step();
    assert.ok(Math.abs(view.height - cruising.height) < 0.035);
  }
  assert.deepEqual(settle(() => step(false)), rest);
});

test("Auto waits for a real stop, then eases behind the character at any frame rate", () => {
  for (const fps of [30, 60, 120]) {
    const orbit = idleCameraTurn();
    const dt = 1 / fps;
    let yaw = 0;
    const step = (moving, steering) => yaw = orbit.update(yaw, Math.PI / 2, moving, steering, dt);
    for (let i = 0; i < 4 * fps; i++) assert.equal(step(false, false), 0);
    for (let i = 0; i < 4 * fps; i++) assert.equal(step(true, true), 0);
    for (let i = 0; i < 4 * fps; i++) assert.equal(step(false, true), 0);
    for (let i = 1; i <= 3 * fps; i++) {
      const before = yaw;
      step(false, false);
      if (i / fps < 0.65) assert.equal(yaw, 0);
      assert.ok(yaw <= before && before - yaw < 1.2 * dt);
      if (i === fps) assert.ok(yaw < 0 && yaw > -0.2);
    }
    assert.equal(yaw, -Math.PI / 2);
  }
});

test("idle drift crosses the angle seam by the short arc and yields to movement or dragging", () => {
  const orbit = idleCameraTurn();
  const start = 2 * Math.PI - 0.25;
  const facing = -Math.PI + 0.25;
  let yaw = orbit.update(start, facing, true, true, frame);
  for (let i = 0; i < 70; i++) yaw = orbit.update(yaw, facing, false, false, frame);
  assert.ok(yaw > start && yaw < start + 0.5);
  for (let i = 0; i < 90; i++) assert.equal(orbit.update(yaw, 0, true, true, frame), yaw);
  for (let i = 0; i < 30; i++) assert.equal(orbit.update(yaw, 0, false, false, frame), yaw);
  orbit.cancel();
  for (let i = 0; i < 300; i++) assert.equal(orbit.update(1.23, 0, false, false, frame), 1.23);
});
