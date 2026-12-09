import { CONTENT_PACK_LIMIT, THEME_PACK_LIMIT, IMAGE_FILE_LIMIT, CHALLENGE_FILE_LIMIT, MAX_SOUND_CLIPS, MIDI_FILE_LIMIT, PACK_IMPORT_REQUEST_LIMIT } from "../lib/pack-limits.mjs";
import { challengeLocationAvailable } from "../lib/challenge-placement.mjs";
import { validateProgressionDependencies } from "../lib/challenge-dependencies.mjs";
import { planChallengePlacement } from "../lib/challenge-placement.mjs";
import { gradingCompatible } from "./review.mjs";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { Document, parse, stringify } from "yaml";
import {
  parseTheme,
  defaultTheme,
  themeAssetPaths,
  mapThemeAssets,
} from "../lib/theme-schema.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { parseChallenges } from "../lib/config-schema.mjs";
import { SOUND_EVENTS, defaultSoundConfig } from "../lib/sound-events.mjs";
import { kitBase64 } from "./recreation-kit.mjs";
export const PACK_LIMIT = CONTENT_PACK_LIMIT;
export const assetTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mid: "audio/midi",
  midi: "audio/midi",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  zip: "application/zip",
  bin: "application/octet-stream",
  mp4: "video/mp4",
  webm: "video/webm",
};
export const assetKeyPattern =
  /^[a-f0-9]{64}\.(png|jpg|jpeg|webp|gif|mid|midi|wav|mp3|ogg|pdf|txt|csv|zip|bin|mp4|webm)$/;
let seed;
export function seedAsset(path) {
  seed ??= unzipSync(Uint8Array.from(atob(kitBase64), (c) => c.charCodeAt(0)));
  return seed["public" + path] || null;
}
function withBundledSounds(theme) {
  const sounds = theme.sounds;
  const bundled = [
    ["Agentic Circuit", "cpu", "/themes/agentic-circuit/audio/sounds"],
    ["North Pole Quest", "snowflake", "/audio/sounds/north-pole"],
    ["Halloween Hollow", "compass", "/themes/halloween/audio/sounds"],
    ["Solstice Vanguard", "snowflake", "/themes/solstice-vanguard/audio/sounds"],
    ["Environment Development: Launch Protocol", "cpu", "/themes/agentic-circuit/audio/sounds"],
    ["Dynamic SRE Part 1: Breakpoint Rebellion", "cpu", "/themes/agentic-circuit/audio/sounds"],
  ];
  const base = bundled.find(([title, badge]) => theme.title === title && theme.badge === badge)?.[2];
  if (!base || !Array.isArray(theme.world?.maps)) return theme;
  if (sounds && (sounds.clips?.length || Object.keys(sounds.maps || {}).length || Object.keys(sounds.events || {}).length)) {
    // Add newly introduced cues to older built-in themes without replacing
    // explicit None, custom clips, or per-event volumes (including zero).
    const addedEvents = new Set(["footsteps", "npcEmojiUnlocked", "highFive", "doubleWow"]);
    const bundledPaths = sounds.clips?.some(clip => clip.src.startsWith(`${base}/`));
    const originalEvents = SOUND_EVENTS.filter(event => !addedEvents.has(event.id));
    const importedBuiltIn = sounds.clips?.length >= originalEvents.length &&
      originalEvents.every(event => Object.hasOwn(sounds.events || {}, event.id));
    if (!bundledPaths && !importedBuiltIn) return theme;
    const clips = [...sounds.clips], events = {...sounds.events};
    for (const event of SOUND_EVENTS.filter(event => addedEvents.has(event.id))) {
      if (Object.hasOwn(events, event.id)) continue;
      const src = `${base}/${event.id}.wav`;
      if (!clips.some(clip => clip.src === src)) {
        if (clips.length >= MAX_SOUND_CLIPS) continue;
        clips.push({name:event.label,src,source:"theme"});
      }
      events[event.id] = src;
    }
    return { ...theme, sounds: {...sounds,clips,events} };
  }
  return { ...theme, sounds: { ...defaultSoundConfig(base, theme.world.maps.map(map => map.id)), ...(sounds?.volumes ? { volumes: sounds.volumes } : {}) } };
}
const parsedThemes = new WeakMap();
export async function activeTheme(db, config) {
  const row = await db
    .prepare("SELECT payload,revision FROM theme_catalog WHERE id='active'")
    .bind()
    .first();
  let cached = parsedThemes.get(db);
  if (!cached || cached.payload !== row?.payload || cached.revision !== (row?.revision || 0) || cached.config !== config) {
    cached = {payload:row?.payload, revision:row?.revision || 0, config,
      theme:row ? parseTheme(withBundledSounds(JSON.parse(row.payload)), {allowLegacyAudio:true}) : defaultTheme(config)};
    parsedThemes.set(db, cached);
  }
  // Requests may build mutable drafts. Never share a cached object with a writer.
  return {theme:structuredClone(cached.theme), revision:cached.revision};
}
export async function readAsset(path, store, readBase = seedAsset) {
  if (path.startsWith("/api/assets/")) {
    const key = path.slice("/api/assets/".length);
    if (!assetKeyPattern.test(key)) return null;
    return store ? await store.get(key) : null;
  }
  return readBase(path);
}
export function themeContentValid(theme, challenges) {
  validateProgressionDependencies(challenges, theme.world.entities || []);
  const w = createWorld(theme.world);
  for (const c of challenges)
    if (!challengeLocationAvailable(w, challenges, c.map, c.location.x, c.location.y, c.id, c))
      throw Error(
        `Challenge ${c.id} is not on reachable ground in theme map ${c.map}. Import a matching content pack alongside this theme, or move/remove the challenge first.`,
      );
}
export const contentPaths = (cs) => [
  ...new Set(
    cs
      .flatMap((c) => [...c.downloads.map((d) => d.url), c.discoveryVideo, c.solveVideo])
      .filter((p) => p?.startsWith("/")),
  ),
];
async function packageAssets(entries, paths, store, readBase, limit = CONTENT_PACK_LIMIT) {
  let total = Object.values(entries).reduce((size, bytes) => size + bytes.length, 0);
  for (const path of paths) {
    const bytes = await readAsset(path, store, readBase);
    if (!bytes) throw Error(`Missing local asset: ${path}`);
    total += bytes.length;
    if (total > limit) throw Error(`Assets exceed the ${limit / 1048576} MB pack limit.`);
    entries["assets" + path] = bytes;
  }
}
function themeManifest(theme) {
  const bytes = strToU8(stringify(theme));
  if (bytes.length <= CHALLENGE_FILE_LIMIT) return bytes;
  // Dense painted maps can exceed the manifest limit in block-style YAML.
  // Flow style keeps each ground tile list compact while preserving its structure.
  const doc = new Document(theme, { aliasDuplicateObjects: false });
  for (const [index, map] of theme.world.maps.entries()) {
    if (!map.ground) continue;
    doc.getIn(["world", "maps", index, "ground"]).flow = true;
  }
  return strToU8(doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
}
export async function exportPack(kind, state, store, readBase) {
  const entries = {};
  if (kind === "theme") {
    entries["theme.yaml"] = themeManifest(state.theme);
    await packageAssets(entries, themeAssetPaths(state.theme), store, readBase, THEME_PACK_LIMIT);
  } else {
    entries["content.yaml"] = strToU8(
      stringify({
        format: "quest-content",
        version: 1,
        challenges: state.challenges,
      }),
    );
    await packageAssets(
      entries,
      contentPaths(state.challenges),
      store,
      readBase,
    );
  }
  const archive = zipSync(entries, { level: 6 });
  const limit = kind === "theme" ? THEME_PACK_LIMIT : CONTENT_PACK_LIMIT;
  if (archive.length > limit) throw Error(`The ${kind} ZIP must be at most ${limit / 1048576} MB.`);
  return new Response(archive, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="quest-${kind}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
async function unpack(file, kind) {
  const limit = kind === "theme" ? THEME_PACK_LIMIT : CONTENT_PACK_LIMIT;
  if (file.size > limit) throw Error(`The ${kind} ZIP must be at most ${limit / 1048576} MB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const filename = kind === "theme" ? "theme.yaml" : "content.yaml";
  const entryLimit = kind === "theme" ? 1024 : 250;
  let size = 0;
  const names = new Set();
  // A large theme only needs its manifest in memory until we stage its referenced assets.
  const entries = unzipSync(bytes, {
    filter: (f) => {
      if (
        names.size >= entryLimit ||
        names.has(f.name) ||
        f.name.split("/").includes("..") ||
        f.name.includes("//")
      )
        throw Error("Invalid/duplicate ZIP entry path or too many files.");
      names.add(f.name);
      size += f.originalSize;
      if (size > limit) throw Error(`Expanded ${kind} ZIP exceeds ${limit / 1048576} MB.`);
      const fileLimit = kind === "theme" && /\.(png|jpe?g|webp|gif)$/i.test(f.name) ? IMAGE_FILE_LIMIT
        : kind === "theme" && /\.midi?$/i.test(f.name) ? MIDI_FILE_LIMIT
        : CHALLENGE_FILE_LIMIT;
      if (f.originalSize > fileLimit)
        throw Error(`A file in the ${kind} ZIP exceeds its ${fileLimit / 1048576} MB limit: ${f.name}`);
      if (![0, 8].includes(f.compression) || (f.compression === 0 && f.size !== f.originalSize))
        throw Error("Invalid ZIP compression or entry size.");
      if (
        f.name === "assets/" ||
        /^assets\/(?:[a-zA-Z0-9_.-]+\/)+$/.test(f.name) ||
        f.name === ".DS_Store" ||
        f.name.endsWith("/.DS_Store") ||
        f.name.startsWith("__MACOSX/")
      )
        return false;
      if (!/^([a-z]+\.yaml|assets\/[a-zA-Z0-9_./-]+)$/.test(f.name))
        throw Error("Invalid ZIP entry path.");
      if (f.name !== filename && !f.name.startsWith("assets/"))
        throw Error(`This is not a ${kind} pack. Expected ${filename} and assets/.`);
      return f.name === filename;
    },
  });
  if (!entries[filename])
    throw Error(
      `This is not a ${kind} pack. Expected ${filename} and assets/.`,
    );
  const raw = parse(strFromU8(entries[filename]));
  let value;
  if (kind === "theme") value = parseTheme(raw);
  else {
    if (
      raw?.format !== "quest-content" ||
      raw?.version !== 1 ||
      Object.keys(raw).some(
        (k) => !["format", "version", "challenges"].includes(k),
      )
    )
      throw Error("Unsupported content manifest.");
    value = parseChallenges(
      stringify({ challenges: raw.challenges }),
      null,
      true,
    );
  }
  return {
    value,
    read(name) {
      if (!names.has(name)) return null;
      return unzipSync(bytes, { filter: entry => entry.name === name })[name];
    },
  };
}
export function assertAsset(bytes, ext) {
  const text = (a, b) => String.fromCharCode(...bytes.slice(a, b));
  if (
    (ext === "png" &&
      ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) ||
    (["jpg", "jpeg"].includes(ext) &&
      !(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)) ||
    (ext === "gif" && !["GIF87a", "GIF89a"].includes(text(0, 6))) ||
    (ext === "webp" && !(text(0, 4) === "RIFF" && text(8, 12) === "WEBP")) ||
    (["mid", "midi"].includes(ext) &&
      !(text(0, 4) === "MThd" && bytes.length >= 14)) ||
    (ext === "wav" && !(text(0, 4) === "RIFF" && text(8, 12) === "WAVE")) ||
    (ext === "mp3" && !(text(0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224))) ||
    (ext === "ogg" && text(0, 4) !== "OggS") ||
    (ext === "pdf" && text(0, 5) !== "%PDF-") ||
    (ext === "zip" && text(0, 2) !== "PK")
    || (ext === "mp4" && !(bytes.length >= 12 && text(4, 8) === "ftyp"))
    || (ext === "webm" && ![0x1a, 0x45, 0xdf, 0xa3].every((v, i) => bytes[i] === v))
  )
    throw Error("Asset bytes do not match their file extension.");
  if (["txt", "csv"].includes(ext))
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
async function stage(pack, kind, store) {
  const paths =
      kind === "theme" ? themeAssetPaths(pack.value) : contentPaths(pack.value),
    rewrite = new Map();
  for (const path of paths) {
    const bytes = pack.read("assets" + path),
      extRaw = path.split(".").pop().toLowerCase(),
      ext = kind === "content" && !assetTypes[extRaw] ? "bin" : extRaw;
    if (!bytes) throw Error(`Pack is missing asset ${path}`);
    if (
      !assetTypes[ext] ||
      (kind === "theme" &&
        !["png", "jpg", "jpeg", "webp", "gif", "mid", "midi", "wav", "mp3", "ogg"].includes(ext))
    )
      throw Error(`Unsupported asset type: ${ext}`);
    assertAsset(bytes, ext);
    if (!store) throw Error("Asset storage is unavailable.");
    const digest = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (b) => b.toString(16).padStart(2, "0"),
      ).join(""),
      key = digest + "." + ext;
    await store.put(key, bytes, assetTypes[ext]);
    rewrite.set(path, "/api/assets/" + key);
  }
  if (kind === "theme") {
    const mapped = mapThemeAssets(pack.value, (p) => rewrite.get(p));
    return {
      ...mapped,
      media: pack.value.media.map(item => ({ ...item, src: rewrite.get(item.src), source: "theme" })),
      sounds: { ...mapped.sounds, clips: mapped.sounds.clips.map(item => ({ ...item, source: "theme" })) },
    };
  }
  return pack.value.map((c) => ({
    ...c,
    discoveryVideo: rewrite.get(c.discoveryVideo) || c.discoveryVideo,
    solveVideo: rewrite.get(c.solveVideo) || c.solveVideo,
    downloads: c.downloads.map((d) => ({
      ...d,
      url: rewrite.get(d.url) || d.url,
      ...(rewrite.has(d.url) && !d.filename
        ? { filename: d.url.split("/").pop() }
        : {}),
    })),
  }));
}
export async function importPacks(
  req,
  { db, config, theme, themeRevision, challenges, contentRevision, store, preservePlacements = false },
  kind,
) {
  if (!req.body) throw Error("Select a ZIP pack.");
  const limitError = () => Error(`Import request exceeds ${PACK_IMPORT_REQUEST_LIMIT / 1048576} MB.`);
  if (Number(req.headers.get("content-length")) > PACK_IMPORT_REQUEST_LIMIT) throw limitError();
  let length = 0;
  const body = req.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      length += chunk.length;
      if (length > PACK_IMPORT_REQUEST_LIMIT) throw limitError();
      controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: req.headers }).formData(),
    file = form.get("file"),
    paired = form.get("content");
  if (!file || typeof file.arrayBuffer !== "function")
    throw Error("Select a ZIP pack.");
  if (
    Number(form.get("themeRevision")) !== themeRevision ||
    Number(form.get("contentRevision")) !== contentRevision
  )
    throw Error(
      "The theme or challenges changed. Refresh this page before importing.",
    );
  const primary = await unpack(file, kind),
    secondary =
      paired && typeof paired.arrayBuffer === "function" && paired.size
        ? await unpack(paired, "content")
        : null;
  const nextTheme = kind === "theme" ? primary.value : theme,
    nextContent =
      kind === "content" ? primary.value : secondary?.value || challenges;
  validateProgressionDependencies(nextContent, nextTheme.world.entities || []);
  const placement = planChallengePlacement(nextTheme, nextContent);
  if (preservePlacements && (placement.moved.length || placement.excluded.length))
    throw Error("This update cannot move or exclude challenges.");
  await gradingCompatible(db, challenges, nextContent);
  const ids = new Set(nextTheme.characters.filter(c => c.appearanceFor !== "entity").map((c) => c.id)),
    accounts = (
      await db.prepare("SELECT username,hero FROM students").bind().all()
    ).results;
  if (
    kind === "theme" &&
    (accounts.some((a) => !ids.has(a.hero)) ||
      config.accounts.users.some((a) => a.hero && !ids.has(a.hero)))
  )
    throw Error(
      "The theme must retain player appearances used by existing accounts. Reassign those accounts before removing or changing an appearance to entity-only.",
    );
  if (placement.excluded.length && form.get("dropOverflow") !== "true")
    return {
      needsDecision: true,
      placement: {
        moved: placement.moved,
        excluded: placement.excluded,
        kept: placement.challenges.length,
      },
    };
  if (kind === "content") primary.value = placement.challenges;
  else if (secondary) secondary.value = placement.challenges;
  themeContentValid(nextTheme, placement.challenges);
  // Immutable assets are written first. A failed import leaves the active theme/content unchanged.
  const appliedTheme =
      kind === "theme" ? await stage(primary, "theme", store) : null,
    appliedContent =
      kind === "content"
        ? await stage(primary, "content", store)
        : secondary
          ? await stage(secondary, "content", store)
          : placement.moved.length || placement.excluded.length
            ? placement.challenges
            : null;
  return commitCatalogs({db, themeRevision, contentRevision}, {theme:appliedTheme, content:appliedContent, placement});
}

// Used by validated map edits and pack imports; both catalogs commit atomically.
export async function commitCatalogs({db, themeRevision, contentRevision}, {theme:appliedTheme = null, content:appliedContent = null, placement = {moved:[], excluded:[], challenges:[]}}) {
  const statements = [];
  if (appliedTheme)
    statements.push(
      db
        .prepare(
          "INSERT INTO theme_catalog(id,payload,revision) SELECT 'active',?,? WHERE COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=? AND COALESCE((SELECT revision FROM challenge_catalog WHERE id='active'),0)=? ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,revision=excluded.revision",
        )
        .bind(
          JSON.stringify(appliedTheme),
          themeRevision + 1,
          themeRevision,
          contentRevision,
        ),
    );
  if (appliedContent)
    statements.push(
      db
        .prepare(
          `INSERT INTO challenge_catalog(id,payload,revision) SELECT 'active',?,? WHERE COALESCE((SELECT revision FROM challenge_catalog WHERE id='active'),0)=? AND COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=? ${appliedTheme ? "AND changes()=1" : ""} ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,revision=excluded.revision`,
        )
        .bind(
          JSON.stringify(appliedContent),
          contentRevision + 1,
          contentRevision,
          appliedTheme ? themeRevision + 1 : themeRevision,
        ),
    );
  const results = await db.batch(statements);
  if (results.some((r) => !(r.meta?.changes ?? r.changes)))
    throw Error(
      "Another admin changed the packs while importing. Refresh and try again.",
    );
  return {
    placement: {
      moved: placement.moved,
      excluded: placement.excluded,
      kept: placement.challenges.length,
    },
    themeRevision: themeRevision + (appliedTheme ? 1 : 0),
    contentRevision: contentRevision + (appliedContent ? 1 : 0),
  };
}
