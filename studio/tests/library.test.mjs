import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, unzipSync } from "fflate";
import { inspectGLB } from "../../lib/glb.mjs";
import { importedKit } from "../../lib/imported-model.mjs";
import { librarySchema } from "../../lib/studio-scene.mjs";
import { visibleDesigns } from "../../lib/asset-design.mjs";
import { publicTheme } from "../../lib/inventory-data.mjs";
import { mapThemeAssets, themeAssetPaths } from "../../lib/theme-schema.mjs";
import { demo } from "../src/demo.mjs";
import { readProject, writeProject, digest } from "../src/project.mjs";
import { blueprints } from "../src/blueprints.mjs";
import { blenderAction, partsSchema, planModel } from "../blender.mjs";
import { triangle } from "./triangle.mjs";

const bytes = triangle();
const src = "/api/assets/" + (await digest(bytes)) + ".glb";
const fit = { src, scale: 0.8, x: 0.1, z: 0.2, lift: 0.3, yaw: 90, clip: 0 };
const library = {
  items: [{ name: "Triangle", src }],
  bindings: {
    "prop:console": fit,
    "prop:atrium:5:4": fit,
    "artifact:secret": fit,
    "challenge:station-2": fit,
  },
};

test("Only self-contained triangle scenes with bounded complexity are accepted", () => {
  assert.deepEqual(inspectGLB(bytes), { triangles: 1, textures: 0, clips: ["Hover"] });
  assert.throws(() => inspectGLB(bytes.subarray(0, 50)), /GLB/);
  for (const edit of [
    (j) => (j.buffers[0].uri = "https://example.org/model.bin"),
    (j) => (j.images = [{ uri: "data:image/png;base64,AAAA" }]),
    (j) => (j.nodes[0].children = [0]),
    (j) => (j.bufferViews[0].byteLength = 10000),
    (j) => (j.extensionsRequired = ["KHR_draco_mesh_compression"]),
    (j) => (j.accessors[0].count = 500000),
  ])
    assert.throws(() => inspectGLB(triangle(edit)));
  assert.throws(() => librarySchema.parse({ ...library, items: [] }));
  assert.throws(() =>
    librarySchema.parse({
      ...library,
      bindings: { "player:a": { ...fit, src: "https://example.org/a.glb" } },
    }),
  );
});
test("Instances share geometry but have independent transforms and animation clocks", async (t) => {
  const kit = importedKit({ [src]: bytes });
  t.after(() => kit.dispose());
  const make = (b) =>
    new Promise((resolve, reject) => {
      const model = kit.make(
        b,
        (pivot) => resolve({ pivot, model, body: pivot.getObjectByName("Triangle") }),
        reject,
      );
    });
  const [a, b] = await Promise.all([make(fit), make({ ...fit, clip: -1 })]);
  assert.equal(a.pivot.rotation.y, Math.PI / 2);
  assert.deepEqual(a.pivot.position.toArray(), [0.1, 0.3, 0.2]);
  assert.equal(a.pivot.scale.x, 0.94 * 0.8);
  assert.equal(a.body.geometry, b.body.geometry);
  a.model.pose(0);
  a.model.pose(0.1);
  assert.ok(a.body.position.y > 0);
  assert.equal(b.body.position.y, 0);
  a.model.dispose();
  await assert.rejects(make({ ...fit, src: "missing" }), /GLB/);
});
test("3D ZIPs carry each model once and classic exports drop the library", async () => {
  const project = demo();
  project.media[src] = bytes;
  const { scenes } = project.game.theme.studio;
  const zip = writeProject(project, scenes, false, undefined, library);
  const restored = await readProject([zip]);
  const theme = restored.game.theme;
  assert.deepEqual(theme.studio.library, library);
  assert.deepEqual(
    themeAssetPaths(theme).filter((p) => p.endsWith(".glb")),
    [src],
  );
  assert.deepEqual([...restored.media[src]], [...bytes]);
  const mapped = mapThemeAssets(theme, (p) => (p === src ? "changed" : p));
  assert.equal(mapped.studio.library.bindings["prop:console"].src, "changed");
  assert.equal(mapped.studio.library.items[0].src, "changed");
  const classic = await readProject([writeProject(restored, scenes, true)]);
  assert.equal(classic.game.theme.studio, undefined);
  assert.equal(classic.media[src], undefined);
  const files = unzipSync(zip);
  files["assets" + src][files["assets" + src].length - 1] ^= 1;
  await assert.rejects(readProject([zipSync(files)]), /checksum/);
  delete restored.media[src];
  assert.throws(() => writeProject(restored, scenes), /Missing/);
});
test("Players only receive model bindings for discovered artifacts and available challenges", () => {
  const theme = demo().game.theme;
  theme.studio.library = library;
  assert.equal(publicTheme(theme).studio.library, undefined);
  const visible = (found, challenges) =>
    visibleDesigns(library.bindings, [], [{ id: "secret", invisible: true }], challenges, found);
  assert.deepEqual(visible([], []), {});
  assert.deepEqual(visible(["secret"], [{ id: "station-2" }]), {
    "artifact:secret": fit,
    "challenge:station-2": fit,
  });
});
test("AI blueprints accept only validated shapes and never forward provider scripts", async () => {
  const config = { provider: "openai", url: "http://localhost:1234/v1", model: "test" };
  const request = { instruction: "Make this brass", current: blueprints["Archive vault"] };
  const response = (parts) => async (_, opts) => {
    const data = JSON.parse(JSON.parse(opts.body).messages[1].content);
    assert.deepEqual(data, { ...request, current: partsSchema.parse(request.current) });
    return { choices: [{ message: { content: JSON.stringify(parts) } }] };
  };
  for (const parts of Object.values(blueprints)) {
    assert.deepEqual(
      await planModel(request, config, undefined, response(parts)),
      partsSchema.parse(parts),
    );
  }
  await assert.rejects(
    planModel(request, config, undefined, response([{ ...request.current[0], code: "script" }])),
    /invalid model/,
  );
  await assert.rejects(blenderAction({ action: "selection", port: 0 }, {}));
  await assert.rejects(blenderAction({ action: "build", parts: [], code: "script" }, {}));
});
if (process.env.STUDIO_TEST_BLENDER)
  test("Native Blender builds all starter GLBs", async () => {
    for (const parts of Object.values(blueprints)) {
      const glb = await blenderAction({ action: "build", parts }, process.env);
      assert.ok(inspectGLB(glb).triangles > 100);
    }
  });
