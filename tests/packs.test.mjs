import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  mkdirSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync, spawn } from "node:child_process";
import { once } from "node:events";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { stringify, parse } from "yaml";
import { createApi } from "../server/api.mjs";
import { initializeSchema, createSQLiteAdapter } from "../server/sqlite.mjs";
import { parseGame, parseChallenges } from "../lib/config-schema.mjs";
import { CHALLENGE_FILE_LIMIT, MAX_CHALLENGES, MAX_THEME_MAPS, MAX_THEME_MEDIA } from "../lib/pack-limits.mjs";
import { defaultTheme } from "../lib/theme-schema.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { exportPack } from "../server/packs.mjs";
import { createSnapshot, exportFullBackup } from "../server/backup.mjs";
const baseline = parseChallenges(
  readFileSync("content/challenges.yaml", "utf8"),
);
function setup() {
  const sqlite = new DatabaseSync(":memory:");
  initializeSchema(sqlite);
  const config = parseGame(
      "admin:\n protectedUsername: teacher\ncharacters:\n - id: web\n   name: Web\naccounts:\n allowRegistration: true\n users:\n  - username: teacher\n    password: teacher-password\n    role: admin\n    hero: web",
    ),
    db = createSQLiteAdapter(sqlite),
    files = new Map(),
    assetStore = {
      async get(k) {
        return files.get(k) || null;
      },
      async put(k, v) {
        files.set(k, v);
      },
    },
    api = createApi({
      db,
      config,
      challenges: baseline,
      assetStore,
      readBaseAsset: (p) => {
        try {
          return new Uint8Array(readFileSync("public" + p));
        } catch {
          return null;
        }
      },
      exportBackup: exportFullBackup,
    });
  function client() {
    let cookie = "";
    return async (path, body, method = body ? "POST" : "GET") => {
      const headers = { Origin: "http://quest.test", Cookie: cookie };
      if (body && !(body instanceof FormData))
        headers["Content-Type"] = "application/json";
      const r = await api(
        new Request("http://quest.test" + path, {
          method,
          headers,
          body:
            body instanceof FormData
              ? body
              : body
                ? JSON.stringify(body)
                : undefined,
        }),
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const bytes = new Uint8Array(await r.arrayBuffer());
      return {
        status: r.status,
        data: r.headers.get("content-type")?.includes("json")
          ? JSON.parse(strFromU8(bytes))
          : null,
        bytes,
      };
    };
  }
  return { sqlite, db, config, api, files, client };
}
function custom(config) {
  const t = defaultTheme(config);
  t.title = "Island Quest";
  t.description = "Explore together";
  t.audio.midi = "/audio/north-pole.mid";
  t.world = {
    startMap: "island",
    renderer: "tiles",
    trees: [],
    buildings: [
      {
        id: "lodge",
        name: "Lodge",
        x: 20,
        y: 9,
        w: 3,
        h: 4,
        door: { x: 21, y: 12 },
        color: "#654321",
      },
    ],
    maps: [
      {
        id: "island",
        name: "Island",
        bounds: { left: 1, right: 38, top: 1, bottom: 26 },
        spawn: { x: 18, y: 20 },
        exit: null,
        background: "/maps/island.png",
        floor: "#aaddff",
        wall: "#112233",
        obstacles: [],
      },
      {
        id: "lodge",
        name: "Lodge",
        bounds: { left: 10, right: 29, top: 6, bottom: 24 },
        spawn: { x: 20, y: 22 },
        exit: { x: 20, y: 24 },
        background: null,
        floor: "#ffddaa",
        wall: "#112233",
        obstacles: [],
      },
    ],
  };
  return t;
}
const content = [
  {
    id: "island-question",
    map: "island",
    object: "Island clue",
    location: { x: 19, y: 20 },
    region: "Island",
    text: "Read the clue",
    flags: ["SECRET-FLAG"],
    caseSensitive: true,
    points: 50,
    hints: [{ id: "clue", label: "Clue", text: "Hidden hint", cost: 5 }],
    downloads: [
      { name: "Puzzle", url: "/downloads/puzzle.txt" },
      { name: "Capture", url: "/downloads/puzzle.pcap" },
    ],
  },
];
const themeZip = (t) =>
  zipSync({
    "assets/sprites/web.png": new Uint8Array(
      readFileSync("public/sprites/web.png"),
    ),
    "theme.yaml": strToU8(stringify(t)),
    "assets/maps/island.png": new Uint8Array(
      readFileSync("public/maps/town.png"),
    ),
    "assets/audio/north-pole.mid": new Uint8Array(
      readFileSync("public/audio/north-pole.mid"),
    ),
  });
const contentZip = (cs) =>
  zipSync({
    "content.yaml": strToU8(
      stringify({ format: "quest-content", version: 1, challenges: cs }),
    ),
    "assets/downloads/puzzle.txt": strToU8("A downloadable puzzle"),
    "assets/downloads/puzzle.pcap": new Uint8Array([0, 1, 2, 3, 4]),
  });
function form(file, state, paired) {
  const f = new FormData();
  f.set("file", new Blob([file], { type: "application/zip" }), "pack.zip");
  f.set("themeRevision", String(state.themeRevision));
  f.set("contentRevision", String(state.contentRevision));
  if (paired)
    f.set(
      "content",
      new Blob([paired], { type: "application/zip" }),
      "content.zip",
    );
  return f;
}

test("map and challenge catalog limits work through pack imports, dependencies, bulk edits and backups", async (t) => {
  const { sqlite, db, config, client } = setup();
  t.after(() => sqlite.close());
  const admin = client();
  await admin("/api/auth", { mode: "login", username: "teacher", password: "teacher-password" });
  const before = (await admin("/api/admin/packs")).data;
  const theme = custom(config);
  const room = theme.world.maps[1];
  for (let index = 2; index < MAX_THEME_MAPS; index++)
    theme.world.maps.push({ ...structuredClone(room), id: `room-${index}`, name: `Room ${index}` });
  const challenges = Array.from({ length: MAX_CHALLENGES }, (_, index) => {
    const map = theme.world.maps[index % MAX_THEME_MAPS];
    return {
      ...structuredClone(content[0]),
      id: `challenge-${index}`,
      map: map.id,
      location: { x: 10 + Math.floor(index / MAX_THEME_MAPS), y: 6 },
      downloads: [],
    };
  });
  const themeBytes = themeZip(theme);
  const extraMap = { ...theme, world: { ...theme.world, maps: [...theme.world.maps, { ...room, id: "extra-room" }] } };
  const rejectedTheme = await admin("/api/admin/packs?kind=theme", form(themeZip(extraMap), before));
  assert.equal(rejectedTheme.status, 400);
  assert.match(rejectedTheme.data.error, new RegExp(`at most ${MAX_THEME_MAPS}`));
  const extraChallenge = { ...structuredClone(challenges[0]), id: "extra-challenge", location: { x: 15, y: 6 } };
  const rejectedContent = await admin("/api/admin/packs?kind=theme",
    form(themeBytes, before, contentZip([...challenges, extraChallenge])));
  assert.equal(rejectedContent.status, 400);
  assert.match(rejectedContent.data.error, new RegExp(`at most ${MAX_CHALLENGES}`));

  const imported = await admin("/api/admin/packs?kind=theme", form(themeBytes, before, contentZip(challenges)));
  assert.equal(imported.status, 200, JSON.stringify(imported.data));
  assert.equal(imported.data.placement.kept, MAX_CHALLENGES);
  const graph = await admin("/api/admin/challenge-dependencies", {
    revision: imported.data.contentRevision,
    themeRevision: imported.data.themeRevision,
    dependencies: challenges.map(({ id }, index) => ({ id, dependsOn: index ? [challenges[0].id] : [] })),
  });
  assert.equal(graph.status, 200, JSON.stringify(graph.data.error));
  const edited = await admin("/api/admin/challenges", {
    revision: graph.data.revision,
    themeRevision: graph.data.themeRevision,
    action: "bulk-visibility",
    ids: challenges.map(({ id }) => id),
    visibility: "hidden",
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.data.error));
  assert.equal(edited.data.updated, MAX_CHALLENGES);
  const snapshot = await createSnapshot({ db, config, challenges: baseline });
  assert.equal(snapshot.theme.world.maps.length, MAX_THEME_MAPS);
  assert.equal(snapshot.challenges.length, MAX_CHALLENGES);
});

test("a theme with dense painted maps round-trips through the expanded ZIP entry budget", async (t) => {
  const { sqlite, config, client } = setup();
  t.after(() => sqlite.close());
  const admin = client();
  await admin("/api/auth", { mode: "login", username: "teacher", password: "teacher-password" });
  const before = (await admin("/api/admin/packs")).data;
  const theme = custom(config);
  const room = theme.world.maps[1];
  for (let index = 2; index < MAX_THEME_MAPS; index++) {
    const ground = Array.from({ length: 1119 - index % 20 }, (_, tile) => [tile % 40, Math.floor(tile / 40)]);
    theme.world.maps.push({ ...room, id: `room-${index}`, name: `Room ${index}`, ground });
  }
  for (const map of theme.world.maps) {
    map.background = `/maps/${map.id}.gif`;
    map.originalBackground = `/maps/${map.id}-original.gif`;
  }
  theme.media = Array.from({ length: MAX_THEME_MEDIA }, (_, index) => ({
    id: `image-${index}`,
    name: `Image ${index}`,
    src: `/media/image-${index}.gif`,
    source: "theme",
  }));
  assert.ok(strToU8(stringify(theme)).length > CHALLENGE_FILE_LIMIT);

  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  const exported = await exportPack("theme", { theme }, null, (path) => {
    if (!path.endsWith(".gif")) return readFileSync(`public${path}`);
    const comment = strToU8(path);
    // An identifying GIF comment keeps each valid image distinct after import.
    return Uint8Array.of(...gif.subarray(0, -1), 0x21, 0xfe, comment.length, ...comment, 0, 0x3b);
  });
  const entries = unzipSync(new Uint8Array(await exported.arrayBuffer()));
  assert.ok(Object.keys(entries).length > 512);
  assert.ok(entries["theme.yaml"].length <= CHALLENGE_FILE_LIMIT);
  for (let index = Object.keys(entries).length; index < 1024; index++)
    entries[`__MACOSX/metadata-${index}`] = new Uint8Array();

  const oversized = zipSync({ ...entries, "__MACOSX/extra": new Uint8Array() }, { level: 1 });
  const rejected = await admin("/api/admin/packs?kind=theme", form(oversized, before));
  assert.equal(rejected.status, 400);
  assert.match(rejected.data.error, /too many files/);

  const imported = await admin("/api/admin/packs?kind=theme", form(zipSync(entries, { level: 1 }), before, contentZip(content)));
  assert.equal(imported.status, 200, JSON.stringify(imported.data));
  const state = (await admin("/api/admin/packs")).data;
  assert.equal(state.theme.world.maps.length, MAX_THEME_MAPS);
  assert.equal(state.theme.media.length, MAX_THEME_MEDIA);
  assert.deepEqual(state.theme.world.maps.at(-1).ground, theme.world.maps.at(-1).ground);
  assert.notEqual(state.theme.world.maps.at(-1).background, state.theme.world.maps.at(-1).originalBackground);
  assert.ok(strToU8(JSON.stringify(state.theme)).length > 1500000);
  const graph = await admin("/api/admin/challenge-dependencies", {
    revision: imported.data.contentRevision,
    themeRevision: imported.data.themeRevision,
    dependencies: content.map(({ id }) => ({ id, dependsOn: [] })),
  });
  assert.equal(graph.status, 200, JSON.stringify(graph.data.error));
  assert.equal(graph.data.themeRevision, imported.data.themeRevision);
});

test("student branch packs import JA and Story routes with videos, locks, and hidden paths", async (t) => {
  const { sqlite, client } = setup();
  t.after(() => sqlite.close());
  const admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  const before = (await admin("/api/admin/packs")).data;
  assert.ok(before.challengeCount > 0);
  const result = await admin("/api/admin/packs?kind=theme", form(
    readFileSync("theme-packs/student-branches-theme.zip"),
    before,
    readFileSync("theme-packs/student-branches-content.zip"),
  ));
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal((await admin("/api/admin/packs")).data.challengeCount, 40);
  const packedContent = parse(strFromU8(unzipSync(readFileSync("theme-packs/student-branches-content.zip"))["content.yaml"]));
  const expectedHintCosts = [[0, 0], [0, 1], [0, 1], [1, 2], [2, 3]];
  assert.equal(packedContent.challenges.length, 40);
  for (const challenge of packedContent.challenges) {
    const level = Number(challenge.id.slice(-2)) - 1;
    const costs = challenge.id.startsWith("ja-") ? expectedHintCosts[level] : challenge.points === 3 ? [0, 1] : challenge.points === 5 ? [1, 2] : [2, 3];
    assert.deepEqual(challenge.hints.map(hint => hint.cost), costs, challenge.id);
    assert.equal(new Set(challenge.hints.map(hint => hint.id)).size, 2, challenge.id);
    assert.deepEqual(challenge.downloads, [], challenge.id);
    assert.match(challenge.text, /\/home\/kali\/Desktop\/Challenges\/JA\//, challenge.id);
    if (challenge.id.startsWith("story-")) {
      assert.ok(challenge.discoveryVideo);
      assert.ok(challenge.solveVideo);
    }
  }
  assert.equal(packedContent.challenges.filter(challenge => challenge.id.startsWith("story-")).length, 15);
  assert.equal(packedContent.challenges.find(challenge => challenge.id === "story-15").icon, "boss");
  assert.equal(packedContent.challenges.find(challenge => challenge.id === "story-15").solveVideo, "/videos/student-branches/story/story-ending.mp4");

  const { theme: { world } } = (await admin("/api/config")).data;
  const engine = createWorld(world);
  const hub = world.startMap;
  const links = world.transports.filter(link => link.map === hub);
  const branchNames = { MK: "MK", AA: "AA", JM: "JM", HT: "HT", AY: "AY", JA: "JA", MSC: "Misc" };
  assert.equal(world.maps.length, 57);
  assert.equal(world.transports.length, 56);
  assert.equal(world.maps.filter(map => map.id.startsWith("ja-")).length, 5);
  assert.equal(world.transports.filter(link => link.map === "ja-orbital-station" && link.lock?.type === "key").length, 3);
  assert.equal(world.entities.filter(entity => entity.map.startsWith("ja-")).length, 5);
  const packedTheme = parse(strFromU8(unzipSync(readFileSync("theme-packs/student-branches-theme.zip"))["theme.yaml"]));
  // The public config omits locked entities, including the Story parcel tag.
  const fullWorld = createWorld(packedTheme.world);
  const hidden = packedTheme.world.entities.filter(entity => entity.invisible);
  assert.ok(hidden.some(entity => entity.id === "story-parcel-tag"));
  for (const entity of hidden) {
    const {x, y} = entity.location;
    assert.ok(fullWorld.canPlaceChallenge(entity.map, x, y), `${entity.name} needs a reachable search tile`);
  }
  assert.deepEqual(packedTheme.world.entities.find(entity => entity.id === "ja-frost-cache").dependsOn, ["npe:ja-rocket:briefing"]);
  assert.deepEqual(packedTheme.world.entities.find(entity => entity.id === "ja-snowflake-cache").dependsOn, ["npe:ja-strange:briefing"]);
  assert.deepEqual(packedTheme.world.entities.find(entity => entity.id === "story-star-sigil").dependsOn, ["npe:story-surfer:briefing"]);
  assert.equal(engine.portals.length, 0);
  assert.deepEqual(engine.transportTiles(hub).map(tile => tile.label), [...Object.keys(branchNames), "STY"]);
  const visited = new Set([hub]);
  const enter = (link, travel = []) => {
    const { x, y } = link.location;
    const direction = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) =>
      engine.canPlaceChallenge(link.map, x - dx, y - dy),
    );
    assert.ok(direction, `No approach for ${link.id}`);
    const [dx, dy] = direction;
    const arrived = engine.step({ map: link.map, pos: { x: x - dx, y: y - dy }, travel }, dx, dy, link.lock ? [link.id] : []);
    assert.equal(arrived.map, link.to);
    assert.equal(visited.has(arrived.map), false);
    visited.add(arrived.map);
    return arrived;
  };
  for (const entrance of links.filter(link => link.label !== "STY")) {
    const branch = enter(entrance);
    const name = branchNames[entrance.label];
    assert.ok(engine.mapName(branch.map).startsWith(`${name} `));
    const destinations = world.transports.filter(link => link.map === branch.map);
    const labels = {
      JA: ["JA1", "JA2", "JA3", "JA4"],
      JM: ["LAB", "LMO"],
      HT: ["HT1", "HT2", "HT3", "HT4", "HT6", "HT7"],
    }[entrance.label] ?? Array.from({length: 8}, (_, i) => `${entrance.label.slice(0, 2)}${i + 1}`);
    assert.deepEqual(destinations.map(link => link.label), labels);
    for (const link of destinations) {
      const destination = enter(link, branch.travel);
      assert.ok(engine.mapName(destination.map).startsWith(`${name} `));
      const { x, y } = destination.pos;
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) =>
        engine.canPlaceChallenge(destination.map, x + dx, y + dy),
      );
      const steppedOff = engine.step(destination, dx, dy);
      const returned = engine.step(steppedOff, -dx, -dy);
      assert.equal(returned.map, branch.map);
      assert.deepEqual(returned.pos, link.location);
      assert.deepEqual(returned.travel, branch.travel);
    }
  }
  let storyMap = enter(links.find(link => link.label === "STY"));
  assert.ok(engine.mapName(storyMap.map).startsWith("Story ·"));
  for (const nextId of ["story-depot-door", "story-tunnel-door", "story-orbit-door", "story-throne-door"]) {
    const link = world.transports.find(item => item.id === nextId);
    assert.equal(link.map, storyMap.map);
    storyMap = enter(link, storyMap.travel);
    assert.ok(engine.mapName(storyMap.map).startsWith("Story ·"));
  }
  assert.equal(visited.size, world.maps.length);
});

test("admin-only separate packs, paired world/content changes, assets, roundtrip and full restoration", async () => {
  const { sqlite, config, files, client } = setup(),
    admin = client(),
    student = client();
  for (const kind of ["theme", "content"]) {
    assert.equal((await student("/api/admin/packs?kind=" + kind)).status, 401);
    assert.equal(
      (
        await student(
          "/api/admin/packs?kind=" + kind,
          form(themeZip(custom(config)), {
            themeRevision: 0,
            contentRevision: 0,
          }),
        )
      ).status,
      401,
    );
  }
  await student("/api/auth", {
    mode: "register",
    username: "alice",
    password: "student-password",
    hero: "web",
  });
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  assert.equal((await student("/api/admin/packs")).status, 403);
  assert.equal(
    (
      await student(
        "/api/admin/packs?kind=content",
        form(contentZip(content), { themeRevision: 0, contentRevision: 0 }),
      )
    ).status,
    403,
  );
  sqlite
    .prepare(
      "INSERT INTO solved(user,challenge,points) SELECT id,?,17 FROM students WHERE username=?",
    )
    .run("historical", "alice");
  let state = (await admin("/api/admin/packs")).data;
  const themeExport = await admin("/api/admin/packs?kind=theme"),
    baseTheme = parse(strFromU8(unzipSync(themeExport.bytes)["theme.yaml"]));
  assert.equal(themeExport.status, 200);
  assert.ok(baseTheme.world.maps.every((m) => m.background));
  assert.ok(
    !strFromU8(unzipSync(themeExport.bytes)["theme.yaml"]).includes("teacher"),
  );
  const contentExport = await admin("/api/admin/packs?kind=content");
  assert.ok(unzipSync(contentExport.bytes)["content.yaml"]);
  assert.ok(!unzipSync(contentExport.bytes)["theme.yaml"]);
  const t = custom(config);
  const result = await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(t), state, contentZip(content)),
  );
  assert.equal(result.status, 200, JSON.stringify(result.data));
  state = (await admin("/api/admin/packs")).data;
  assert.equal(state.theme.title, "Island Quest");
  assert.equal(state.challengeCount, 1);
  assert.equal(state.themeRevision, 1);
  assert.equal(state.contentRevision, 1);
  const publicData = (await student("/api/config")).data;
  assert.equal(publicData.theme.world.startMap, "island");
  assert.ok(!JSON.stringify(publicData).includes("SECRET-FLAG"));
  const game = (await student("/api/game")).data;
  assert.equal(game.challenges[0].map, "island");
  assert.equal(game.score, 17);
  assert.ok(!JSON.stringify(game).includes("SECRET-FLAG"));
  const download = await student(game.challenges[0].downloads[0].url);
  assert.equal(download.status, 200);
  assert.equal(strFromU8(download.bytes), "A downloadable puzzle");
  assert.equal(game.challenges[0].downloads[1].filename, "puzzle.pcap");
  assert.deepEqual(
    (await student(game.challenges[0].downloads[1].url)).bytes,
    new Uint8Array([0, 1, 2, 3, 4]),
  );
  const w = createWorld(publicData.theme.world);
  assert.deepEqual(w.step({ map: "island", pos: { x: 21, y: 13 } }, 0, -1), {
    map: "lodge",
    pos: { x: 20, y: 22 },
  });
  assert.deepEqual(w.step({ map: "lodge", pos: { x: 20, y: 23 } }, 0, 1), {
    map: "island",
    pos: { x: 21, y: 13 },
  });
  assert.equal(
    (
      await admin(
        "/api/admin/packs?kind=theme",
        form(
          themeZip(t),
          { themeRevision: 0, contentRevision: 0 },
          contentZip(content),
        ),
      )
    ).status,
    400,
  );
  const exportedTheme = await admin("/api/admin/packs?kind=theme"),
    exportedContent = await admin("/api/admin/packs?kind=content");
  assert.equal(
    (
      await admin(
        "/api/admin/packs?kind=theme",
        form(exportedTheme.bytes, state, exportedContent.bytes),
      )
    ).status,
    200,
  );
  state = (await admin("/api/admin/packs")).data;
  assert.equal(
    (
      await admin(
        "/api/admin/packs?kind=content",
        form(exportedContent.bytes, state),
      )
    ).status,
    200,
  );
  assert.equal(
    (await admin("/api/admin/packs")).data.themeRevision,
    state.themeRevision,
  );
  const backup = await admin("/api/admin/backup");
  assert.equal(backup.status, 200, JSON.stringify(backup.data));
  const entries = unzipSync(backup.bytes),
    snapshot = JSON.parse(strFromU8(entries["backup.json"]));
  assert.equal(snapshot.theme.title, "Island Quest");
  assert.ok(
    Object.keys(entries).some((k) => k.startsWith("data/pack-assets/")),
  );
  const folder = mkdtempSync(resolve(tmpdir(), "quest-pack-"));
  for (const [name, bytes] of Object.entries(entries)) {
    const p = resolve(folder, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, bytes);
  }
  symlinkSync(resolve("node_modules"), resolve(folder, "node_modules"), "dir");
  const dbpath = resolve(folder, "data/quest.sqlite"),
    r = spawnSync(
      process.execPath,
      [resolve(folder, "server/restore.mjs"), resolve(folder, "backup.json")],
      { env: { ...process.env, DATABASE_PATH: dbpath }, encoding: "utf8" },
    );
  assert.equal(r.status, 0, r.stderr);
  const restored = new DatabaseSync(dbpath);
  assert.equal(
    JSON.parse(
      restored.prepare("SELECT payload FROM theme_catalog").get().payload,
    ).title,
    "Island Quest",
  );
  assert.equal(
    restored.prepare("SELECT COUNT(*) AS n FROM students").get().n,
    2,
  );
  restored.close();
  const processChild = spawn(
    process.execPath,
    [resolve(folder, "server/selfhost.mjs")],
    {
      cwd: folder,
      env: {
        ...process.env,
        DATABASE_PATH: dbpath,
        HOST: "127.0.0.1",
        PORT: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  try {
    const url = await new Promise((res, rej) => {
      const timer = setTimeout(
        () => rej(Error("Restored server did not start")),
        5000,
      );
      processChild.stdout.on("data", (data) => {
        const match = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) {
          clearTimeout(timer);
          res(match[0]);
        }
      });
      processChild.once("exit", (code) => {
        clearTimeout(timer);
        rej(Error("Restored server exited " + code));
      });
    });
    const c = await (await fetch(url + "/api/config")).json();
    assert.equal(c.theme.title, "Island Quest");
    assert.equal(
      (await fetch(url + c.theme.world.maps[0].background)).status,
      200,
    );
  } finally {
    if (processChild.exitCode === null && processChild.signalCode === null) {
      processChild.kill("SIGTERM");
      await once(processChild, "exit");
    }
    rmSync(folder, { recursive: true, force: true });
  }
  sqlite.close();
});
test("bad packs, unsafe assets, unknown heroes and malformed locations do not change active data", async () => {
  const { sqlite, config, client } = setup(),
    admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  const state = (await admin("/api/admin/packs")).data,
    t = custom(config),
    bad = [
      zipSync({
        "theme.yaml": strToU8(stringify(t)),
        "assets/../oops.txt": strToU8("bad"),
      }),
      zipSync({ "theme.yaml": strToU8("not: a theme") }),
      zipSync({
        "content.yaml": strToU8(
          "format: quest-content\nversion: 99\nchallenges: []",
        ),
      }),
    ];
  for (const file of bad)
    assert.equal(
      (await admin("/api/admin/packs?kind=theme", form(file, state))).status,
      400,
    );
  const unknown = structuredClone(t);
  unknown.characters[0].id = "other";
  assert.equal(
    (
      await admin(
        "/api/admin/packs?kind=theme",
        form(themeZip(unknown), state, contentZip(content)),
      )
    ).status,
    400,
  );
  const blocked = structuredClone(content);
  blocked[0].location = { x: 0.5, y: 0 };
  assert.equal(
    (
      await admin(
        "/api/admin/packs?kind=theme",
        form(themeZip(t), state, contentZip(blocked)),
      )
    ).status,
    400,
  );
  const fake = unzipSync(themeZip(t));
  fake["assets/maps/island.png"] = strToU8("<script>bad</script>");
  assert.equal(
    (
      await admin(
        "/api/admin/packs?kind=theme",
        form(zipSync(fake), state, contentZip(content)),
      )
    ).status,
    400,
  );
  assert.equal((await admin("/api/admin/packs")).data.themeRevision, 0);
  assert.equal((await admin("/api/admin/packs")).data.contentRevision, 0);
  sqlite.close();
});

test("simultaneous paired imports keep the winning theme and content together", async () => {
  const { sqlite, config, client } = setup(),
    a = client(),
    b = client();
  for (const call of [a, b])
    await call("/api/auth", {
      mode: "login",
      username: "teacher",
      password: "teacher-password",
      hero: "web",
    });
  const state = (await a("/api/admin/packs")).data,
    ta = custom(config),
    tb = custom(config),
    ca = structuredClone(content),
    cb = structuredClone(content);
  ta.title = "Island A";
  tb.title = "Island B";
  ca[0].id = "question-a";
  cb[0].id = "question-b";
  const results = await Promise.all([
    a("/api/admin/packs?kind=theme", form(themeZip(ta), state, contentZip(ca))),
    b("/api/admin/packs?kind=theme", form(themeZip(tb), state, contentZip(cb))),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  const final = (await a("/api/admin/packs")).data,
    catalog = (await a("/api/admin/challenges")).data;
  assert.equal(final.themeRevision, 1);
  assert.equal(final.contentRevision, 1);
  assert.equal(
    catalog.challenges[0].id,
    final.theme.title === "Island A" ? "question-a" : "question-b",
  );
  sqlite.close();
});

test("theme-only imports relocate questions and require an explicit overflow decision without writing", async () => {
  const { sqlite, config, client, files } = setup(),
    admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  let state = (await admin("/api/admin/packs")).data;
  const moved = await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state),
  );
  assert.equal(moved.status, 200);
  assert.equal(moved.data.placement.moved.length, baseline.length);
  state = (await admin("/api/admin/packs")).data;
  assert.equal(state.contentRevision, 1);
  assert.equal(state.challengeCount, baseline.length);
  const tiny = custom(config);
  tiny.world.buildings = [];
  tiny.world.maps = [tiny.world.maps[0]];
  Object.assign(tiny.world.maps[0], {
    bounds: { left: 1, right: 1, top: 1, bottom: 1 },
    spawn: { x: 1, y: 1 },
  });
  const beforeFiles = files.size;
  const preview = await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(tiny), state),
  );
  assert.equal(preview.data.needsDecision, true);
  assert.equal(preview.data.placement.kept, 1);
  assert.equal(preview.data.placement.excluded.length, baseline.length - 1);
  assert.equal(files.size, beforeFiles);
  assert.equal(
    (await admin("/api/admin/packs")).data.themeRevision,
    state.themeRevision,
  );
  const approved = form(themeZip(tiny), state);
  approved.set("dropOverflow", "true");
  const result = await admin("/api/admin/packs?kind=theme", approved);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.placement.excluded.length, baseline.length - 1);
  assert.equal((await admin("/api/admin/packs")).data.challengeCount, 1);
  assert.equal(
    (await admin("/api/admin/packs?kind=theme", approved)).status,
    400,
  );
  sqlite.close();
});

test("content imports repair duplicate, outside-grid, unknown-map and blocked placements", async () => {
  const { sqlite, config, client } = setup(),
    admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  const state = (await admin("/api/admin/packs")).data;
  const questions = [
    content[0],
    ...[
      { x: 19, y: 20 },
      { x: -40, y: 100 },
      { x: 21, y: 12 },
    ].map((location, i) => ({ ...content[0], id: `question-${i}`, location })),
    { ...content[0], id: "unknown", map: "missing" },
  ];
  const result = await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state, contentZip(questions)),
  );
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.placement.moved.length, 4);
  const exported = await admin("/api/admin/packs?kind=content");
  const saved = parse(
    strFromU8(unzipSync(exported.bytes)["content.yaml"]),
  ).challenges;
  assert.deepEqual(saved[0].location, content[0].location);
  assert.equal(
    new Set(saved.map((c) => `${c.map}:${c.location.x},${c.location.y}`)).size,
    5,
  );
  const world = createWorld(custom(config).world);
  assert.ok(
    saved.every((c) =>
      world.canPlaceChallenge(c.map, c.location.x, c.location.y),
    ),
  );
  assert.deepEqual(saved[1].flags, content[0].flags);
  sqlite.close();
});

test("map editing protects access, stores custom artwork/ground, moves questions explicitly, and rejects stale or disconnected edits", async () => {
  const { sqlite, config, client, files } = setup(),
    admin = client(),
    anonymous = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  let state = (await admin("/api/admin/packs")).data;
  await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state, contentZip(content)),
  );
  state = (await admin("/api/admin/packs")).data;
  const original = state.theme.world.maps[1];
  const ground = [];
  for (let y = original.bounds.top; y <= original.bounds.bottom; y++)
    for (let x = original.bounds.left; x <= original.bounds.right; x++)
      ground.push([x, y]);
  const patch = {
    id: original.id,
    name: "Custom lab",
    music: state.theme.audio.midi,
    bounds: original.bounds,
    spawn: original.spawn,
    ground,
  };
  const make = (p = patch) => {
    const f = new FormData();
    f.set("map", JSON.stringify(p));
    f.set("themeRevision", String(state.themeRevision));
    f.set("contentRevision", String(state.contentRevision));
    f.set(
      "image",
      new Blob([readFileSync("public/maps/town.png")]),
      "custom.png",
    );
    return f;
  };
  assert.equal((await anonymous("/api/admin/maps", make())).status, 401);
  const before = files.size;
  assert.equal(
    (await admin("/api/admin/maps", make({ ...patch, ground: [[20, 22]] })))
      .status,
    400,
  );
  assert.equal(files.size, before);
  assert.equal((await admin("/api/admin/maps", make({ ...patch, music: "/audio/missing.mid" }))).status, 400);
  const saved = await admin("/api/admin/maps", make());
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal((await admin("/api/admin/maps", make())).status, 400);
  state = (await admin("/api/admin/packs")).data;
  const map = state.theme.world.maps.find((m) => m.id === original.id);
  assert.deepEqual(map.ground, ground);
  assert.equal(map.name, "Custom lab");
  assert.equal(map.music, state.theme.audio.midi);
  assert.deepEqual(
    (await admin(map.background)).bytes,
    new Uint8Array(readFileSync("public/maps/town.png")),
  );
  const exported = await admin("/api/admin/packs?kind=theme");
  assert.deepEqual(
    parse(strFromU8(unzipSync(exported.bytes)["theme.yaml"])).world.maps.find(
      (m) => m.id === map.id,
    ).ground,
    ground,
  );
  const island = state.theme.world.maps[0],
    engine = createWorld(state.theme.world),
    painted = [];
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < 40; x++)
      if (!engine.blocked(island.id, x, y) && !(x === 19 && y === 20))
        painted.push([x, y]);
  const moved = await admin(
    "/api/admin/maps",
    make({
      id: island.id,
      name: island.name,
      bounds: island.bounds,
      spawn: island.spawn,
      ground: painted,
    }),
  );
  assert.equal(moved.status, 400, JSON.stringify(moved.data));
  assert.match(moved.data.error, /Move challenges off unusable tiles/);
  const moveForm = make({
    id: island.id,
    name: island.name,
    bounds: island.bounds,
    spawn: island.spawn,
    ground: painted,
  });
  moveForm.set(
    "moves",
    JSON.stringify([{ id: "island-question", x: 19, y: 21 }]),
  );
  const explicit = await admin("/api/admin/maps", moveForm);
  assert.equal(explicit.status, 200, JSON.stringify(explicit.data));
  const collection = await admin("/api/admin/packs?kind=content");
  const placed = parse(strFromU8(unzipSync(collection.bytes)["content.yaml"]))
    .challenges[0];
  assert.deepEqual(placed.location, { x: 19, y: 21 });
  assert.deepEqual(placed.flags, content[0].flags);
  sqlite.close();
});

test("restoring a saved map recovers prior artwork and legacy collision data", async () => {
  const { sqlite, config, client } = setup(),
    admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  let state = (await admin("/api/admin/packs")).data;
  await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state, contentZip(content)),
  );
  state = (await admin("/api/admin/packs")).data;
  const original = structuredClone(state.theme.world.maps[0]),
    ground = [];
  for (let y = 1; y <= 26; y++)
    for (let x = 1; x <= 38; x++) ground.push([x, y]);
  let f = new FormData();
  f.set(
    "map",
    JSON.stringify({
      id: original.id,
      name: "Edited",
      bounds: original.bounds,
      spawn: original.spawn,
      ground,
    }),
  );
  f.set("themeRevision", String(state.themeRevision));
  f.set("contentRevision", String(state.contentRevision));
  f.set(
    "image",
    new Blob([readFileSync("public/sprites/web.png")]),
    "different.png",
  );
  assert.equal((await admin("/api/admin/maps", f)).status, 200);
  state = (await admin("/api/admin/packs")).data;
  assert.notEqual(state.theme.world.maps[0].background, original.background);
  assert.equal(
    createWorld(state.theme.world).blocked(original.id, 21, 10),
    false,
  );
  f = new FormData();
  f.set("map", JSON.stringify(original));
  f.set("action", "restore");
  f.set("themeRevision", String(state.themeRevision));
  f.set("contentRevision", String(state.contentRevision));
  const result = await admin("/api/admin/maps", f);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  state = (await admin("/api/admin/packs")).data;
  assert.deepEqual(state.theme.world.maps[0], original);
  assert.equal(
    createWorld(state.theme.world).blocked(original.id, 21, 10),
    true,
  );
  assert.deepEqual(
    (await admin(original.background)).bytes,
    new Uint8Array(readFileSync("public/maps/town.png")),
  );
  sqlite.close();
});

test("map saves cannot bypass blocked/duplicate challenge checks and rejected moves leave data/assets untouched", async () => {
  const { sqlite, config, client, files } = setup(),
    admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  let state = (await admin("/api/admin/packs")).data;
  const questions = [
    content[0],
    {
      ...content[0],
      id: "second",
      object: "Second question",
      location: { x: 20, y: 20 },
    },
  ];
  await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state, contentZip(questions)),
  );
  state = (await admin("/api/admin/packs")).data;
  const m = state.theme.world.maps[0],
    engine = createWorld(state.theme.world),
    ground = [];
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < 40; x++)
      if (!engine.blocked(m.id, x, y) && !(x === 19 && y === 20))
        ground.push([x, y]);
  const make = (moves = []) => {
    const f = new FormData();
    f.set(
      "map",
      JSON.stringify({
        id: m.id,
        name: m.name,
        bounds: m.bounds,
        spawn: m.spawn,
        ground,
      }),
    );
    f.set("themeRevision", String(state.themeRevision));
    f.set("contentRevision", String(state.contentRevision));
    f.set("moves", JSON.stringify(moves));
    f.set("dropOverflow", "true");
    f.set(
      "image",
      new Blob([readFileSync("public/sprites/web.png")]),
      "new.png",
    );
    return f;
  };
  const before = files.size;
  for (const moves of [
    [],
    [{ id: "island-question", x: 20, y: 20 }],
    [{ id: "missing", x: 19, y: 21 }],
    [{ id: "island-question", x: 19, y: 20 }],
  ]) {
    const result = await admin("/api/admin/maps", make(moves));
    assert.equal(result.status, 400, JSON.stringify(result.data));
    assert.equal(files.size, before);
    assert.equal(
      (await admin("/api/admin/packs")).data.themeRevision,
      state.themeRevision,
    );
  }
  const result = await admin(
    "/api/admin/maps",
    make([{ id: "island-question", x: 19, y: 21 }]),
  );
  assert.equal(result.status, 200, JSON.stringify(result.data));
  const after = (await admin("/api/admin/packs")).data;
  assert.equal(after.themeRevision, state.themeRevision + 1);
  assert.equal(after.contentRevision, state.contentRevision + 1);
  assert.equal(after.challengeCount, 2);
  sqlite.close();
});

test("admin transports persist, reserve challenge tiles, export/import and restore with the map", async () => {
  const { sqlite, config, client, files } = setup(),
    admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  let state = (await admin("/api/admin/packs")).data;
  await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state, contentZip(content)),
  );
  state = (await admin("/api/admin/packs")).data;
  const original = structuredClone(state.theme.world.maps[0]),
    engine = createWorld(state.theme.world),
    ground = [];
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < 40; x++)
      if (!engine.blocked(original.id, x, y)) ground.push([x, y]);
  const make = (transports, restoring = false) => {
    const f = new FormData();
    f.set(
      "map",
      JSON.stringify(
        restoring
          ? original
          : {
              id: original.id,
              name: original.name,
              bounds: original.bounds,
              spawn: original.spawn,
              ground,
            },
      ),
    );
    f.set("themeRevision", String(state.themeRevision));
    f.set("contentRevision", String(state.contentRevision));
    f.set("transports", JSON.stringify(transports));
    if (restoring) f.set("action", "restore");
    return f;
  };
  const transport = {
    id: "island-lodge",
    map: "island",
    location: { x: 18, y: 21 },
    to: "lodge",
    label: "IL",
  };
  const before = files.size;
  const bad = await admin(
    "/api/admin/maps",
    make([{ ...transport, location: { x: 19, y: 20 } }]),
  );
  assert.equal(bad.status, 400);
  assert.equal(files.size, before);
  assert.equal((await admin("/api/admin/maps", make([transport]))).status, 200);
  state = (await admin("/api/admin/packs")).data;
  assert.deepEqual(state.theme.world.transports, [transport]);
  assert.equal(
    (
      await admin("/api/admin/challenges", {
        revision: state.contentRevision,
        challenge: {
          ...content[0],
          id: "on-portal",
          location: transport.location,
        },
      })
    ).status,
    400,
  );
  const exported = await admin("/api/admin/packs?kind=theme");
  assert.deepEqual(
    parse(strFromU8(unzipSync(exported.bytes)["theme.yaml"])).world.transports,
    [transport],
  );
  const reimport = await admin(
    "/api/admin/packs?kind=theme",
    form(exported.bytes, state),
  );
  assert.equal(reimport.status, 200, JSON.stringify(reimport.data));
  state = (await admin("/api/admin/packs")).data;
  const backup = await admin("/api/admin/backup");
  assert.deepEqual(
    JSON.parse(strFromU8(unzipSync(backup.bytes)["backup.json"])).theme.world
      .transports,
    [transport],
  );
  assert.equal((await admin("/api/admin/maps", make([], true))).status, 200);
  assert.deepEqual(
    (await admin("/api/admin/packs")).data.theme.world.transports,
    [],
  );
  sqlite.close();
});
test("predefined theme transport edits are source-map scoped, preserve defaults, export, and undo", async () => {
  const { sqlite, config, client } = setup();
  const admin = client();
  await admin("/api/auth", {
    mode: "login",
    username: "teacher",
    password: "teacher-password",
    hero: "web",
  });
  let state = (await admin("/api/admin/packs")).data;
  await admin(
    "/api/admin/packs?kind=theme",
    form(themeZip(custom(config)), state, contentZip(content)),
  );
  state = (await admin("/api/admin/packs")).data;
  const original = structuredClone(state.theme.world.maps[0]);
  const engine = createWorld(state.theme.world);
  const ground = [];
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < 40; x++)
      if (!engine.blocked(original.id, x, y)) ground.push([x, y]);
  const make = (overrides) => {
    const f = new FormData();
    f.set(
      "map",
      JSON.stringify({
        id: original.id,
        name: original.name,
        bounds: original.bounds,
        spawn: original.spawn,
        ground,
      }),
    );
    f.set("themeRevision", String(state.themeRevision));
    f.set("contentRevision", String(state.contentRevision));
    f.set("portalOverrides", JSON.stringify(overrides));
    return f;
  };
  const before = state.themeRevision;
  assert.equal(
    (
      await admin(
        "/api/admin/maps",
        make([{ id: "exit-lodge", location: { x: 19, y: 22 }, to: "island" }]),
      )
    ).status,
    400,
  );
  assert.equal((await admin("/api/admin/packs")).data.themeRevision, before);
  assert.equal(
    (
      await admin(
        "/api/admin/maps",
        make([
          { id: "entrance-lodge", location: { x: 19, y: 20 }, to: "lodge" },
        ]),
      )
    ).status,
    400,
  );
  const override = {
    id: "entrance-lodge",
    location: { x: 18, y: 21 },
    to: "lodge",
  };
  const saved = await admin("/api/admin/maps", make([override]));
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  state = (await admin("/api/admin/packs")).data;
  assert.deepEqual(state.theme.world.portalOverrides, [override]);
  assert.deepEqual(state.theme.world.buildings, engine.world.buildings);
  const exported = await admin("/api/admin/packs?kind=theme");
  assert.deepEqual(
    parse(strFromU8(unzipSync(exported.bytes)["theme.yaml"])).world
      .portalOverrides,
    [override],
  );
  assert.equal((await admin("/api/admin/maps", make([]))).status, 200);
  assert.deepEqual(
    (await admin("/api/admin/packs")).data.theme.world.portalOverrides,
    [],
  );
  sqlite.close();
});

test("image-only replacement and reset preserve map layout, locked routes and challenge placements across reloads and packs", async () => {
  const { sqlite, config, client } = setup(), admin = client();
  try {
    await admin("/api/auth", { mode: "login", username: "teacher", password: "teacher-password", hero: "web" });
    let state = (await admin("/api/admin/packs")).data;
    const theme = custom(config);
    theme.world.maps[0].obstacles = [{ x: 25, y: 8, w: 2, h: 2 }];
    theme.world.maps[1].ground = [];
    for (let y = 6; y <= 24; y++) for (let x = 10; x <= 29; x++) theme.world.maps[1].ground.push([x, y]);
    theme.world.transports = [{ id: "key-route", map: "island", location: { x: 23, y: 20 }, to: "lodge", lock: { type: "key", color: "blue" } }];
    theme.world.portalOverrides = [{ id: "entrance-lodge", location: { x: 21, y: 12 }, to: "lodge", lock: { type: "incantation", phrase: "cobalt moon" } }];
    const installed = await admin("/api/admin/packs?kind=theme", form(themeZip(theme), state, contentZip(content)));
    assert.equal(installed.status, 200, JSON.stringify(installed.data));
    state = (await admin("/api/admin/packs")).data;
    const collection = (await admin("/api/admin/challenges")).data.challenges;
    for (const id of ["island", "lodge"]) {
      const before = structuredClone(state), original = before.theme.world.maps.find(m => m.id === id);
      const artwork = (action, bytes) => {
        const f = new FormData();
        f.set("action", action); f.set("map", JSON.stringify({ id }));
        f.set("themeRevision", String(state.themeRevision)); f.set("contentRevision", String(state.contentRevision));
        if (bytes) f.set("image", new Blob([bytes]), "replacement.png");
        return f;
      };
      for (const file of ["public/sprites/web.png", "public/sprites/shield.png"]) {
        const bytes = new Uint8Array(readFileSync(file));
        const saved = await admin("/api/admin/maps", artwork("replace-artwork", bytes));
        assert.equal(saved.status, 200, JSON.stringify(saved.data));
        assert.deepEqual(saved.data.placement.moved, []);
        assert.deepEqual(saved.data.placement.excluded, []);
        state = (await admin("/api/admin/packs")).data;
        const current = state.theme.world.maps.find(m => m.id === id);
        assert.equal(current.originalBackground, original.background);
        assert.deepEqual((await admin(current.background)).bytes, bytes);
        const layout = structuredClone(state.theme.world);
        layout.maps = layout.maps.map(m => m.id === id ? { ...m, background: original.background } : m);
        delete layout.maps.find(m => m.id === id).originalBackground;
        assert.deepEqual(layout, before.theme.world);
        assert.equal(state.contentRevision, before.contentRevision);
        assert.deepEqual((await admin("/api/admin/challenges")).data.challenges, collection);
      }
      const pack = await admin("/api/admin/packs?kind=theme");
      const entries = unzipSync(pack.bytes), manifest = parse(strFromU8(entries["theme.yaml"]));
      const exportedMap = manifest.world.maps.find(m => m.id === id);
      if (original.background) assert.ok(entries["assets" + exportedMap.originalBackground]);
      else assert.equal(exportedMap.originalBackground, null);
      if (original.background) {
        const backup = await admin("/api/admin/backup");
        assert.equal(backup.status, 200, JSON.stringify(backup.data));
        const backedUp = unzipSync(backup.bytes);
        const snapshot = JSON.parse(strFromU8(backedUp["backup.json"]));
        const resetPath = snapshot.theme.world.maps.find(m => m.id === id).originalBackground;
        assert.equal(resetPath, original.background);
        assert.ok(backedUp["data/pack-assets/" + resetPath.slice("/api/assets/".length)]);
      }
      const imported = await admin("/api/admin/packs?kind=theme", form(pack.bytes, state));
      assert.equal(imported.status, 200, JSON.stringify(imported.data));
      state = (await admin("/api/admin/packs")).data;
      const freshAdmin = client();
      await freshAdmin("/api/auth", { mode: "login", username: "teacher", password: "teacher-password", hero: "web" });
      const restored = await freshAdmin("/api/admin/maps", artwork("reset-artwork"));
      assert.equal(restored.status, 200, JSON.stringify(restored.data));
      state = (await admin("/api/admin/packs")).data;
      assert.deepEqual(state.theme.world, before.theme.world);
      assert.equal(state.contentRevision, before.contentRevision);
      assert.deepEqual((await admin("/api/admin/challenges")).data.challenges, collection);
      assert.equal((await admin("/api/admin/maps", artwork("reset-artwork"))).status, 400);
    }
  } finally { sqlite.close(); }
});

test("artwork-only actions reject stale edits, layout changes, invalid uploads and non-admin access without storing assets", async () => {
  const { sqlite, client, files } = setup(), admin = client(), student = client(), anonymous = client();
  try {
    await admin("/api/auth", { mode: "login", username: "teacher", password: "teacher-password", hero: "web" });
    await student("/api/auth", { mode: "register", username: "alice", password: "student-password", hero: "web" });
    let state = (await admin("/api/admin/packs")).data;
    const make = () => {
      const f = new FormData(); f.set("action", "replace-artwork"); f.set("map", JSON.stringify({ id: "town" }));
      f.set("themeRevision", String(state.themeRevision)); f.set("contentRevision", String(state.contentRevision));
      f.set("image", new Blob([readFileSync("public/sprites/web.png")]), "new.png"); return f;
    };
    assert.equal((await anonymous("/api/admin/maps", make())).status, 401);
    assert.equal((await student("/api/admin/maps", make())).status, 403);
    const before = files.size;
    const invalid = [];
    for (const key of ["moves", "transports", "portalOverrides"]) { const f = make(); f.set(key, "[]"); invalid.push(f); }
    const layout = make(); layout.set("map", JSON.stringify({ id: "town", spawn: { x: 1, y: 1 } })); invalid.push(layout);
    const missing = make(); missing.delete("image"); invalid.push(missing);
    const fake = make(); fake.set("image", new Blob(["not an image"]), "fake.png"); invalid.push(fake);
    const huge = make(); huge.set("image", new Blob([new Uint8Array(4 * 1024 * 1024 + 1)]), "large.png"); invalid.push(huge);
    for (const request of invalid) {
      assert.equal((await admin("/api/admin/maps", request)).status, 400);
      assert.equal(files.size, before);
      assert.deepEqual((await admin("/api/admin/packs")).data.theme, state.theme);
    }
    const stale = make(), saved = await admin("/api/admin/maps", make());
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    state = (await admin("/api/admin/packs")).data;
    const savedAssets = files.size;
    assert.equal((await admin("/api/admin/maps", stale)).status, 400);
    assert.equal(files.size, savedAssets);
    assert.deepEqual((await admin("/api/admin/packs")).data.theme, state.theme);
    const contentStale = make(); contentStale.set("contentRevision", String(state.contentRevision + 1));
    assert.equal((await admin("/api/admin/maps", contentStale)).status, 400);
    assert.equal(files.size, savedAssets);
  } finally { sqlite.close(); }
});
