import test from "node:test";
import assert from "node:assert/strict";
import { addNearbyMessages, inEarshot, NEARBY_HISTORY_LIMIT, receiveSpeech, speechText } from "../lib/nearby-chat.mjs";

test("nearby range follows continuous movement along both axes", () => {
  const here = { x: 8, y: 8, offsetX: 100 };
  assert.equal(inEarshot(here, { x: 11, y: 12, offsetX: 100 }), true);
  assert.equal(inEarshot(here, { x: 11, y: 12, offsetX: 101 }), false);
  assert.equal(inEarshot(here, { x: 12, y: 12 }), false);
});

test("speech is a single line with no direction overrides", () => {
  assert.equal(speechText("   Hello\n  world\u202E! 👋  "), "Hello world ! 👋");
  assert.equal(speechText(null), "");
  assert.equal(speechText("x".repeat(120)).length, 120);
  assert.equal(speechText("x".repeat(121)), "");
});

test("motion and roster polls reuse one deadline until a new message or loss of range", () => {
  const incoming = { id: 811, text: "Hi", remainingMs: 7300 };
  const first = receiveSpeech(undefined, incoming, 1000);
  assert.equal(first.expiresAt, 8300);
  assert.equal(receiveSpeech(first, incoming, 1300), first);
  assert.equal(receiveSpeech(first, undefined, 1500), undefined);
  assert.equal(receiveSpeech(first, { ...incoming, remainingMs: 0 }, 8300), undefined);
  assert.equal(receiveSpeech(first, { ...incoming, id: 812 }, 3000).expiresAt, 10300);
});

test("the nearby feed remembers delivered bubbles once, including simultaneous speakers and self", () => {
  const self = { username: "alice", speech: { id: 15, text: "Hello" } };
  const mate = { username: "bob", teammate: true, speech: { id: 12, text: "Hello" } };
  const peer = { username: "cam", speech: { id: 12, text: "Hi!" } };
  const typing = { username: "dana", typingAt: 14, emote: { emoji: "👍" } };
  const first = addNearbyMessages([], [peer, mate, typing], self);
  assert.deepEqual(first.map(m => [m.kind, m.text]), [
    ["teammate", "Hello"], ["other", "Hi!"], ["self", "Hello"],
  ]);
  assert.equal(addNearbyMessages(first, [], undefined), first);
  assert.equal(addNearbyMessages(first, [mate, peer], self), first);
  const next = addNearbyMessages(first, [
    { ...peer, speech: { id: 18, text: "Hi!" } },
    { username: "teacher", role: "admin", speech: { id: 16, text: "Welcome" } },
  ], self);
  assert.deepEqual(next.map(m => m.id), [12, 12, 15, 16, 18]);
  assert.equal(next[3].kind, "instructor");
  assert.equal(first.length, 3);
});

test("an old active bubble cannot displace newer lines from a full nearby feed", () => {
  const senders = Array.from({ length: NEARBY_HISTORY_LIMIT + 3 }, (_, id) =>
    ({ username: "player" + id, speech: { id, text: "Hi" } }));
  const feed = addNearbyMessages([], senders, undefined);
  assert.equal(feed.length, NEARBY_HISTORY_LIMIT);
  assert.equal(feed[0].id, 3);
  assert.equal(addNearbyMessages(feed, senders, undefined), feed);
});
