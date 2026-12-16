import test from "node:test";
import assert from "node:assert/strict";
import { inEarshot, receiveSpeech, speechText } from "../lib/nearby-chat.mjs";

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
