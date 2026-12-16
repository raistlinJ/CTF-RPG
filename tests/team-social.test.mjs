import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  cpSync,
  mkdtempSync,
  writeFileSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createApi } from "../server/api.mjs";
import { parseGame, parseChallenges } from "../lib/config-schema.mjs";
import { createSQLiteAdapter, initializeSchema } from "../server/sqlite.mjs";
import { createSnapshot, validateSnapshot } from "../server/backup.mjs";
function setup() {
  const sqlite = new DatabaseSync(":memory:");
  initializeSchema(sqlite);
  const config = parseGame(
      "characters:\n - id: web\n   name: Web\naccounts:\n allowRegistration: true\n users:\n  - username: teacher\n    role: admin\n    password: teacher-password",
    ),
    db = createSQLiteAdapter(sqlite),
    challenges = parseChallenges(
      readFileSync("content/challenges.yaml", "utf8"),
    ),
    api = createApi({ db, config, challenges });
  function client() {
    let cookie = "";
    return async (path, body, method = body ? "POST" : "GET") => {
      const r = await api(
        new Request("https://quest.test" + path, {
          method,
          headers: {
            Origin: "https://quest.test",
            Cookie: cookie,
            "Content-Type": "application/json",
          },
          body: body ? JSON.stringify(body) : undefined,
        }),
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      return { status: r.status, data: await r.json() };
    };
  }
  return { sqlite, db, config, challenges, client };
}
async function prepare(s) {
  const admin = s.client(),
    a = s.client(),
    mate = s.client(),
    b = s.client(),
    outsider = s.client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  for (const [f, n] of [
    [a, "alice"],
    [mate, "annika"],
    [b, "bobby"],
    [outsider, "carol"],
  ])
    await f("/api/auth", {
      mode: "register",
      username: n,
      password: "student-password",
      hero: "web",
    });
  const ta = (
      await a("/api/teams", {
        mode: "create",
        name: "Team Alpha",
        password: "team-password",
      })
    ).data.team,
    tb = (
      await b("/api/teams", {
        mode: "create",
        name: "Team Beta",
        password: "team-password",
      })
    ).data.team;
  await mate("/api/teams", {
    mode: "join",
    id: ta.id,
    password: "team-password",
  });
  await outsider("/api/teams", {
    mode: "create",
    name: "Team Other",
    password: "team-password",
  });
  return { admin, a, mate, b, outsider, ta, tb };
}
test("team cards aggregate net scores; each admin switch is enforced in student APIs with stale-save protection", async () => {
  const s = setup();
  try {
    const { admin, a, mate, ta, tb } = await prepare(s);
    await a("/api/game", { id: "lantern", answer: "24" });
    assert.equal((await a("/api/game", { id: "bell", action: "hint", hintId: "sequence" })).status, 200);
    await mate("/api/game", { id: "lantern", answer: "24" });
    let cards = await a("/api/team-social");
    assert.equal(cards.status, 200);
    assert.equal(cards.data.teams.find((t) => t.id === ta.id).score, 85);
    assert.equal(cards.data.teams.find((t) => t.id === tb.id).score, 0);
    assert.equal((await a("/api/admin/team-social")).status, 403);
    assert.equal((await s.client()("/api/team-social")).status, 401);
    let settings = (await admin("/api/admin/team-social")).data;
    settings = (
      await admin("/api/admin/team-social", {
        ...settings,
        names: false,
        scores: false,
        messaging: false,
        everyone: { names: false, scores: false, messaging: false },
      })
    ).data;
    assert.equal(
      (
        await admin("/api/admin/team-social", {
          names: true,
          scores: true,
          messaging: true,
          revision: 0,
        })
      ).status,
      409,
    );
    cards = await a("/api/team-social");
    assert.ok(!JSON.stringify(cards.data).includes("Team Alpha"));
    assert.ok(cards.data.teams.every((t) => !("name" in t) && !("score" in t)));
    assert.ok(
      !JSON.stringify((await a("/api/teams")).data).includes("Team Alpha"),
    );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: tb.id,
          text: "disabled",
        })
      ).status,
      403,
    );
    settings = (
      await admin("/api/admin/team-social", {
        ...settings,
        messaging: true,
        everyone: { ...settings.everyone, messaging: true },
      })
    ).data;
    assert.equal(settings.names, false);
    assert.equal(settings.scores, false);
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: tb.id,
          text: "hello",
        })
      ).status,
      200,
    );
    const data = (await a("/api/team-social?team=" + tb.id)).data;
    assert.equal(data.messages.length, 1);
    assert.ok(!JSON.stringify(data).includes("Team Alpha"));
    assert.ok(!("score" in data.team));
  } finally {
    s.sqlite.close();
  }
});
test("team messages deliver to all members, isolate other conversations, deduplicate retries, throttle, and restore with settings", async () => {
  const s = setup();
  let folder;
  try {
    const { admin, a, mate, b, outsider, ta, tb } = await prepare(s);
    const msg = {
      id: crypto.randomUUID(),
      team: tb.id,
      text: "hello\nworld <script>alert(1)</script>",
    };
    assert.equal((await a("/api/team-social", msg)).status, 200);
    assert.equal((await a("/api/team-social", msg)).status, 200);
    assert.equal(
      s.sqlite.prepare("SELECT COUNT(*) n FROM team_messages").get().n,
      1,
    );
    assert.equal(
      (await mate("/api/team-social?team=" + tb.id)).data.messages[0].text,
      msg.text,
    );
    assert.equal(
      (await b("/api/team-social?team=" + tb.id)).data.messages[0].text,
      msg.text,
    );
    assert.equal(
      (await outsider("/api/team-social?team=" + ta.id)).data.messages.length,
      0,
    );
    assert.ok((await b("/api/team-social")).data.latestMessageAt > 0);
    assert.equal(
      (
        await b("/api/team-social", {
          id: crypto.randomUUID(),
          team: ta.id,
          text: "reply",
        })
      ).status,
      200,
    );
    assert.equal(
      (await a("/api/team-social?team=" + ta.id)).data.messages.length,
      2,
    );
    for (let i = 0; i < 4; i++)
      assert.equal(
        (
          await a("/api/team-social", {
            id: crypto.randomUUID(),
            team: tb.id,
            text: "message " + i,
          })
        ).status,
        200,
      );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: tb.id,
          text: "too many",
        })
      ).status,
      429,
    );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: "missing",
          text: "hello",
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: tb.id,
          text: "x".repeat(1001),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await admin("/api/team-social", {
          id: crypto.randomUUID(),
          team: ta.id,
          text: "Instructor note",
        })
      ).status,
      200,
    );
    assert.ok(
      (await a("/api/team-social?team=" + ta.id)).data.messages.some(
        m => m.sender === "Instructor" && m.text === "Instructor note",
      ),
    );
    let features = (await admin("/api/admin/team-social")).data;
    await admin("/api/admin/team-social", {
      ...features,
      messaging: false,
      everyone: { ...features.everyone, messaging: false },
    });
    assert.deepEqual(
      (await a("/api/team-social?team=" + tb.id)).data.messages,
      [],
    );
    const snap = await createSnapshot({
      db: s.db,
      config: s.config,
      challenges: s.challenges,
    });
    assert.equal(snap.teamFeatures.messaging, false);
    assert.equal(snap.teamFeatures.everyone.messaging, false);
    assert.equal(snap.teamMessages.length, 7);
    assert.throws(() =>
      validateSnapshot({
        ...snap,
        teamMessages: [{ ...snap.teamMessages[0], recipient_team: "missing" }],
      }),
    );
    const old = structuredClone(snap);
    delete old.teamMessages;
    delete old.teamFeatures;
    assert.deepEqual(validateSnapshot(old).teamMessages, []);
    folder = mkdtempSync(resolve(tmpdir(), "team-social-"));
    cpSync("server", resolve(folder, "server"), { recursive: true });
    cpSync("lib", resolve(folder, "lib"), { recursive: true });
    symlinkSync(
      resolve("node_modules"),
      resolve(folder, "node_modules"),
      "dir",
    );
    const file = resolve(folder, "backup.json"),
      dbpath = resolve(folder, "restored.sqlite");
    writeFileSync(file, JSON.stringify(snap));
    const restored = spawnSync(
      process.execPath,
      [resolve(folder, "server/restore.mjs"), file],
      { env: { ...process.env, DATABASE_PATH: dbpath }, encoding: "utf8" },
    );
    assert.equal(restored.status, 0, restored.stderr);
    const sql = new DatabaseSync(dbpath);
    assert.equal(
      sql.prepare("SELECT COUNT(*) n FROM team_messages").get().n,
      7,
    );
    assert.equal(
      sql.prepare("SELECT messaging FROM team_social_settings").get().messaging,
      0,
    );
    assert.equal(
      sql.prepare("SELECT everyone_messaging FROM team_social_settings").get()
        .everyone_messaging,
      0,
    );
    sql.close();
    assert.equal(
      (await admin("/api/admin/teams", { id: tb.id }, "DELETE")).status,
      200,
    );
    assert.equal(
      s.sqlite
        .prepare(
          "SELECT COUNT(*) n FROM team_messages WHERE recipient_team=? OR sender_team=?",
        )
        .get(tb.id, tb.id).n,
      0,
    );
    assert.equal((await a("/api/team-social?team=" + tb.id)).status, 404);
  } finally {
    s.sqlite.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
});

test("All players uses independent other-team permissions, including inbox history, metadata and message writes", async () => {
  const s = setup();
  try {
    const { admin, a, mate, b, ta, tb } = await prepare(s);
    await admin("/api/admin/presence", { visibility: "all", revision: 0 });
    await a("/api/team-social", {
      id: crypto.randomUUID(),
      team: ta.id,
      text: "internal hello",
    });
    await b("/api/team-social", {
      id: crypto.randomUUID(),
      team: ta.id,
      text: "cross-team hello",
    });
    const first = (await admin("/api/admin/team-social")).data;
    let flags = (
      await admin("/api/admin/team-social", {
        ...first,
        everyone: { names: false, scores: false, messaging: false },
      })
    ).data;
    assert.equal(flags.messaging, true);
    assert.equal(flags.everyone.messaging, false);
    const directory = (await a("/api/team-social")).data,
      own = directory.teams.find((t) => t.id === ta.id),
      other = directory.teams.find((t) => t.id === tb.id);
    assert.equal(own.name, "Team Alpha");
    assert.equal(own.score, 0);
    assert.equal(own.canMessage, true);
    assert.equal("name" in other, false);
    assert.equal("score" in other, false);
    assert.equal(other.canMessage, false);
    const others = (await a("/api/team-social?team=" + tb.id)).data;
    assert.equal(others.team.canReadMessages, false);
    assert.deepEqual(others.messages, []);
    const inbox = (await mate("/api/team-social?team=" + ta.id)).data;
    assert.deepEqual(
      inbox.messages.map((m) => m.text),
      ["internal hello"],
    );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: tb.id,
          text: "blocked",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: ta.id,
          text: "still internal",
        })
      ).status,
      200,
    );
    const joinList = (await a("/api/teams")).data;
    assert.equal(joinList.team.name, "Team Alpha");
    assert.ok(!JSON.stringify(joinList).includes("Team Beta"));
    // Seeing another sprite does not grant access to its team's disabled fields.
    await b("/api/presence", { map: "town", x: 18, y: 20, themeRevision: 0 });
    const presence = (
      await a("/api/presence", { map: "town", x: 18, y: 20, themeRevision: 0 })
    ).data;
    assert.ok(presence.players.some((p) => p.team === tb.id));
    assert.equal(presence.teamFeatures.everyone.messaging, false);
    const snapshot = await createSnapshot({
      db: s.db,
      config: s.config,
      challenges: s.challenges,
    });
    assert.equal(snapshot.teamFeatures.messaging, true);
    assert.equal(snapshot.teamFeatures.everyone.messaging, false);
    // The reverse policy allows other teams while hiding internal conversations.
    flags = (
      await admin("/api/admin/team-social", {
        ...flags,
        names: false,
        scores: false,
        messaging: false,
        everyone: { names: true, scores: true, messaging: true },
      })
    ).data;
    const reverse = (await a("/api/team-social")).data;
    assert.equal("name" in reverse.teams.find((t) => t.id === ta.id), false);
    assert.equal(reverse.teams.find((t) => t.id === tb.id).name, "Team Beta");
    assert.equal(reverse.teams.find((t) => t.id === tb.id).score, 0);
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: ta.id,
          text: "blocked internal",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await a("/api/team-social", {
          id: crypto.randomUUID(),
          team: tb.id,
          text: "allowed external",
        })
      ).status,
      200,
    );
    const reverseInbox = (await a("/api/team-social?team=" + ta.id)).data;
    assert.equal(reverseInbox.team.canMessage, false);
    assert.equal(reverseInbox.team.canReadMessages, true);
    assert.ok(reverseInbox.messages.every((m) => !m.text.includes("internal")));
    assert.ok(reverseInbox.messages.some((m) => m.text === "cross-team hello"));
  } finally {
    s.sqlite.close();
  }
});
test("legacy saved controls and legacy YAML retain their behavior for other teams", async () => {
  const s = setup();
  try {
    const { admin } = await prepare(s);
    s.sqlite
      .prepare(
        "INSERT INTO team_social_settings(id,names,scores,messaging,revision) VALUES('active',0,1,0,1)",
      )
      .run();
    const flags = (await admin("/api/admin/team-social")).data;
    assert.deepEqual(flags.everyone, {
      names: false,
      scores: true,
      messaging: false,
    });
    const cfg = parseGame(
      "characters:\n - id: web\n   name: Web\nteams:\n features:\n  names: false\n  scores: true\n  messaging: false",
    );
    assert.equal(cfg.teams.features.everyone, undefined);
    const yaml = parseGame(
      "characters:\n - id: web\n   name: Web\nteams:\n features:\n  messaging: true\n  everyone:\n   messaging: false",
    );
    assert.equal(yaml.teams.features.messaging, true);
    assert.equal(yaml.teams.features.everyone.messaging, false);
  } finally {
    s.sqlite.close();
  }
});

test("lightweight motion keeps the full presence visibility and position checks", async () => {
  const s = setup();
  try {
    const {admin, a, mate, b} = await prepare(s);
    const path = "/api/presence";
    const step = {map: "town", x: 18, y: 20, themeRevision: 0, motionOnly: true};
    assert.equal((await s.client()(path, step)).status, 401);
    assert.equal((await a(path, {...step, x: -1})).status, 400);
    assert.equal((await a(path, {...step, themeRevision: 100})).status, 409);
    await b(path, step);
    await mate(path, step);
    const team = await a(path, step);
    assert.deepEqual(team.data, {positions: [{username: "annika", x: 18, y: 20}]});
    await admin("/api/admin/presence", {visibility: "all", revision: 0});
    const all = await a(path, step);
    assert.deepEqual(all.data.positions.map(p => p.username).sort(), ["annika", "bobby"]);
    const full = await a(path, {...step, motionOnly: false});
    assert.equal(full.data.players.length, 2);
    assert.ok(full.data.gameRevision);
    await mate(path, undefined, "DELETE");
    assert.deepEqual((await a(path, step)).data.positions.map(p => p.username), ["bobby"]);
    await admin("/api/admin/presence", {visibility: "off", revision: 1});
    assert.deepEqual((await a(path, step)).data, {positions: []});
  } finally {
    s.sqlite.close();
  }
});

test("3D labels follow own-team and other-team name policies without publishing names in movement packets", async () => {
  const s = setup();
  try {
    const {admin, a, mate, b} = await prepare(s);
    await admin("/api/admin/presence", {visibility: "all", revision: 0});
    const path = "/api/presence";
    const tile = {map: "town", x: 18, y: 20, themeRevision: 0};
    await mate(path, tile);
    await b(path, tile);
    const roster = async () => (await a(path, {...tile, playerLabels: true})).data.players;
    const names = async () => Object.fromEntries((await roster()).map(p => [p.username, p.teamName]));
    assert.deepEqual(await names(), {annika: "Team Alpha", bobby: "Team Beta"});
    assert.ok((await a(path, tile)).data.players.every(p => !("teamName" in p)));
    const motion = await a(path, {...tile, playerLabels: true, motionOnly: true});
    assert.ok(motion.data.positions.every(p => !("teamName" in p)));
    const settings = (await admin("/api/admin/team-social")).data;
    const restricted = (await admin("/api/admin/team-social", {
      ...settings, everyone: {...settings.everyone, names: false},
    })).data;
    assert.deepEqual(await names(), {annika: "Team Alpha", bobby: undefined});
    await admin("/api/admin/team-social", {...restricted, names: false});
    assert.ok((await roster()).every(p => !("teamName" in p)));
    await admin("/api/admin/presence", {visibility: "team", revision: 1});
    assert.deepEqual((await roster()).map(p => p.username), ["annika"]);
    await admin("/api/admin/presence", {visibility: "off", revision: 2});
    assert.deepEqual(await roster(), []);
  } finally { s.sqlite.close(); }
});

test("HUD separates personal solves from shared points, hint costs and team gifts", async () => {
  const s = setup();
  try {
    const { admin, a, mate, b, ta } = await prepare(s);
    const tile = { map: "town", x: 18, y: 20, themeRevision: 0, playerLabels: true };
    const self = async client => (await client("/api/presence", tile)).data.self;
    assert.equal((await self(a)).teamScore, 0);
    await a("/api/game", { id: "lantern", answer: "24" });
    await mate("/api/game", { id: "bell", action: "hint", hintId: "sequence" });
    assert.equal((await self(mate)).teamScore, 85);
    await admin("/api/admin/teams", {
      action: "gift", awardId: crypto.randomUUID(), id: ta.id, points: 10, comment: "Team bonus",
    });
    const solver = await self(a), peer = await self(mate);
    assert.equal(solver.personalScore, 100);
    assert.equal(peer.personalScore, 0);
    assert.equal(solver.teamScore, 95);
    assert.equal(peer.teamScore, solver.teamScore);
    assert.equal((await self(b)).teamScore, 0);
    assert.equal((await self(admin)).teamScore, undefined);
    const motion = (await a("/api/presence", { ...tile, motionOnly: true })).data;
    assert.equal(motion.self, undefined);
    assert.ok(motion.positions.every(p => !("teamScore" in p || "personalScore" in p)));
    const settings = (await admin("/api/admin/team-social")).data;
    await admin("/api/admin/team-social", { ...settings, scores: false });
    const hidden = await self(a);
    assert.equal(hidden.teamScore, undefined);
    assert.equal(hidden.personalScore, 100);
    assert.equal(hidden.crowned, false);
  } finally { s.sqlite.close(); }
});

test("nearby speech captures the audience at send time and rechecks distance and expiry on both polls", async t => {
  const s = setup();
  t.after(() => s.sqlite.close());
  s.sqlite.exec("DROP TABLE player_speech");
  s.sqlite.exec(readFileSync("drizzle/0038_nearby_speech.sql", "utf8"));
  const { admin, a, mate, b, outsider } = await prepare(s);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await admin("/api/admin/presence", { visibility: "all", revision: 0 });
  const path = "/api/presence";
  const here = { map: "town", x: 18, y: 20, themeRevision: 0, nearbyChat: true };
  const send = { map: "town", themeRevision: 0, say: "  Hi\nthere! " };
  const near = { ...here, x: 13, motionOnly: true };
  const far = { ...near, offsetX: -1 };
  const alice = result => (result.data.positions ?? result.data.players).find(p => p.username === "alice");
  assert.equal((await a(path, send)).status, 409);
  await a(path, here);
  await mate(path, near);
  await b(path, far);
  await outsider(path, { ...here, map: "castle", x: 20, y: 23 });
  assert.equal((await a(path, { ...send, say: "   " })).status, 400);
  assert.equal((await a(path, { ...send, say: "a".repeat(121) })).status, 400);
  assert.equal((await a(path, { ...send, themeRevision: 1 })).status, 409);
  const sent = await a(path, { ...send, x: 13, y: 20, username: "bobby" });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.speech.text, "Hi there!");
  assert.equal((await a(path, send)).status, 429);
  assert.deepEqual(alice(await mate(path, near)).speech, sent.data.speech);
  assert.equal(alice(await mate(path, far)).speech, undefined);
  assert.equal(alice(await b(path, here)).speech, undefined);
  assert.equal(alice(await outsider(path, here)).speech, undefined);
  assert.equal(alice(await mate(path, { ...here, nearbyChat: false })).speech, undefined);
  now += 2000;
  assert.equal(alice(await mate(path, here)).speech.remainingMs, 6000);
  const next = await a(path, { ...send, say: "Next" });
  assert.equal(alice(await b(path, near)).speech.text, "Next");
  assert.notEqual(next.data.speech.id, sent.data.speech.id);
  now += 8000;
  assert.equal(alice(await b(path, near)).speech, undefined);
  assert.equal(alice(await mate(path, here)).speech, undefined);
  await a(path, send);
  await a(path, undefined, "DELETE");
  assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM player_speech").get().n, 0);
});

test("nearby speech respects visibility, messaging scopes, personal mutes and moderator mutes", async t => {
  const s = setup();
  t.after(() => s.sqlite.close());
  const { admin, a, mate, b, outsider, ta } = await prepare(s);
  const path = "/api/presence";
  const here = { map: "town", x: 18, y: 20, themeRevision: 0, nearbyChat: true, motionOnly: true };
  const send = { map: "town", themeRevision: 0, say: "Hi" };
  const hear = async user => (await user(path, here)).data.positions.find(p => p.username === "alice")?.speech?.text;
  await admin("/api/admin/presence", { visibility: "all", revision: 0 });
  for (const user of [a, mate, b, outsider]) await user(path, here);
  await a(path, send);
  assert.equal(await hear(b), "Hi");
  assert.equal((await b("/api/chat-mutes", { action: "set", username: "alice", muted: true, revision: 0 })).status, 200);
  assert.equal(await hear(b), undefined);
  assert.equal(await hear(outsider), "Hi");
  const settings = (await admin("/api/admin/team-social")).data;
  const teamOnly = (await admin("/api/admin/team-social", {
    ...settings, everyone: { ...settings.everyone, messaging: false },
  })).data;
  assert.equal(await hear(outsider), undefined);
  assert.equal(await hear(mate), "Hi");
  s.sqlite.prepare("UPDATE teams SET muted=1 WHERE id=?").run(ta.id);
  assert.equal(await hear(mate), undefined);
  assert.equal((await a(path, send)).status, 403);
  s.sqlite.prepare("UPDATE teams SET muted=0 WHERE id=?").run(ta.id);
  s.sqlite.exec("UPDATE students SET muted=1 WHERE username='alice'");
  assert.equal((await a(path, send)).status, 403);
  s.sqlite.exec("UPDATE students SET muted=0 WHERE username='alice'");
  await admin("/api/admin/team-social", { ...teamOnly, messaging: false });
  assert.equal(await hear(mate), undefined);
  assert.equal((await a(path, send)).status, 403);
  await admin("/api/admin/team-social", { ...settings, revision: 2 });
  await admin("/api/admin/presence", { visibility: "team", revision: 1 });
  assert.equal(await hear(mate), "Hi");
  assert.equal(await hear(outsider), undefined);
  await admin("/api/admin/presence", { visibility: "off", revision: 2 });
  assert.equal((await a(path, send)).status, 403);
  assert.equal(await hear(mate), undefined);
});

test("nearby typing uses both types of 3D poll, expires and clears on cancellation or send", async t => {
  const s = setup();
  t.after(() => s.sqlite.close());
  const { a, mate } = await prepare(s);
  const path = "/api/presence";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const here = { map: "town", x: 18, y: 20, themeRevision: 0, nearbyChat: true };
  const typing = { ...here, motionOnly: true, typing: true };
  const see = async (options = {}) => {
    const { data } = await mate(path, { ...here, motionOnly: true, ...options });
    return (data.positions ?? data.players).find(p => p.username === "alice");
  };
  await a(path, typing);
  assert.deepEqual(await see(), { username: "alice", x: 18, y: 20, typingAt: now });
  assert.equal((await see({ motionOnly: false })).typingAt, now);
  assert.equal((await see({ nearbyChat: false })).typingAt, undefined);
  assert.equal((await see({ x: 13, offsetX: -1 })).typingAt, undefined);
  assert.equal((await see({ x: 13 })).typingAt, now);
  now += 400;
  await a(path, typing);
  assert.equal((await see()).typingAt, now - 400);
  now += 800;
  await a(path, typing);
  assert.equal((await see()).typingAt, now);
  now += 3000;
  assert.equal((await see()).typingAt, undefined);
  await a(path, typing);
  await a(path, { ...typing, typing: false });
  assert.equal((await see()).typingAt, undefined);
  await a(path, { ...typing, typing: "draft" });
  assert.equal((await see()).typingAt, undefined);
  await a(path, typing);
  await a(path, { map: "town", themeRevision: 0, say: "Hi!" });
  const sent = await see();
  assert.equal(sent.typingAt, undefined);
  assert.equal(sent.speech.text, "Hi!");
  now += 1200;
  await a(path, typing);
  const followUp = await see();
  assert.equal(followUp.typingAt, now);
  assert.equal(followUp.speech.text, "Hi!");
  await a(path, { ...here, nearbyChat: false });
  assert.equal((await see()).typingAt, undefined);
});

test("nearby typing observes muted players, teams, messaging scopes and map visibility", async t => {
  const s = setup();
  t.after(() => s.sqlite.close());
  s.sqlite.exec("ALTER TABLE player_presence DROP COLUMN typing_at");
  s.sqlite.exec(readFileSync("drizzle/0039_nearby_typing.sql", "utf8"));
  const { a, b, mate, admin, outsider, ta } = await prepare(s);
  const path = "/api/presence";
  const here = { map: "town", x: 18, y: 20, themeRevision: 0, nearbyChat: true, motionOnly: true };
  const seesTyping = async user => !!(await user(path, here)).data.positions.find(p => p.username === "alice")?.typingAt;
  await a(path, { ...here, typing: true });
  assert.equal(await seesTyping(b), false);
  await admin("/api/admin/presence", { visibility: "all", revision: 0 });
  assert.equal(await seesTyping(b), true);
  await b("/api/chat-mutes", { action: "set", username: "alice", muted: true, revision: 0 });
  assert.equal(await seesTyping(b), false);
  assert.equal(await seesTyping(outsider), true);
  const settings = (await admin("/api/admin/team-social")).data;
  await admin("/api/admin/team-social", { ...settings, everyone: { ...settings.everyone, messaging: false } });
  assert.equal(await seesTyping(outsider), false);
  assert.equal(await seesTyping(mate), true);
  s.sqlite.exec("UPDATE students SET muted=1 WHERE username='alice'");
  assert.equal(await seesTyping(mate), false);
  s.sqlite.exec("UPDATE students SET muted=0 WHERE username='alice'");
  s.sqlite.prepare("UPDATE teams SET muted=1 WHERE id=?").run(ta.id);
  assert.equal(await seesTyping(mate), false);
});
