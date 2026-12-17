import test from "node:test";
import assert from "node:assert/strict";
import { danceLimbs, dancePose } from "../lib/player-dance.mjs";
import { CHEER_EMOTE, DANCE_EMOTE, DISCO_EMOTE, EMOTE_DURATION_MS, SAD_DURATION_MS, SAD_EMOTE, isAvatarAction, isDanceEmote, isPlayerEmote, isPresenceEmote, victoryDance } from "../lib/player-emotes.mjs";

test("dance is an avatar action without adding a chat reaction or puzzle answer", () => {
  for (const routine of [DANCE_EMOTE, CHEER_EMOTE, DISCO_EMOTE]) {
    assert.ok(isPresenceEmote(routine));
    assert.equal(isPlayerEmote(routine), false);
  }
});

test("the solver spins and teammates get distinct supporting routines", () => {
  const solve = { map: "atrium", x: 8, y: 7, personalSolve: false };
  assert.equal(victoryDance({ ...solve, personalSolve: true }, "player3"), DANCE_EMOTE);
  const teammates = ["player2", "player4", "player5"].map(name => victoryDance(solve, name));
  assert.deepEqual(new Set(teammates), new Set([CHEER_EMOTE, DISCO_EMOTE]));
  assert.equal(victoryDance(solve, "player2"), teammates[0]);
});

test("cheers raise both arms, disco reaches to one side and neither spins", () => {
  const limbs = Array.from({ length: 4 }, () => ({ rotation: {} }));
  const cheer = dancePose(4750, false, CHEER_EMOTE);
  const disco = dancePose(4750, false, DISCO_EMOTE);
  danceLimbs(limbs, cheer);
  assert.ok(cheer.y > 0.15 && limbs[1].rotation.z < -2 && limbs[3].rotation.z > 2);
  danceLimbs(limbs, disco);
  assert.ok(disco.x > 0.1 && Math.abs(limbs[1].rotation.z) < 1 && limbs[3].rotation.z > 2);
  for (const routine of [CHEER_EMOTE, DISCO_EMOTE]) {
    assert.equal(dancePose(0, false, routine), null);
    for (let ms = 1; ms <= EMOTE_DURATION_MS; ms += 10) {
      assert.ok(Math.abs(dancePose(ms, false, routine).turn) < 1);
      const reduced = dancePose(ms, true, routine);
      assert.ok(Math.abs(reduced.turn) <= 0.08 && reduced.y <= 0.015);
    }
  }
});

test("the dance eases in from rest, turns once and ends on the original heading", () => {
  const start = dancePose(EMOTE_DURATION_MS);
  assert.equal(start.blend, 0);
  assert.equal(start.turn, 0);
  assert.ok(Math.abs(dancePose(2500).turn - Math.PI) < 1e-6);
  const last = dancePose(1);
  assert.ok(Math.abs(last.turn - 2 * Math.PI) < 0.001);
  assert.ok(Math.hypot(last.x, last.y) < 0.001);
  assert.equal(dancePose(0), null);
  assert.equal(dancePose(-500), null);
  for (let ms = 1; ms <= EMOTE_DURATION_MS; ms += 10) {
    const reduced = dancePose(ms, true);
    assert.ok(Math.abs(reduced.turn) <= 0.08 && reduced.y <= 0.015);
  }
});

test("alternating steps lift the opposite arm, independent of frame rate", () => {
  const limbs = Array.from({ length: 4 }, () => ({ rotation: {} }));
  for (const [remaining, leg, arm] of [[4750, 2, 1], [4250, 0, 3]]) {
    danceLimbs(limbs, dancePose(remaining));
    assert.ok(limbs[leg].rotation.x < -0.7);
    assert.ok(Math.abs(limbs[arm].rotation.z) > 2);
    assert.ok(Math.abs(limbs[4 - arm].rotation.z) < 1);
  }
});

test("a missed answer briefly slumps and shakes the head without a dance or chat reaction", () => {
  assert.ok(isAvatarAction(SAD_EMOTE) && isPresenceEmote(SAD_EMOTE));
  assert.equal(isDanceEmote(SAD_EMOTE), false);
  assert.equal(isPlayerEmote(SAD_EMOTE), false);
  const sample = (elapsed, reduced = false) => dancePose(SAD_DURATION_MS - elapsed, reduced, SAD_EMOTE);
  assert.equal(sample(0).slump, 0);
  const low = sample(400);
  assert.ok(low.slump > 0.9 && low.shake > 0.9 && sample(740).shake < -0.9);
  assert.equal(low.turn, 0);
  const limbs = Array.from({ length: 4 }, () => ({ rotation: {} }));
  danceLimbs(limbs, low);
  assert.equal(limbs[0].rotation.x, 0);
  assert.equal(limbs[2].rotation.x, 0);
  assert.ok(limbs[1].rotation.x < 0 && limbs[3].rotation.x < 0);
  assert.equal(sample(400, true).shake, 0);
  assert.ok(sample(400, true).slump < 0.25);
  assert.ok(sample(SAD_DURATION_MS - 1).slump < 0.001);
  assert.equal(sample(SAD_DURATION_MS), null);
});
