import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "../lib/world-data.mjs";
import { roomPortals } from "../lib/room-portals.mjs";

test("portal labels follow edited destinations, locks and actual return history", () => {
  const engine = createWorld({
    startMap: "yard",
    maps: ["yard", "office", "tower"].map(id => ({ id, name: id, spawn: { x: 2, y: 3 } })),
    buildings: [{ id: "office", door: { x: 3, y: 4 } }],
    portalOverrides: [{ id: "entrance-office", to: "tower" }],
    transports: ["yard", "tower"].map(map => ({
      id: map + "-gate", map, location: { x: 1, y: 2 }, to: "office", lock: { type: "key", color: "gold" },
    })),
  });
  const [door, gate] = roomPortals(engine, "yard");
  assert.equal(door.to, "tower");
  assert.equal(gate.to, "office");
  assert.ok(gate.lock);
  assert.deepEqual(roomPortals(engine, "office"), []);
  const travel = [{ from: "yard", to: "tower" }, { from: "tower", to: "office" }];
  const [back] = roomPortals(engine, "office", travel);
  assert.ok(back.returning);
  assert.equal(back.to, "tower");
  assert.deepEqual(back.location, engine.mapInfo("office").spawn);
  assert.equal(roomPortals(engine, "tower", travel).length, 1);
});
