import { DEFAULT_ADMIN_SPRITE } from "../lib/administrator-appearance.mjs";
import { themeBossStyles } from "../lib/challenge-icon.mjs";
import { FULL_BACKUP_LIMIT, GAME_PACK_LIMIT, CONTENT_PACK_LIMIT, THEME_PACK_LIMIT, IMAGE_FILE_LIMIT, CHALLENGE_FILE_LIMIT, MAX_SOUND_CLIPS, MIDI_FILE_LIMIT, PACK_IMPORT_REQUEST_LIMIT } from "../lib/pack-limits.mjs";
import { challengeLocationAvailable } from "../lib/challenge-placement.mjs";
import { validateProgressionDependencies } from "../lib/challenge-dependencies.mjs";
import { planChallengePlacement } from "../lib/challenge-placement.mjs";
import { gradingCompatible } from "./review.mjs";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { Document, parse, stringify } from "yaml";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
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
    ["Doom’s Winter Dominion", "snowflake", "/themes/doom-holiday/audio/sounds"],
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
const markdown = unified().use(remarkParse).use(remarkGfm);
// Only local files are portable. Ignore routes, external sites, code samples
// and unused reference definitions. Keep the original Markdown formatting.
function mapMarkdownFiles(text, mapPath) {
  if (!text?.includes("/")) return text;
  const definitions = new Map(), references = new Set(), edits = [];
  function link(node) {
    const path = node.url.split(/[?#]/, 1)[0];
    const upload = path.startsWith("/api/assets/") && assetKeyPattern.test(path.slice(12));
    const local = /^\/(?!api\/)(?:[\w.-]+\/)*[\w.-]+\.[\w-]+$/.test(path) &&
      !path.split("/").some(part => part === "." || part === "..");
    if (!upload && !local) return;
    const next = mapPath(path);
    if (next === path) return;
    const {start, end} = node.position;
    const source = text.slice(start.offset, end.offset);
    // Locate the destination after the label, even if the label also names the file.
    const labelEnd = node.children?.at(-1)?.position.end.offset ?? start.offset;
    const delimiter = node.type === "definition" ? "]:" : "](";
    const marker = source.indexOf(delimiter, labelEnd - start.offset);
    const index = source.indexOf(path, marker + 2);
    if (marker < 0 || index < 0) throw Error(`Cannot relocate Markdown file ${path}.`);
    edits.push({offset:start.offset + index, length:path.length, next});
  }
  function visit(node) {
    if (node.type === "link" || node.type === "image") link(node);
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
    if (node.type === "linkReference" || node.type === "imageReference")
      references.add(node.identifier);
    node.children?.forEach(visit);
  }
  visit(markdown.parse(text));
  for (const id of references) if (definitions.has(id)) link(definitions.get(id));
  for (const edit of edits.sort((a,b) => b.offset - a.offset))
    text = text.slice(0, edit.offset) + edit.next + text.slice(edit.offset + edit.length);
  return text;
}
function contentAssets(challenges) {
  const paths = new Set(), inline = new Set();
  function collect(path) {
    paths.add(path);
    if (path.startsWith("/api/assets/")) inline.add(path);
    return path;
  }
  for (const c of challenges) {
    for (const path of [...c.downloads.map(d => d.url), c.discoveryVideo, c.solveVideo])
      if (path?.startsWith("/")) paths.add(path);
    mapMarkdownFiles(c.text, collect);
    for (const hint of c.hints || []) mapMarkdownFiles(hint.text, collect);
  }
  return { paths, inline };
}
export const contentPaths = challenges => [...contentAssets(challenges).paths];
const packLimits = { theme: THEME_PACK_LIMIT, content: CONTENT_PACK_LIMIT, game: GAME_PACK_LIMIT, backup: FULL_BACKUP_LIMIT };
const entryLimits = { theme: 1024, content: 250, game: 1274, backup: 25000 };
async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    b => b.toString(16).padStart(2, "0")).join("");
}
function checkEntrySize(kind, name, size) {
  const limit = name === "game.json" ? CONTENT_PACK_LIMIT
    : kind !== "content" && /\.(png|jpe?g|webp|gif)$/i.test(name) ? IMAGE_FILE_LIMIT
    : kind !== "content" && /\.midi?$/i.test(name) ? MIDI_FILE_LIMIT
    : CHALLENGE_FILE_LIMIT;
  if (size > limit)
    throw Error(`${name} exceeds the ${limit / 1048576} MB file limit for a ${kind} ZIP.`);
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
// Explicit artwork keeps a copy independent of the destination's defaults.
// Older backups may predate an asset, so only use defaults present in the ZIP.
export function withDefaultArtwork(theme, available = () => true) {
  const adminSprite = theme.adminSprite || (available(DEFAULT_ADMIN_SPRITE) ? DEFAULT_ADMIN_SPRITE : null);
  const bossSprites = Object.fromEntries(themeBossStyles(theme)
    .filter(style => theme.bossSprites?.[style.id] || available(style.sprite))
    .map(style => [style.id, style.sprite]));
  return {...theme, adminSprite, bossSprites};
}
export async function exportPack(kind, state, store, readBase) {
  const limit = packLimits[kind];
  const {challenges} = state;
  let {theme} = state;
  const files = Object.create(null);
  if (kind === "game") {
    theme = withDefaultArtwork(theme);
    themeContentValid(theme, challenges);
  }
  const paths = new Set([
    ...(kind === "content" ? [] : themeAssetPaths(theme)),
    ...(kind === "theme" ? [] : contentPaths(challenges)),
  ]);
  if (paths.size + 1 > entryLimits[kind])
    throw Error(`The ${kind} ZIP exceeds ${entryLimits[kind]} entries. Use a full backup to keep all files.`);
  const entries = {};
  let total = 0;
  function add(name, bytes) {
    checkEntrySize(kind, name, bytes.length);
    total += bytes.length;
    if (total > limit) throw Error(`Assets exceed the ${limit / 1048576} MB pack limit. Use a full backup to keep all files.`);
    entries[name] = bytes;
  }
  for (const path of paths) {
    const bytes = await readAsset(path, store, readBase);
    if (!bytes) throw Error(`Missing local asset: ${path}`);
    add("assets" + path, bytes);
    if (kind === "game") {
      files[path] = await sha256(bytes);
      if (path.startsWith("/api/assets/") && path.slice(12, 76) !== files[path])
        throw Error(`Stored file ${path} failed checksum verification.`);
    }
  }
  if (kind === "game")
    add("game.json", strToU8(JSON.stringify({format:"quest-game", version:1, theme, challenges, files})));
  else if (kind === "theme") add("theme.yaml", themeManifest(theme));
  else add("content.yaml", strToU8(stringify({format:"quest-content", version:1, challenges})));
  const archive = zipSync(entries, { level: 6 });
  if (archive.length > limit) throw Error(`The ${kind} ZIP must be at most ${limit / 1048576} MB.`);
  return new Response(archive, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(archive.byteLength),
      "Content-Disposition": `attachment; filename="quest-${kind}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
export async function openArchive(file, kind) {
  const limit = packLimits[kind];
  if (file.size > limit) throw Error(`The ${kind} ZIP must be at most ${limit / 1048576} MB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const filename = kind === "backup" ? "backup.json" : kind === "game" ? "game.json" : kind + ".yaml";
  let size = 0;
  const names = new Set();
  // A large theme only needs its manifest in memory until we stage its referenced assets.
  const entries = unzipSync(bytes, {
    filter: (f) => {
      if (
        names.size >= entryLimits[kind] ||
        names.has(f.name) || f.name.startsWith("/") || /[\\\0]/.test(f.name) ||
        f.name.split("/").includes("..") ||
        f.name.includes("//")
      )
        throw Error("Invalid/duplicate ZIP entry path or too many files.");
      names.add(f.name);
      size += f.originalSize;
      if (size > limit) throw Error(`Expanded ${kind} ZIP exceeds ${limit / 1048576} MB.`);
      if (kind !== "backup") checkEntrySize(kind, f.name, f.originalSize);
      if (![0, 8].includes(f.compression) || (f.compression === 0 && f.size !== f.originalSize))
        throw Error("Invalid ZIP compression or entry size.");
      if (kind === "backup") return f.name === filename;
      if (
        f.name === "assets/" ||
        /^assets\/(?:[a-zA-Z0-9_.-]+\/)+$/.test(f.name) ||
        f.name === ".DS_Store" ||
        f.name.endsWith("/.DS_Store") ||
        f.name.startsWith("__MACOSX/")
      )
        return false;
      if (f.name !== filename && !/^([a-z]+\.yaml|assets\/[a-zA-Z0-9_./-]+)$/.test(f.name))
        throw Error("Invalid ZIP entry path.");
      if (f.name !== filename && !f.name.startsWith("assets/"))
        throw Error(`This is not a ${kind} pack. Expected ${filename} and assets/.`);
      return f.name === filename;
    },
  });
  if (kind === "backup" && !entries[filename]) throw Error("Missing backup.json. Select the original full backup ZIP.");
  if (!entries[filename])
    throw Error(
      `This is not a ${kind} pack. Expected ${filename} and assets/.`,
    );
  return {
    source: strFromU8(entries[filename]),
    names,
    read(name) {
      if (!names.has(name)) return null;
      return unzipSync(bytes, { filter: entry => entry.name === name })[name];
    },
  };
}
async function unpack(file, kind) {
  const {source, names, read} = await openArchive(file, kind);
  const raw = kind === "game" ? JSON.parse(source) : parse(source);
  let value;
  if (kind === "game") {
    if (raw?.format !== "quest-game" || raw.version !== 1 || !raw.files ||
        typeof raw.files !== "object" || Array.isArray(raw.files))
      throw Error("Unsupported game manifest.");
    const theme = parseTheme(raw.theme, {allowLegacyAudio:true});
    const challenges = parseChallenges(stringify({ challenges: raw.challenges }), theme.world.maps.map(m => m.id));
    const paths = new Set([...themeAssetPaths(theme), ...contentPaths(challenges)]);
    if (paths.size !== Object.keys(raw.files).length ||
        [...paths].some(path => !names.has("assets" + path) || !/^[a-f0-9]{64}$/.test(raw.files[path])))
      throw Error("The game ZIP is missing a required file or checksum.");
    value = {theme, challenges};
  } else if (kind === "theme") value = parseTheme(raw);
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
    files: kind === "game" ? raw.files : null,
    portable: kind === "game",
    read,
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
export async function stageStoredUpload(key, bytes, store) {
  if (!bytes || !assetKeyPattern.test(key) || await sha256(bytes) !== key.split(".")[0])
    throw Error("An archived upload is missing or failed checksum verification.");
  const ext = key.split(".")[1];
  assertAsset(bytes, ext);
  if (!store) throw Error("Asset storage is unavailable.");
  await store.put(key, bytes, assetTypes[ext]);
}
export async function stage(pack, kind, store, rewrite = new Map()) {
  const { paths, inline } = kind === "theme"
    ? { paths: themeAssetPaths(pack.value) }
    : contentAssets(pack.value);
  for (const path of paths) {
    if (rewrite.has(path)) continue;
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
    const digest = await sha256(bytes), key = digest + "." + ext;
    if ((pack.files && pack.files[path] !== digest) ||
        (pack.portable && path.startsWith("/api/assets/") && path !== "/api/assets/" + key))
      throw Error(`The file ${path} does not match the ZIP checksum.`);
    // Uploaded Markdown URLs stay intact, so the content must match their keys.
    if (inline?.has(path) && path !== "/api/assets/" + key)
      throw Error(`File does not match its Markdown upload URL: ${path}`);
    await store.put(key, bytes, assetTypes[ext]);
    rewrite.set(path, "/api/assets/" + key);
  }
  if (kind === "theme") {
    const mapped = mapThemeAssets(pack.value, (p) => rewrite.get(p));
    // An upload and a bundled cue can have identical bytes under different
    // paths. Both assignments now point to one file. Keep the uploaded name.
    const clips = new Map();
    for (const clip of mapped.sounds.clips) {
      if (!clips.has(clip.src) || clip.source === "upload")
        clips.set(clip.src, pack.portable ? clip : { ...clip, source: "theme" });
    }
    return {
      ...mapped,
      media: pack.portable ? mapped.media : mapped.media.map(item => ({ ...item, source: "theme" })),
      sounds: { ...mapped.sounds, clips: [...clips.values()] },
    };
  }
  const relocate = path => rewrite.get(path) || path;
  return pack.value.map((c) => ({
    ...c,
    text: mapMarkdownFiles(c.text, relocate),
    hints: c.hints.map(hint => ({...hint, text:mapMarkdownFiles(hint.text, relocate)})),
    discoveryVideo: rewrite.get(c.discoveryVideo) || c.discoveryVideo,
    solveVideo: rewrite.get(c.solveVideo) || c.solveVideo,
    downloads: c.downloads.map((d) => ({
      ...d,
      url: rewrite.get(d.url) || d.url,
      ...(rewrite.has(d.url) && !d.filename && (!pack.portable || rewrite.get(d.url) !== d.url)
        ? { filename: d.url.split("/").pop() }
        : {}),
    })),
  }));
}
export async function readImportForm(req, {themeRevision, contentRevision}, limit) {
  if (!req.body) throw Error("Select a ZIP pack.");
  const limitError = () => Error(`Import request exceeds ${limit / 1048576} MB.`);
  if (Number(req.headers.get("content-length")) > limit) throw limitError();
  let length = 0;
  const body = req.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      length += chunk.length;
      if (length > limit) throw limitError();
      controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: req.headers }).formData(),
    file = form.get("file"),
    paired = form.get("content");
  if (!file || typeof file.arrayBuffer !== "function")
    throw Error("Select a ZIP pack.");
  if (
    !form.has("themeRevision") || !form.has("contentRevision") ||
    Number(form.get("themeRevision")) !== themeRevision ||
    Number(form.get("contentRevision")) !== contentRevision
  )
    throw Error(
      "The theme or challenges changed. Refresh this page before importing.",
    );
  return {form, file, paired};
}
export async function importPacks(req, context, kind) {
  const {form, file, paired} = await readImportForm(req, context, PACK_IMPORT_REQUEST_LIMIT);
  const selection = kind === "game" ? form.get("selection") ?? "game" : kind;
  if (!["game", "content", "theme"].includes(selection)) throw Error("Choose a world or challenges.");
  if (paired && kind !== "theme") throw Error("Only theme packs accept a matching challenge ZIP.");
  const pack = await unpack(file, kind);
  const matching = paired && typeof paired.arrayBuffer === "function" && paired.size
    ? await unpack(paired, "content") : null;
  return applyPack(context, form, pack, selection, matching);
}
export async function applyPack(
  {db, theme, config, challenges, themeRevision, contentRevision, store, preservePlacements = false},
  form, pack, selection, matching = null,
) {
  const game = selection === "game";
  const replacesTheme = selection !== "content";
  const primary = pack.portable
    ? {...pack, value: replacesTheme ? pack.value.theme : pack.value.challenges} : pack;
  const secondary = game ? {...pack, value:pack.value.challenges} : matching;
  const nextTheme = replacesTheme ? primary.value : theme,
    nextContent =
      !replacesTheme ? primary.value : secondary?.value || challenges;
  validateProgressionDependencies(nextContent, nextTheme.world.entities || []);
  const placement = planChallengePlacement(nextTheme, nextContent);
  if ((game || preservePlacements) && (placement.moved.length || placement.excluded.length))
    throw Error("This update cannot move or exclude challenges.");
  await gradingCompatible(db, challenges, nextContent);
  const ids = new Set(nextTheme.characters.filter(c => c.appearanceFor !== "entity").map((c) => c.id)),
    accounts = (
      await db.prepare("SELECT username,hero FROM students").bind().all()
    ).results;
  if (
    replacesTheme &&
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
  if (!replacesTheme) primary.value = placement.challenges;
  else if (secondary) secondary.value = placement.challenges;
  themeContentValid(nextTheme, placement.challenges);
  // Immutable assets are written first. A failed import leaves the active theme/content unchanged.
  const shared = game ? new Map() : undefined;
  const appliedTheme =
      replacesTheme ? await stage(primary, "theme", store, shared) : null,
    appliedContent =
      !replacesTheme
        ? await stage(primary, "content", store)
        : secondary
          ? await stage(secondary, "content", store, shared)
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
