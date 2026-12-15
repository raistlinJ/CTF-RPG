import test from "node:test";
import assert from "node:assert/strict";
import { demo } from "../src/demo.mjs";
import { compile, writeProject, readProject } from "../src/project.mjs";
import {
  newRun,
  completeChallenge,
  visitEntity,
  previewMap,
  previewInventory,
  acceptsLock,
} from "../src/walkthrough.mjs";

test("Solves grant reusable rewards once and leave the game and export untouched", async () => {
  const project = demo();
  const { game } = project;
  const before = structuredClone(game);
  const room = compile(game).maps[1];
  const challenge = room.challenges[0];
  const lock = room.doors[0].lock;
  const empty = newRun();
  assert.equal(acceptsLock(lock, previewInventory(game, empty), "blue"), false);
  const run = completeChallenge(empty, challenge);
  const items = previewInventory(game, run);
  assert.equal(completeChallenge(run, challenge), run);
  assert.equal(items.solves, 1);
  assert.deepEqual(items.keys, ["blue"]);
  assert.equal(acceptsLock(lock, items, "blue"), true);
  assert.equal(acceptsLock({ type: "key", color: "red" }, items, "blue"), false);
  assert.equal(previewInventory(game, { ...run, unlocked: [room.doors[0].id] }).count, 1);
  const preview = previewMap(room, run.milestones);
  assert.equal(preview.challenges[0].solved, true);
  assert.ok(!preview.anchors.some((a) => a.kind === "challenge"));
  assert.equal(previewInventory(game, empty).count, 0);
  assert.deepEqual(game, before);
  const reopened = await readProject([writeProject(project, game.theme.studio.scenes)]);
  assert.deepEqual(reopened.game, before);
});

test("Organizer rewards are reversible, omit hidden rewards and never simulate solves", () => {
  const { game } = demo();
  game.challenges[0].rewards = { keys: ["blue", "red"], incantations: ["Open sesame"] };
  game.challenges[1].rewards = { keys: ["red"], incantations: ["OPEN   SESAME"] };
  game.challenges[2].visibility = "hidden";
  game.challenges[2].rewards = { keys: ["gold"], incantations: ["Secret"] };
  const run = newRun();
  const all = previewInventory(game, { ...run, allRewards: true });
  assert.deepEqual(all.keys, ["blue", "red"]);
  assert.equal(all.incantations.length, 1);
  assert.equal(all.count, 3);
  assert.equal(all.solves, 0);
  assert.equal(completeChallenge(run, game.challenges[2]), run);
  const lock = { type: "incantation", phrase: "Open sesame" };
  assert.equal(acceptsLock(lock, all, "incorrect"), false);
  assert.equal(acceptsLock(lock, previewInventory(game, run), "  open    SESAME  "), true);
  assert.equal(previewInventory(game, run).count, 0);
});

test("Dialogue choices and artifact discoveries gate later challenges and survive room changes", () => {
  const { game } = demo();
  const [first, second] = game.challenges;
  const [guide, chip] = game.theme.world.entities;
  guide.dependsOn = [first.id];
  chip.dependsOn = ["npe:guide:yes"];
  second.dependsOn = ["npe:chip"];
  guide.nodes = [
    {
      id: "intro",
      choices: [
        { id: "y", to: "yes" },
        { id: "n", to: "no" },
      ],
    },
    { id: "yes", choices: [] },
    { id: "no", choices: [] },
  ];
  const room = compile(game).maps[0];
  const visible = (state) => previewMap(room, state.milestones);
  const empty = newRun();
  assert.equal(completeChallenge(empty, second), empty);
  assert.equal(visitEntity(empty, guide, guide.nodes[1]), empty);
  assert.equal(visible(empty).entities.length, 0);
  let state = completeChallenge(empty, first);
  state = visitEntity(state, guide, guide.nodes[2]);
  assert.equal(visible(state).entities.length, 1);
  state = visitEntity(state, guide, guide.nodes[1]);
  assert.equal(visible(state).entities.length, 2);
  assert.ok(!visible(state).challenges.some((c) => c.id === second.id));
  state = visitEntity(state, chip, chip.nodes[0]);
  assert.ok(visible(state).challenges.some((c) => c.id === second.id));
  assert.deepEqual(previewInventory(game, state).artifacts, [chip]);
  assert.equal(visitEntity(state, chip, chip.nodes[0]), state);
  assert.equal(previewInventory(game, newRun()).count, 0);
});
