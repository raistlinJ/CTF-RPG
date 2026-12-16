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
