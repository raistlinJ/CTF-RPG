import test from "node:test";
import assert from "node:assert/strict";
import { chatLinks, projectedChatPath } from "../lib/chat-links.mjs";

const alice = { username: "alice", team: "blue" };
const bob = { username: "bob", team: "blue" };
const eva = { username: "eva", team: "gold" };

test("team, directed and nearby paths only connect visible endpoints", () => {
  const team = { id: "one", sender: "alice", toTeam: { id: "blue" }, outgoing: true, expiresAt: 5000 };
  const self = { ...alice, speech: { id: 2, text: "hello", targets: ["eva"], expiresAt: 8000 } };
  const direct = { ...team, id: "two", toUser: "eva", toTeam: { id: "gold" }, emoji: "👋" };
  const links = chatLinks([bob, eva], self, [team, direct]);
  assert.deepEqual(links.map(l => [l.from, l.to, l.lane]), [["", "bob", 0], ["", "eva", 0], ["", "eva", 1]]);
  assert.equal(links[1].emoji, "👋");
  assert.equal(links[2].expiresAt, 5000);
  assert.deepEqual(chatLinks([], self, [team, direct]), []);
  assert.deepEqual(chatLinks([alice], eva, [{ ...team, outgoing: false }]), []);
  assert.equal(chatLinks([alice], bob, [{ ...team, outgoing: false }])[0].from, "alice");
});

test("public reactions and nearby speech draw routes, dances and typing do not", () => {
  const players = [{ ...bob, typingAt: 10, emote: { emoji: "🕺" } },
    { ...eva, speech: { id: 5, text: "hi", expiresAt: 8000 } }];
  const links = chatLinks(players, { ...alice, emote: { emoji: "👍", expiresAt: 5000 } }, []);
  assert.deepEqual(links.map(l => [l.from, l.to]), [["", "bob"], ["eva", ""], ["", "eva"]]);
});

test("projection follows camera coordinates and hides offscreen endpoints", () => {
  const a = { x: 0.2, chestY: 0.5 }, b = { x: 0.8, chestY: 0.65 };
  assert.equal(projectedChatPath(a, undefined, 500, 400, 0), "");
  assert.match(projectedChatPath(a, b, 500, 400, 0), /^M100 200 Q.+ 400 260$/);
  assert.match(projectedChatPath(a, a, 500, 400, 0), /^M100 200 C/);
  assert.notEqual(projectedChatPath(a, b, 500, 400, 1), projectedChatPath(a, b, 500, 400, 0));
});

test("NPC deliveries reach only the addressed character, even with a namesake player nearby", () => {
  for (const matched of [false, true]) {
    const event = { id: "wave", entity: { id: "bob" }, reaction: { matched, emoji: "👋" }, expiresAt: matched ? 5000 : 2000 };
    const links = chatLinks([bob, eva], alice, [], event);
    assert.equal(links.length, 1);
    assert.deepEqual([links[0].from, links[0].to, links[0].emoji, links[0].expiresAt],
      ["", "npc:bob", "👋", event.expiresAt]);
    assert.deepEqual(chatLinks([], alice, [], event), links);
    assert.deepEqual(chatLinks([bob], alice, [], null), []);
    const simultaneous = chatLinks([bob], { ...alice, emote: { emoji: "👍", expiresAt: 4000 } }, [], event);
    assert.deepEqual(simultaneous.map(link => [link.to, link.lane]), [["npc:bob", 0], ["bob", 0]]);
  }
});

test("an NPC directly ahead gets a visible arc beside the overlapping silhouettes", () => {
  const start = { x: 0.5, chestY: 0.6 }, end = { x: 0.5, chestY: 0.5 };
  assert.match(projectedChatPath(start, end, 400, 700, 0, true), /^M200 420 C104 420 104 350 200 350$/);
  assert.equal(projectedChatPath(start, undefined, 400, 700, 0, true), "");
});
