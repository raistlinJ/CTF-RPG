import { test } from "node:test";
import assert from "node:assert/strict";
import { nearbyInteractions } from "../lib/nearby-interactions.mjs";

const map = "atrium";
const base = { map, pos: { x: 4, y: 5 }, entities: [], challenges: [], solved: [] };
const mara = { map, id: "guide", name: "Mara", location: { x: 3, y: 5 } };
const terminal = { map, id: "terminal", object: "Terminal", location: { x: 5, y: 6 } };

test("nearby characters and objects are individually addressable even with the same id", () => {
  const { prompts } = nearbyInteractions({
    ...base, entities: [mara], challenges: [terminal, { ...terminal, id: mara.id, object: "Log" }],
  });
  assert.deepEqual(prompts.map(p => [p.key, p.label]), [
    ["character:guide", "Talk to Mara"], ["challenge:terminal", "Inspect Terminal"], ["challenge:guide", "Inspect Log"],
  ]);
});

test("moving away, changing maps and solving remove interactive targets", () => {
  const state = { ...base, entities: [mara], challenges: [terminal] };
  for (const update of [{ map: "garden" }, { pos: { x: 4, y: 4 } }]) {
    assert.deepEqual(nearbyInteractions({ ...state, ...update }).options, []);
  }
  const { prompts } = nearbyInteractions({ ...state, solved: ["terminal"] });
  assert.deepEqual(prompts.map(p => p.key), ["character:guide"]);
});

test("reach uses the nearest tile of a large character or boss", () => {
  const state = {
    ...base, entities: [{ ...mara, size: 3, location: { x: 1, y: 3 } }],
    challenges: [{ ...terminal, icon: "boss", iconSize: 2, location: { x: 3, y: 2 } }],
  };
  assert.equal(nearbyInteractions(state).prompts.length, 2);
  assert.deepEqual(nearbyInteractions({ ...state, pos: { x: 4, y: 6 } }).prompts, []);
});

test("a hidden artifact underfoot is searchable without changing visible prompts", () => {
  const chip = { ...mara, id: "chip", name: "Chip", invisible: true, location: base.pos };
  const state = { ...base, entities: [chip], challenges: [terminal] };
  const { options, prompts } = nearbyInteractions(state);
  assert.deepEqual(options.map(p => p.key), ["artifact:chip", "challenge:terminal"]);
  assert.deepEqual(prompts, nearbyInteractions({ ...state, entities: [] }).prompts);
  assert.deepEqual(nearbyInteractions({ ...state, pos: { x: 3, y: 5 } }).options, []);
  const discovered = nearbyInteractions({ ...state, designs: { "artifact:chip": {} } });
  assert.equal(discovered.prompts[0].label, "Inspect Chip");
});

test("only adjacent locked routes show requirements and a one-step direction", () => {
  const transitionAt = (room, x, y) => {
    assert.equal(room, map);
    if (x === 4 && y === 4) return { id: "lab", lock: { type: "key", color: "blue" } };
    if (x === 5 && y === 5) return { id: "gate", lock: { type: "phrase", phrase: "secret" } };
    return { id: "exit" };
  };
  const { prompts } = nearbyInteractions({ ...base, transitionAt });
  assert.deepEqual(prompts.map(p => [p.key, p.label, p.direction]), [
    ["door:lab", "Requires a blue key", { dx: 0, dy: -1 }],
    ["door:gate", "Requires an incantation", { dx: 1, dy: 0 }],
  ]);
  assert.ok(!JSON.stringify(prompts).includes("secret"));
  assert.deepEqual(nearbyInteractions({ ...base, transitionAt, unlocked: ["lab", "gate"] }).prompts, []);
});
