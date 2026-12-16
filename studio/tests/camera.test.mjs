import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  cameraTurn,
  followCamera,
  snapYaw,
  startSnap,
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

test("Snap follows the WASD quarter turn without wrapping or changing heading", () => {
  const quarter = Math.PI / 2;
  for (let turn = -9; turn <= 9; turn++) {
    const end = turn * quarter;
    assert.equal(startSnap(end, 0), null);
    for (const offset of [-0.499, -0.32, 0.04, 0.499]) {
      const yaw = end + offset * quarter;
      const snap = startSnap(yaw, 100);
      assert.equal(snapYaw(snap, 350), yaw);
      assert.ok(Math.abs(snapYaw(snap, 600) - (yaw + end) / 2) < 1e-12);
      let remaining = Math.abs(yaw - end);
      for (let t = 100; t <= 850; t += 5) {
        const angle = snapYaw(snap, t);
        assert.ok(cameraTurn(angle) === turn);
        assert.ok(Math.abs(angle - end) <= remaining);
        remaining = Math.abs(angle - end);
      }
      assert.equal(snapYaw(snap, 850), end);
      assert.equal(snapYaw(snap, 9999), end);
    }
  }
});

test("A new drag can reverse a partial snap, including at the exact diagonal", () => {
  const first = startSnap(Math.PI / 4, 0);
  assert.equal(first.target, Math.PI / 2);
  const current = snapYaw(first, 500);
  const next = startSnap(current - 0.6, 500);
  assert.equal(snapYaw(next, 750), current - 0.6);
  assert.equal(snapYaw(next, 1250), 0);
});
