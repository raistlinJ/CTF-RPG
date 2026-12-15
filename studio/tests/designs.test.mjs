import test from "node:test";
import assert from "node:assert/strict";
import {
  designsSchema,
  personPresets,
  objectFields,
  objectPreset,
  visibleDesigns,
} from "../../lib/asset-design.mjs";
import { modelKit } from "../../lib/asset-model.mjs";
import { publicTheme } from "../../lib/inventory-data.mjs";
import { demo } from "../src/demo.mjs";
import { compile, readProject, writeProject } from "../src/project.mjs";
import { designBrief, designTargets, groupsFor, validateLooks } from "../src/designs.mjs";
import { designWithAI } from "../providers.mjs";

test("Designs remain separate from gameplay and legacy exports", async () => {
  const project = demo(),
    { game } = project;
  const targets = designTargets(game, compile(game).maps);
  const designs = Object.fromEntries(targets.map((t) => [t.key, t.suggestion]));
  const scenes = game.theme.studio.scenes;
  const copy = await readProject([writeProject(project, scenes, false, designs)]);
  assert.deepEqual(copy.game.theme.studio.designs, designs);
  assert.deepEqual(copy.game.challenges, game.challenges);
  assert.deepEqual(copy.game.theme.world, game.theme.world);
  assert.ok(!publicTheme(copy.game.theme).studio.designs);
  const classic = await readProject([writeProject(copy, scenes, true)]);
  assert.equal(classic.game.theme.studio, undefined);
  assert.throws(() => designsSchema.parse({ "player:web": objectPreset("drive") }));
  assert.throws(() => designsSchema.parse({ "boss:one": { ...objectPreset("guardian"), x: 3 } }));
});

test("Only eligible designs are exposed, including hidden artifacts after activation", () => {
  const { game } = demo();
  const designs = Object.fromEntries(
    designTargets(game, compile(game).maps).map((t) => [t.key, t.suggestion]),
  );
  const visible = (activated) =>
    visibleDesigns(
      designs,
      game.theme.characters,
      game.theme.world.entities.slice(0, 2),
      game.challenges.slice(0, 1),
      activated,
    );
  assert.ok(visible([])["player:web"]);
  assert.ok(visible([])["character:guide"]);
  assert.ok(visible([])["challenge:station-0"]);
  assert.ok(!visible([])["challenge:station-1"]);
  assert.ok(!visible([])["character:keeper"]);
  assert.ok(!visible([])["artifact:chip"]);
  assert.equal(visible(["chip"])["artifact:chip"].model, "chip");
});

test("AI styles use generic categories, with strict validation and corrective retry", async () => {
  const { game } = demo();
  const groups = groupsFor(designTargets(game, compile(game).maps));
  const items = groups.slice(0, 6).map(({ kind, current }) => ({ kind, current }));
  const input = { instruction: "Warm colors", items };
  assert.throws(() => designBrief.parse({ ...input, flags: ["private"] }));
  assert.throws(() => validateLooks({ looks: [] }, items));
  const looks = items.map((i) => i.current);
  assert.throws(() =>
    validateLooks({ looks: [{ ...looks[0], script: "x" }, ...looks.slice(1)] }, items),
  );
  let calls = 0;
  const response = await designWithAI(
    input,
    { provider: "claude", url: "https://example.invalid/v1", model: "mock" },
    undefined,
    async (url, opts) => {
      assert.match(url, /messages$/);
      for (const s of [
        "Memory search",
        "Mara",
        "Reactor Hall",
        "station-0",
        "Welcome to Helix",
        "ORBIT",
      ])
        assert.ok(!opts.body.includes(s));
      return { content: [{ type: "text", text: ++calls === 1 ? "{}" : JSON.stringify({ looks }) }] };
    },
  );
  assert.equal(calls, 2);
  assert.deepEqual(response, { looks });
});

test("All preset models have valid animated geometry and clean up after use", () => {
  const kit = modelKit();
  for (const look of [...Object.values(personPresets), ...objectFields.model.map(objectPreset)]) {
    const model = kit.make(look);
    model.pose(1.53, 0.8);
    model.group.updateMatrixWorld(true);
    let pieces = 0;
    model.group.traverse((obj) => {
      if (obj.isInstancedMesh) {
        pieces += obj.count;
        assert.ok(obj.instanceMatrix.array.every(Number.isFinite));
      }
      assert.ok(obj.matrixWorld.elements.every(Number.isFinite));
    });
    assert.ok(pieces >= 3);
    model.dispose();
  }
  kit.dispose();
});
