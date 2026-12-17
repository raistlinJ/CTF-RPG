import test from "node:test";
import assert from "node:assert/strict";
import { placePlayerLabels } from "../lib/player-labels.mjs";

const label = (username, x, y, distance = 5) => ({username, x, y, distance, width: 100, height: 40});

test("nearby teammates fit side by side when their labels barely intersect", () => {
  const [a, b] = placePlayerLabels([label("alice", 90, 105), label("bob", 175, 105)], 320);
  assert.equal(a.top, b.top);
  assert.equal(b.left, a.right + 5);
});

test("floating labels stay above the player, including at both screen edges", () => {
  const labels = placePlayerLabels([label("alice", 2, 100), label("bob", 319, 110)], 320);
  assert.equal(labels.find(p => p.username === "alice").left, 5);
  assert.equal(labels.find(p => p.username === "bob").right, 315);
  assert.equal(labels.find(p => p.username === "alice").bottom, 90);
});

test("players sharing a tile have stable, non-overlapping names regardless of roster order", () => {
  const players = [label("alice", 50, 240), label("cam", 50, 240), label("bob", 50, 240, 2)];
  const placed = placePlayerLabels(players, 800);
  assert.equal(placed.length, 3);
  assert.equal(placed[0].username, "bob");
  assert.deepEqual(placed, placePlayerLabels(players.reverse(), 800));
  assert.ok(placed.slice(1).every((p, i) => p.bottom < placed[i].top));
});

test("crowded spawn labels have bounded stacking and do not overflow the top edge", () => {
  const crowd = Array.from({length: 40}, (_, i) => label(String(i), 100, 500, i));
  assert.equal(placePlayerLabels(crowd, 500).length, 4);
  assert.equal(placePlayerLabels([label("cam", 50, 12)], 500).length, 0);
});

test("incoming speech gets space before nearby names and stays on screen", () => {
  const crowd = Array.from({length: 10}, (_, i) => label(String(i), 120, 100, i));
  const speaker = { ...label("distant", 120, 85, 12), width: 200, height: 96, speaking: true };
  const [first] = placePlayerLabels([...crowd, speaker], 320);
  assert.equal(first.username, "distant");
  assert.ok(first.top > 0);
});

test("portal destinations yield to nearby players and avoid the minimap", () => {
  const portal = label("portal:gate", 240, 132, 1);
  const controls = [{ left: 270, top: 40, right: 350, bottom: 235 }];
  const [tag] = placePlayerLabels([portal], 360, controls);
  assert.equal(tag.right, 265);
  assert.equal(placePlayerLabels([{ ...portal, x: 310 }], 360, controls).length, 0);
  const [first] = placePlayerLabels([portal, label("alex", 240, 132, 6)], 360);
  assert.equal(first.username, "alex");
});
