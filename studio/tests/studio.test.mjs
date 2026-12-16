import test from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync, unzipSync } from "fflate";
import { stringify } from "yaml";
import { readFile } from "node:fs/promises";
import { demo } from "../src/demo.mjs";
import { readProject, writeProject, compile, audit, digest } from "../src/project.mjs";
import { planWithAI } from "../providers.mjs";
import { brief, validPlan } from "../src/ai.mjs";
import { boundaryFor, generateScene, key, studioSchema, tiles } from "../../lib/studio-scene.mjs";
import { themeAssetPaths, mapThemeAssets } from "../../lib/theme-schema.mjs";
import { serve } from "../server.mjs";

test("Offline generation uses only obstacle edges and excludes entity footprints", () => {
  const { game } = demo();
  const { maps, engine } = compile(game);
  for (const room of maps) {
    const scene = generateScene(engine, room.id, "dusk", 37);
    assert.deepEqual(scene, generateScene(engine, room.id, "dusk", 37));
    assert.ok(scene.props.length);
    const slots = new Set(room.slots.map((p) => key(p.x, p.y)));
    for (const p of scene.props) {
      assert.ok(engine.terrainBlocked(room.id, p.x, p.y));
      assert.ok(slots.delete(key(p.x, p.y)));
    }
  }
  engine.world.entities.push({ map: "atrium", location: { x: 1, y: 0 }, size: 2 });
  assert.ok(!tiles(engine, "atrium").slots.some((p) => p.y === 0 && [1, 2].includes(p.x)));
  assert.equal(
    studioSchema.safeParse({ version: 1, scenes: [maps[0].scene, maps[0].scene] }).success,
    false,
  );
});

test("Auditing checks key sources, door destinations and exact hidden artifact tiles", () => {
  const { game } = demo();
  assert.deepEqual(audit(compile(game)), []);
  game.challenges[3].rewards.keys = [];
  const map = game.theme.world.maps[0];
  for (const [x, y] of [
    [9, 7],
    [11, 7],
    [10, 6],
    [10, 8],
  ])
    map.obstacles.push({ x, y, w: 1, h: 1 });
  const warnings = audit(compile(game));
  assert.ok(warnings.some((w) => w.message.includes("Memory chip")));
  assert.ok(warnings.some((w) => w.message.includes("Missing reward")));
  assert.ok(warnings.some((w) => w.map === "uplink"));
});

test("An enhanced ZIP reopens with intact media and answers, and classic export strips only scenes", async () => {
  const project = demo();
  const { game, media } = project;
  const image = strToU8("image-bytes"),
    midi = strToU8("audio-bytes"),
    file = strToU8("data-bytes");
  const path = "/api/assets/" + (await digest(image)) + ".png";
  game.theme.world.maps[0].background = path;
  game.theme.audio.midi = game.theme.world.maps[0].music = "/audio/room.mid";
  game.challenges[0].text += " [Note](/files/note.txt)";
  Object.assign(media, { [path]: image, "/audio/room.mid": midi, "/files/note.txt": file });
  for (const [name, bytes] of Object.entries(media)) game.files[name] = await digest(bytes);
  const scenes = game.theme.studio.scenes;
  const bytes = writeProject(project, scenes);
  const restored = await readProject([bytes]);
  assert.deepEqual(restored, project);
  const classic = await readProject([writeProject(restored, scenes, true)]);
  delete restored.game.theme.studio;
  assert.deepEqual(classic, restored);
  const tampered = unzipSync(bytes);
  tampered["assets" + path][0] ^= 1;
  await assert.rejects(readProject([zipSync(tampered)]), /checksum/);
  delete project.media["/files/note.txt"];
  delete game.files["/files/note.txt"];
  assert.throws(() => writeProject(project, scenes), /Missing asset/);
  const incomplete = unzipSync(bytes);
  delete incomplete["assets/files/note.txt"];
  await assert.rejects(readProject([zipSync(incomplete)]), /file list/);
});

test("Rejects backups, unexpected paths, incomplete packs and unknown scenery", async () => {
  const { game } = demo();
  const zip = (name, text) => zipSync({ [name]: strToU8(text) });
  await assert.rejects(readProject([zip("backup.json", "{}")]), /backups/);
  await assert.rejects(readProject([zip("assets/../bad", "")]), /Unexpected/);
  await assert.rejects(readProject([zip("theme.yaml", stringify(game.theme))]), /matching/);
  game.theme.studio.scenes[0].props[0].asset = "unknown";
  await assert.rejects(readProject([zip("game.json", JSON.stringify(game))]));
});

test("Paired student adventure retains every file, challenge and authored tile", async () => {
  const packs = await Promise.all(
    ["theme", "content"].map((type) =>
      readFile(new URL("../../theme-packs/student-branches-" + type + ".zip", import.meta.url)),
    ),
  );
  const project = await readProject(packs);
  const model = compile(project.game);
  assert.ok(model.maps.length > 1 && project.game.challenges.length > 0);
  const scenes = model.maps.map((m) => m.scene);
  const next = await readProject([writeProject(project, scenes)]);
  assert.deepEqual(next.game.theme.studio.scenes, scenes);
  assert.deepEqual(next.game.theme.world, project.game.theme.world);
  assert.deepEqual(next.game.challenges, project.game.challenges);
  assert.deepEqual(next.game.files, project.game.files);
});

test("Model brief omits secrets and retries invalid placements without editing content", async () => {
  const { game } = demo();
  game.challenges[0].flags = ["private-flag"];
  const map = compile(game).maps[0],
    initial = structuredClone(map.scene);
  const data = brief(map, map.scene, "Add greenery");
  const json = JSON.stringify(data);
  for (const secret of [
    "private-flag",
    "Reactor Hall",
    "Memory search",
    "Welcome to Helix",
    "Memory chip",
    "station-0",
  ])
    assert.ok(!json.includes(secret));
  const config = {
    url: "https://example.invalid/v1/chat/completions",
    token: "test-token",
    model: "test-model",
  };
  const invalid = { ...data.current, props: [{ x: 6, y: 8, asset: "plant" }] };
  assert.throws(() => validPlan(invalid, data.slots));
  assert.throws(() =>
    validPlan({ ...data.current, props: [...data.current.props, data.current.props[0]] }, data.slots),
  );
  assert.throws(() => validPlan({ ...data.current, script: "extra" }, data.slots));
  let count = 0;
  const mock = async (url, opts) => {
    assert.equal(url, config.url);
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    assert.ok(!opts.body.includes("private-flag"));
    const layout = ++count === 1 ? invalid : { ...data.current, palette: "moss" };
    return { choices: [{ message: { content: JSON.stringify(layout) } }] };
  };
  const result = await planWithAI(data, config, mock);
  assert.equal(count, 2);
  assert.equal(result.palette, "moss");
  assert.deepEqual(map.scene, initial);
  await assert.rejects(
    planWithAI(data, config, async () => ({ choices: [] })),
    /two invalid/,
  );
});

test("Studio exposes no provider credentials and rejects cross-origin model requests", async (t) => {
  const server = serve();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const status = await (await fetch(base + "/api/studio/status")).json();
  assert.deepEqual(Object.keys(status).sort(), ["enabled", "model"]);
  const response = await fetch(base + "/api/studio/plan", {
    method: "POST",
    headers: { Origin: "https://example.invalid", "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(response.status, 403);
});

test("Every edge is enclosed, including solid corners, without moving the playable tiles", () => {
  const { engine, maps } = compile(demo().game);
  for (const room of maps) {
    const {
      bounds: { top, bottom, left, right },
      borders,
    } = room;
    assert.equal(borders.length, 2 * (bottom - top + 1 + right - left + 1));
    assert.equal(new Set(borders.map((p) => [p.x, p.y, p.side].join("/"))).size, borders.length);
    for (const tile of room.floor) assert.equal(engine.terrainBlocked(room.id, tile.x, tile.y), false);
  }
  assert.equal(boundaryFor({}, { name: "Orchard Park" }), "day");
  assert.equal(boundaryFor({}, { name: "Workshop" }), "indoor");
  assert.equal(boundaryFor({ boundary: "night" }, { name: "Workshop" }), "night");
  const { borders } = tiles(
    {
      mapInfo: () => ({ bounds: { left: 0, top: 0, right: 3, bottom: 3 } }),
      world: {},
      terrainBlocked: () => true,
    },
    "sealed",
  );
  assert.equal(borders.length, 16);
});

test("Panoramas survive 3D export and remapping, stay local during AI requests and drop out of classic ZIPs", async () => {
  const project = demo();
  const { theme } = project.game;
  const { scenes } = theme.studio;
  const data = new Uint8Array(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const path = "/api/assets/" + (await digest(data)) + ".png";
  project.media[path] = data;
  Object.assign(scenes[0], { panorama: path, boundary: "night" });
  Object.assign(scenes[1], { panorama: path, boundary: "sunset" });
  const restored = await readProject([writeProject(project, scenes)]);
  assert.deepEqual(restored.media[path], data);
  assert.equal(themeAssetPaths(theme).filter((p) => p === path).length, 1);
  assert.deepEqual(restored.game.theme.studio.scenes, scenes);
  assert.equal(
    mapThemeAssets(theme, (p) => (p === path ? "remapped" : p)).studio.scenes[0].panorama,
    "remapped",
  );
  const dataForAI = brief(compile(project.game).maps[0], scenes[0], "Make it daylight");
  assert.equal(dataForAI.current.boundary, "night");
  assert.ok(!JSON.stringify(dataForAI).includes(path));
  assert.throws(() => validPlan({ ...dataForAI.current, panorama: path }, dataForAI.slots));
  assert.throws(() => validPlan({ ...dataForAI.current, boundary: "unknown" }, dataForAI.slots));
  const classic = await readProject([writeProject(restored, scenes, true)]);
  assert.equal(classic.media[path], undefined);
  const invalid = structuredClone(theme.studio);
  invalid.scenes[0].panorama = "https://example.org/sky.jpg";
  assert.throws(() => studioSchema.parse(invalid));
  delete project.media[path];
  assert.throws(() => writeProject(project, scenes), /Missing/);
});
