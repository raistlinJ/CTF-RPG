import test from "node:test";
import assert from "node:assert/strict";
import { cameraOrigin, mapGrid, mapView, resizeGrid } from "../lib/map-grid.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { parseTheme } from "../lib/theme-schema.mjs";
import { spawnSchema } from "../lib/spawn.mjs";
import { entityInInteractionRange } from "../lib/non-player-entities.mjs";
import { findReplayRoute } from "../lib/player-replay.mjs";
import { findChallengeLocation } from "../lib/challenge-placement.mjs";
import { key, safeProps } from "../lib/studio-scene.mjs";
import { demo } from "../studio/src/demo.mjs";
import { compile, readProject, writeProject } from "../studio/src/project.mjs";
import { brief } from "../studio/src/ai.mjs";

test("grid expansion preserves blocked tiles and coordinates and opens only new ground", () => {
  const map = { bounds: {left: 0, top: 0, right: 2, bottom: 1} };
  assert.deepEqual(mapGrid(map), { scale: 1, columns: 40, rows: 28 });
  const cells = new Set(["0,0", "0,1", "1,1"]);
  const expanded = resizeGrid(map, cells, 2);
  assert.equal(expanded.ground.size, 80 * 56 - 3);
  assert.equal(expanded.ground.has("1,0"), false);
  assert.equal(expanded.ground.has("79,55"), true);
  const smaller = resizeGrid({ bounds: expanded.bounds, gridScale: 2 }, expanded.ground, 1);
  assert.equal(smaller.ground.size, 40 * 28 - 3);
  assert.equal(smaller.ground.has("79,55"), false);
  assert.throws(() => resizeGrid(map, cells, 3));
});

test("compact rooms center both axes without stretching tiles or moving the camera", () => {
  const room = { bounds: {left: 0, top: 0, right: 12, bottom: 9} };
  const v = mapView(room);
  assert.equal(v.canFollow, false);
  const start = cameraOrigin(v, {x: 0, y: 0});
  assert.deepEqual(cameraOrigin(v, {x: 12, y: 9}), start);
  assert.equal(start.x + v.width / 2, 6.5);
  assert.equal(start.y + v.height / 2, 5);
  assert.equal(v.width / v.height, 10 / 7);
  assert.equal(mapView({...room, background: "/maps/art.png"}).width, 40);
});

test("follow tracks fractional positions and clamps at each edge, overview fits the whole grid", () => {
  for (const gridScale of [2, 4]) {
    const m = { gridScale };
    const v = mapView(m);
    assert.equal(v.canFollow, true);
    assert.deepEqual(cameraOrigin(v, {x: 0, y: 0}), {x: 0, y: 0});
    assert.deepEqual(cameraOrigin(v, {x: 40.25, y: 30.5}), {x: 20.75, y: 17});
    const end = {x: v.columns - 1, y: v.rows - 1};
    assert.deepEqual(cameraOrigin(v, end), {x: v.columns - 40, y: v.rows - 28});
    assert.deepEqual(cameraOrigin(mapView(m, true), end), {x: 0, y: 0});
    assert.ok(mapView(m, false, true).width < v.width);
  }
});

test("a 4× room survives game ZIP import with distant spawns, props, challenges and NPCs", async () => {
  const project = demo();
  const { game } = project;
  const m = game.theme.world.maps[0];
  m.gridScale = 4;
  m.bounds = { left: 0, top: 0, right: 159, bottom: 111 };
  m.spawn = {x: 141, y: 103};
  const entity = game.theme.world.entities.find(e => e.map === m.id && !e.invisible);
  entity.location = {x: 142, y: 103};
  const question = game.challenges.find(c => c.map === m.id);
  question.location = {x: 159, y: 111};
  m.obstacles.push({x: 117, y: 109, w: 1, h: 1});
  const scenes = game.theme.studio.scenes;
  const prop = { x: 117, y: 109, asset: "crate", turn: 0 };
  scenes.find(s => s.map === m.id).props.push(prop);
  const restored = await readProject([writeProject(project, scenes)]);
  const { maps, engine } = compile(restored.game);
  const room = maps.find(r => r.id === m.id);
  assert.ok(room.scene.props.some(p => p.x === 117 && p.y === 109));
  assert.equal(spawnSchema.parse({map: m.id, location: room.spawn}).location.x, 141);
  assert.equal(engine.canSpawn(m.id, 141, 103), true);
  assert.equal(engine.blocked(m.id, 160, 111), true);
  assert.equal(engine.blocked(m.id, 142, 103), true);
  assert.ok(entityInInteractionRange(room.entities.find(e => e.id === entity.id), m.id, 141, 103));
  assert.deepEqual(findChallengeLocation(engine, [], m.id, question.location, question.id), question.location);
  assert.equal(findReplayRoute(m.spawn, {x: 144, y: 103}, (x,y) => !engine.blocked(m.id,x,y)).length, 6);
  const layout = brief(room, room.scene, "Brighten this room");
  assert.equal(layout.floor.length, 112);
  assert.equal(layout.floor[111].length, 160);
  assert.notEqual(key(40, 0), key(0, 1));
  assert.deepEqual(safeProps([{x: 0, y: 1}], [{x: 40, y: 0}]), []);
});

test("validation respects each map's own grid and rejects oversized coordinates", () => {
  const { game } = demo();
  const room = game.theme.world.maps[0];
  room.bounds.right = 79;
  assert.throws(() => parseTheme(game.theme), /grid/);
  room.gridScale = 2;
  assert.doesNotThrow(() => parseTheme(game.theme));
  room.ground = [[80, 0]];
  assert.throws(() => parseTheme(game.theme), /grid/);
  room.gridScale = 3;
  assert.throws(() => parseTheme(game.theme));
});
