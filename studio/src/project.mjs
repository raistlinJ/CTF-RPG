import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { parse, stringify } from "yaml";
import { parseTheme, themeAssetPaths } from "../../lib/theme-schema.mjs";
import { parseChallenges } from "../../lib/config-schema.mjs";
import { createWorld } from "../../lib/world-data.mjs";
import { entityInInteractionRange } from "../../lib/non-player-entities.mjs";
import { challengeDistance, challengeTiles } from "../../lib/challenge-icon.mjs";
import { inspectGLB } from "../../lib/glb.mjs";
import { normalizeIncantation } from "../../lib/inventory-data.mjs";
import { validateProgressionDependencies } from "../../lib/challenge-dependencies.mjs";
import {
  directions,
  key,
  tiles,
  generateScene,
  safeProps,
  librarySchema,
} from "../../lib/studio-scene.mjs";
import { assetKeyPattern, contentPaths } from "../../lib/pack-assets.mjs";
import { checkEntrySize, entryLimits, GAME_PACK_LIMIT } from "../../lib/pack-limits.mjs";

export async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}
function extract(bytes) {
  if (bytes.length > GAME_PACK_LIMIT) throw Error("This archive exceeds the game ZIP size limit.");
  let size = 0,
    count = 0;
  const names = new Set();
  return unzipSync(bytes, {
    filter(entry) {
      const name = entry.name;
      size += entry.originalSize;
      if (++count > entryLimits.game || size > GAME_PACK_LIMIT)
        throw Error("This ZIP exceeds Studio’s game or file size limit.");
      if (name === "backup.json")
        throw Error("Use Export → Game in CTF-RPG. Studio does not open account backups.");
      if (name.endsWith("/") || name.startsWith("__MACOSX/") || name.endsWith(".DS_Store")) return false;
      if (
        names.has(name) ||
        name.split("/").some((p) => !p || p === "." || p === "..") ||
        !/^(game\.json|theme\.yaml|content\.yaml|assets\/[a-zA-Z0-9_./-]+)$/.test(name)
      )
        throw Error(
          "Unexpected or duplicate entry. Choose a game ZIP or paired theme and content ZIPs.",
        );
      checkEntrySize("game", name, entry.originalSize);
      names.add(name);
      return true;
    },
  });
}

export function normalize(raw) {
  if (
    raw?.format !== "quest-game" ||
    raw.version !== 1 ||
    !raw.files ||
    Array.isArray(raw.files) ||
    typeof raw.files !== "object" ||
    !Array.isArray(raw.challenges)
  )
    throw Error("This is not a CTF-RPG game export.");
  const theme = parseTheme(raw.theme, { allowLegacyAudio: true });
  const challenges = parseChallenges(
    stringify({ challenges: raw.challenges }),
    theme.world.maps.map((m) => m.id),
  );
  validateProgressionDependencies(challenges, theme.world.entities);
  const refs = new Set([...themeAssetPaths(theme), ...contentPaths(challenges)]);
  if ([...refs].some((p) => !Object.hasOwn(raw.files, p)))
    throw Error("An asset referenced by the adventure is missing.");
  if (refs.size !== Object.keys(raw.files).length)
    throw Error("The game contains unreferenced assets. Export a matching pair of packs.");
  return { format: "quest-game", version: 1, theme, challenges, files: raw.files };
}

export async function readProject(archives) {
  if (!archives.length || archives.length > 2)
    throw Error("Choose a game ZIP or a theme and its content ZIP.");
  let raw,
    theme,
    challenges,
    total = 0;
  const media = {};
  for (const data of archives) {
    const entries = extract(data);
    if (["game.json", "theme.yaml", "content.yaml"].filter((name) => entries[name]).length !== 1)
      throw Error("Each archive needs exactly one CTF-RPG manifest.");
    if (entries["game.json"]) {
      if (archives.length !== 1) throw Error("Open a game ZIP by itself.");
      raw = JSON.parse(strFromU8(entries["game.json"]));
    } else {
      for (const type of ["theme", "content"]) {
        if (!entries[type + ".yaml"]) continue;
        const manifest = parse(strFromU8(entries[type + ".yaml"]), { maxAliasCount: 20 });
        if (type === "theme" && !theme) theme = manifest;
        else if (
          type === "content" &&
          !challenges &&
          manifest.format === "quest-content" &&
          manifest.version === 1
        )
          challenges = manifest.challenges;
        else throw Error("Choose one matching theme and content pair.");
      }
    }
    for (const [name, bytes] of Object.entries(entries)) {
      total += bytes.length;
      if (total > GAME_PACK_LIMIT) throw Error("The expanded archives exceed the game limit.");
      if (!name.startsWith("assets/")) continue;
      const path = name.slice(6);
      if (media[path] && (await digest(media[path])) !== (await digest(bytes)))
        throw Error("Conflicting copies of " + path);
      media[path] = bytes;
    }
  }
  if (!raw && (!theme || !challenges))
    throw Error("Select a game ZIP or both a theme and its matching content ZIP.");
  if (Object.keys(media).length >= entryLimits.game) throw Error("Too many assets for a game ZIP.");
  const files = {};
  for (const [p, bytes] of Object.entries(media)) {
    if (p.endsWith(".glb")) inspectGLB(bytes);
    files[p] = await digest(bytes);
    if (
      p.startsWith("/api/assets/") &&
      (!assetKeyPattern.test(p.slice(12)) || p.slice(12, 76) !== files[p])
    )
      throw Error("Invalid uploaded asset checksum.");
  }
  if (
    raw &&
    (!raw.files ||
      Object.keys(files).length !== Object.keys(raw.files).length ||
      Object.keys(files).some((p) => files[p] !== raw.files[p]))
  )
    throw Error("The file list or an asset checksum does not match the game export.");
  const game = normalize(
    raw || { format: "quest-game", version: 1, theme, challenges: challenges || [], files },
  );
  return { game, media };
}

export function writeProject(
  { game, media },
  scenes,
  legacy = false,
  designs = game.theme.studio?.designs,
  library = game.theme.studio?.library,
) {
  const theme = { ...game.theme };
  delete theme.studio;
  if (!legacy)
    theme.studio = {
      version: 1,
      scenes,
      ...(designs && Object.keys(designs).length ? { designs } : {}),
      ...(library?.items.length ? { library: librarySchema.parse(library) } : {}),
    };
  const paths = new Set([...themeAssetPaths(theme), ...contentPaths(game.challenges)]);
  if (paths.size >= entryLimits.game) throw Error("Too many files for a game ZIP.");
  const files = {};
  for (const path of paths) {
    if (!media[path]) throw Error("Missing asset " + path);
    // Imported models and panoramas are named by their SHA-256 before they enter the project.
    const hash =
      game.files[path] ?? /^\/api\/assets\/([a-f0-9]{64})\.(?:glb|png|jpg|jpeg|webp)$/.exec(path)?.[1];
    if (!hash) throw Error("Missing checksum for " + path);
    files[path] = hash;
  }
  const manifest = strToU8(JSON.stringify({ ...game, theme, files }));
  checkEntrySize("game", "game.json", manifest.length);
  const entries = { "game.json": manifest };
  let size = manifest.length;
  for (const [path, data] of Object.entries(media)) {
    if (!paths.has(path)) continue;
    entries["assets" + path] = data;
    size += data.length;
  }
  if (size > GAME_PACK_LIMIT) throw Error("The enhanced game exceeds the server's ZIP limit.");
  const bytes = zipSync(entries, { level: 4 });
  if (bytes.length > GAME_PACK_LIMIT) throw Error("The compressed ZIP exceeds the server limit.");
  return bytes;
}

export function compile(game) {
  const { world, studio } = game.theme,
    engine = createWorld(world);
  const maps = world.maps.map((map) => {
    const { id } = map;
    const challenges = game.challenges.filter((c) => c.map === id);
    const entities = world.entities.filter((e) => e.map === id);
    const doors = [...world.transports, ...engine.portals].filter((t) => t.map === id);
    const anchors = [
      { kind: "spawn", name: "Player spawn", id: "spawn", location: map.spawn },
      ...doors.map((d) => ({ ...d, kind: "door", name: engine.mapName(d.to) })),
      ...challenges.map((c) => ({ ...c, kind: "challenge", name: c.object })),
      ...entities.map((e) => ({ ...e, kind: e.invisible ? "artifact" : "character" })),
    ];
    const grid = tiles(engine, id);
    const style = /garden|park|forest|green/i.test(map.name)
      ? "moss"
      : /cave|mine|furnace/i.test(map.name)
        ? "ember"
        : "polar";
    const scene = studio?.scenes.find((s) => s.map === id) || generateScene(engine, id, style);
    return {
      ...map,
      anchors,
      doors,
      challenges,
      entities,
      ...grid,
      scene: { ...scene, props: safeProps(grid.slots, scene.props) },
    };
  });
  return { maps, engine };
}

// Traverse actual tiles, stopping at portals. Bosses and visible characters
// occupy their whole footprints. Hidden artifacts require their exact tile.
export function audit({ maps, engine }) {
  const issues = [],
    reachable = new Set(),
    spatial = new Map();
  for (const m of maps) {
    const bosses = new Set(
      m.challenges
        .filter((c) => c.icon === "boss" && c.visibility !== "hidden")
        .flatMap((c) => challengeTiles(c).map((p) => key(p.x, p.y))),
    );
    const cells = [],
      seen = new Set();
    function enqueue(x, y) {
      if (engine.blocked(m.id, x, y) || bosses.has(key(x, y)) || seen.has(key(x, y))) return;
      seen.add(key(x, y));
      cells.push({ x, y });
    }
    enqueue(m.spawn.x, m.spawn.y);
    for (const p of cells) {
      if (engine.transitionAt(m.id, p.x, p.y)) continue;
      directions.forEach(([dx, dy]) => enqueue(p.x + dx, p.y + dy));
    }
    const canUse = cells.filter((p) => !engine.transitionAt(m.id, p.x, p.y));
    const accessible = new Set();
    for (const a of m.anchors) {
      if (a.visibility === "hidden") continue;
      const { x, y } = a.location;
      const ok =
        a.kind === "challenge"
          ? canUse.some((p) => challengeDistance(a, p) <= 2)
          : ["artifact", "character"].includes(a.kind)
            ? canUse.some((p) => entityInInteractionRange(a, m.id, p.x, p.y))
            : seen.has(key(x, y));
      if (ok) accessible.add(a);
      else issues.push({ map: m.id, message: "No interaction route to " + a.name });
    }
    spatial.set(m.id, accessible);
  }
  const earned = new Set(),
    keys = new Set(),
    phrases = new Set();
  reachable.add(engine.world.startMap);
  let changed = true;
  while (changed) {
    changed = false;
    for (const map of maps) {
      if (!reachable.has(map.id)) continue;
      for (const a of spatial.get(map.id)) {
        if (a.kind === "spawn") continue;
        if (a.kind === "door") {
          const lock = a.lock;
          if (
            lock &&
            !(lock.type === "key"
              ? keys.has(lock.color)
              : phrases.has(normalizeIncantation(lock.phrase)))
          )
            continue;
          if (!reachable.has(a.to)) {
            reachable.add(a.to);
            changed = true;
          }
        } else {
          const ref = a.kind === "challenge" ? a.id : "npe:" + a.id;
          if (earned.has(ref) || a.visibility === "hidden" || a.dependsOn?.some((id) => !earned.has(id)))
            continue;
          earned.add(ref);
          changed = true;
          a.nodes?.filter((n) => !n.choices.length).forEach((n) => earned.add(ref + ":" + n.id));
          a.rewards?.keys.forEach((k) => keys.add(k));
          a.rewards?.incantations.forEach((k) => phrases.add(normalizeIncantation(k)));
        }
      }
    }
  }
  for (const m of maps) {
    if (!reachable.has(m.id))
      issues.push({ map: m.id, message: "No unlocked route from the starting map." });
    else
      for (const a of spatial.get(m.id)) {
        if (a.visibility === "hidden" || a.kind === "spawn") continue;
        if (a.kind === "door") {
          if (
            a.lock &&
            !(a.lock.type === "key"
              ? keys.has(a.lock.color)
              : phrases.has(normalizeIncantation(a.lock.phrase)))
          )
            issues.push({ map: m.id, message: "Missing reward for the door to " + a.name });
        } else if (!earned.has(a.kind === "challenge" ? a.id : "npe:" + a.id))
          issues.push({ map: m.id, message: "Unmet prerequisites for " + a.name });
      }
  }
  return issues;
}
