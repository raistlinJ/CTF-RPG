import test from "node:test";
import assert from "node:assert/strict";
import { minimapRoom, minimapPose, minimapView } from "../lib/minimap.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { demo } from "../studio/src/demo.mjs";

test("the minimap uses painted floor and room bounds, excluding hidden items and lock answers", () => {
  const { game } = demo();
  const world = game.theme.world;
  const room = world.maps[0];
  room.bounds = { left: 4, right: 7, top: 5, bottom: 6 };
  room.ground = [[4, 5], [5, 5], [7, 5], [6, 6]];
  world.entities = [
    { id: "secret", invisible: true, map: room.id, location: { x: 6, y: 6 } },
    { id: "npc", map: room.id, location: { x: 5, y: 5 } },
  ];
  world.transports = [
    { id: "door", map: room.id, location: { x: 7, y: 5 }, lock: { type: "incantation", phrase: "private" } },
    { id: "other", map: "relay", location: { x: 0, y: 2 } },
  ];
  const chart = minimapRoom(createWorld(world), room.id);
  assert.equal(chart.floor, "M3.5 4.5h2v1H3.5ZM6.5 4.5h1v1H6.5ZM5.5 5.5h1v1H5.5Z");
  assert.deepEqual(chart.doors, [{ id: "door", x: 7, y: 5, locked: true }]);
  assert.equal(chart.canZoom, false);
  assert.deepEqual(chart, minimapRoom(createWorld({ ...world, entities: [] }), room.id));
});

test("the arrow follows precise movement and camera yaw on a north-up map", () => {
  const room = { left: 9, top: 5, width: 21, height: 13 };
  const view = minimapView(room, false);
  const center = minimapPose(view, 19, 11, 0);
  assert.equal(center.x, 100);
  assert.equal(center.y, 70);
  const east = minimapPose(view, 19.25, 11, -Math.PI / 2);
  assert.equal(east.angle, 90);
  assert.ok(Math.abs(east.x - center.x - view.scale / 4) < 1e-9);
  assert.equal(minimapPose(view, 19, 11, Math.PI / 2).angle, -90);
});

test("overview fits a 4× map and zoom follows the player without losing the edges", () => {
  const room = { left: 0, top: 0, width: 160, height: 112, canZoom: true };
  const overview = minimapView(room, false), local = minimapView(room, true);
  assert.ok(local.scale > overview.scale);
  for (const view of [overview, local]) {
    const start = minimapPose(view, -0.25, -0.25, 0);
    const end = minimapPose(view, 159.25, 111.25, 0);
    assert.ok(start.x >= 12 && start.y >= 12 && end.x <= 188 && end.y <= 128);
    if (view === overview) assert.deepEqual([start.tx, start.ty], [end.tx, end.ty]);
  }
  const pose = minimapPose(local, 118.25, 71.75, 0);
  assert.deepEqual([pose.x, pose.y], [100, 70]);
});
