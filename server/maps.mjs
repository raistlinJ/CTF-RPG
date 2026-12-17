import { mapGrid } from "../lib/map-grid.mjs";
import { z } from "zod";
import { lockSchema } from "../lib/inventory.mjs";
import { entitiesSchema } from "../lib/non-player-entities.mjs";
import { challengeLocationAvailable } from "../lib/challenge-placement.mjs";
import { createWorld, themePortals } from "../lib/world-data.mjs";
import { parseTheme, themeAssetPaths, transportsSchema } from "../lib/theme-schema.mjs";
import { commitCatalogs, themeContentValid, assertAsset, assetTypes } from "./packs.mjs";
import { assetSize } from "./asset-size.mjs";
import { IMAGE_FILE_LIMIT, MAP_UPLOAD_REQUEST_LIMIT, MAX_CHALLENGES, MAX_THEME_PORTAL_OVERRIDES, THEME_PACK_LIMIT } from "../lib/pack-limits.mjs";
import { validateProgressionDependencies } from "../lib/challenge-dependencies.mjs";

export async function updateMap(req, state) {
  const reader = req.body?.getReader();
  if (!reader) throw Error("Select a map.");
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAP_UPLOAD_REQUEST_LIMIT) {
      await reader.cancel();
      throw Error(`Map upload exceeds ${MAP_UPLOAD_REQUEST_LIMIT / 1048576} MB. Images must be at most ${IMAGE_FILE_LIMIT / 1048576} MB.`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const form = await new Request(req.url, {
    method: "POST",
    headers: req.headers,
    body: bytes,
  }).formData();
  if (
    Number(form.get("themeRevision")) !== state.themeRevision ||
    Number(form.get("contentRevision")) !== state.contentRevision
  )
    throw Error(
      "The theme or challenges changed. Reload before saving the map.",
    );
  const patch = JSON.parse(String(form.get("map"))),
    next = structuredClone(state.theme);
  const action = form.get("action");
  if (action && !["restore", "replace-artwork", "reset-artwork", "update-entities"].includes(action))
    throw Error("Unknown map action.");
  const restoring = action === "restore";
  const artworkOnly = action === "replace-artwork" || action === "reset-artwork";
  const entitiesOnly = action === "update-entities";
  const isolated = artworkOnly || entitiesOnly;
  if (isolated) {
    z.object({ id: z.string() }).strict().parse(patch);
    const allowed = ["action", "map", "themeRevision", "contentRevision", ...(entitiesOnly ? ["entities"] : []), ...(action === "replace-artwork" ? ["image"] : [])];
    if ([...form.keys()].some(key => !allowed.includes(key)))
      throw Error("This update cannot change other map settings or placements.");
  }
  if (!isolated && !Array.isArray(patch.ground) && !(restoring && patch.ground === null))
    throw Error("Specify walkable ground tiles.");
  const index = next.world.maps.findIndex((m) => m.id === patch.id);
  if (index < 0) throw Error("Unknown map.");
  if (!isolated) {
    if (
      Object.keys(patch).some(
        (k) =>
          !(
            restoring
              ? [
                  "id",
                  "name",
                  "gridScale",
                  "bounds",
                  "spawn",
                  "ground",
                  "background",
                  "music",
                  "originalBackground",
                  "exit",
                  "floor",
                  "wall",
                  "obstacles",
                ]
              : ["id", "name", "gridScale", "bounds", "spawn", "ground", "music"]
          ).includes(k),
      )
    )
      throw Error("Unsupported map setting.");
    next.world.maps[index] = {
      ...next.world.maps[index],
      ...patch,
      obstacles: restoring ? patch.obstacles : [],
    };
    if (restoring && !Object.hasOwn(patch, "gridScale")) delete next.world.maps[index].gridScale;
    if (restoring && !Object.hasOwn(patch, "originalBackground"))
      delete next.world.maps[index].originalBackground;
    if (form.has("transports")) {
      const requested = transportsSchema.parse(JSON.parse(String(form.get("transports"))));
      const before = state.theme.world.transports || [];
      if (
        JSON.stringify(requested.filter((t) => t.map !== patch.id)) !==
        JSON.stringify(before.filter((t) => t.map !== patch.id))
      )
        throw Error("Edit transport tiles from their source map.");
      next.world.transports = requested;
    }
    if (form.has("portalOverrides")) {
      const requested = z
        .array(
          z
            .object({
              id: z.string(),
              location: z.object({ x: z.number(), y: z.number() }).strict(),
              to: z.string(),
              lock: lockSchema.nullable().optional(),
            })
            .strict(),
        )
        .max(MAX_THEME_PORTAL_OVERRIDES)
        .parse(JSON.parse(String(form.get("portalOverrides"))));
      const defaults = themePortals({
        ...state.theme.world,
        portalOverrides: [],
      });
      const belongs = (o) =>
        defaults.find((p) => p.id === o.id)?.map === patch.id;
      if (
        requested.some((o) => !defaults.some((p) => p.id === o.id)) ||
        JSON.stringify(requested.filter((o) => !belongs(o))) !==
          JSON.stringify(
            (state.theme.world.portalOverrides || []).filter((o) => !belongs(o)),
          )
      )
        throw Error("Edit predefined transports from their source map.");
      next.world.portalOverrides = requested;
    }
  }
  if (entitiesOnly && !form.has("entities")) throw Error("Specify the non-player entities.");
  if (!artworkOnly && form.has("entities")) {
    const requested = entitiesSchema.parse(JSON.parse(String(form.get("entities"))));
    if (JSON.stringify(requested.filter(e => e.map !== patch.id)) !== JSON.stringify((state.theme.world.entities || []).filter(e => e.map !== patch.id)))
      throw Error("Edit non-player entities from their own map.");
    next.world.entities = requested;
  }
  const image = form.get("image");
  let imageBytes, imagePath;
  if (action === "replace-artwork" && (!image || typeof image.arrayBuffer !== "function" || !image.size))
    throw Error("Choose a replacement map image.");
  if (action === "reset-artwork") {
    const map = next.world.maps[index];
    if (!Object.hasOwn(map, "originalBackground")) throw Error("No replaced image to reset on this map.");
    map.background = map.originalBackground;
    delete map.originalBackground;
  }
  if (image && typeof image.arrayBuffer === "function" && image.size) {
    if (image.size > IMAGE_FILE_LIMIT)
      throw Error(`Map image must be at most ${IMAGE_FILE_LIMIT / 1048576} MB.`);
    const ext = image.name.split(".").pop().toLowerCase();
    if (!["png", "jpg", "jpeg", "webp", "gif"].includes(ext))
      throw Error("Use a PNG, JPEG, WebP or GIF image.");
    imageBytes = new Uint8Array(await image.arrayBuffer());
    assertAsset(imageBytes, ext);
    imagePath = `/maps/upload-${patch.id}-${crypto.randomUUID()}.${ext}`;
    if (!Object.hasOwn(next.world.maps[index], "originalBackground"))
      next.world.maps[index].originalBackground = state.theme.world.maps[index].background;
    next.world.maps[index].background = imagePath;
  }
  const validated = parseTheme(next);
  const editedMap = validated.world.maps[index];
  const { columns, rows } = mapGrid(editedMap);
  // A fully open grid has the same terrain as implicit ground if no obstacles apply.
  if (!isolated && !restoring && !editedMap.obstacles.length &&
      (editedMap.id !== validated.world.startMap || !validated.world.buildings.length) &&
      editedMap.ground?.length === columns * rows &&
      new Set(editedMap.ground.map(([x, y]) => y * columns + x)).size === columns * rows)
    next.world.maps[index].ground = null;
  const moves = z
    .array(
      z
        .object({
          id: z.string(),
          x: z.number().int().min(0).max(columns - 1),
          y: z.number().int().min(0).max(rows - 1),
        })
        .strict(),
    )
    .max(MAX_CHALLENGES)
    .parse(JSON.parse(String(form.get("moves") || "[]")));
  if (new Set(moves.map((m) => m.id)).size !== moves.length)
    throw Error("Duplicate challenge moves.");
  const moved = new Map(moves.map((m) => [m.id, m]));
  for (const move of moves)
    if (!state.challenges.some((c) => c.id === move.id && c.map === patch.id))
      throw Error("Select a saved challenge on this map.");
  const challenges = state.challenges.map((c) =>
    moved.has(c.id)
      ? { ...c, location: { x: moved.get(c.id).x, y: moved.get(c.id).y } }
      : c,
  );
  const engine = createWorld(next.world),
    invalid = challenges.filter(
      (c) => !challengeLocationAvailable(engine, [], c.map, c.location.x, c.location.y, c.id, c),
    );
  if (invalid.length)
    throw Error(
      "Move challenges off unusable tiles before saving: " +
        invalid.map((c) => `${c.object} (${c.id})`).join(", "),
    );
  const occupied = new Set();
  for (const c of challenges) {
    const key = `${c.map}:${c.location.x},${c.location.y}`;
    if (occupied.has(key))
      throw Error(
        "Two challenges cannot share a tile. Move them to separate tiles before saving.",
      );
    occupied.add(key);
  }
  validateProgressionDependencies(challenges, next.world.entities || []);
  themeContentValid(next, challenges);
  // Existing immutable assets keep their paths and upload metadata. Read sizes
  // rather than compressing/re-hashing the complete theme for a small map edit.
  let total = 0;
  for (const path of themeAssetPaths(next)) {
    const size = path === imagePath ? imageBytes.length : await assetSize(path, state.store, state.readBaseAsset);
    if (size === null) throw Error(`Theme asset is unavailable: ${path}`);
    total += size;
    if (total > THEME_PACK_LIMIT) throw Error(`Theme assets exceed the ${THEME_PACK_LIMIT / 1048576} MB theme pack limit.`);
  }
  if (imageBytes) {
    if (!state.store) throw Error('Asset storage is unavailable.');
    const ext = imagePath.split('.').pop();
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', imageBytes)), byte => byte.toString(16).padStart(2,'0')).join('');
    const key = digest + '.' + ext;
    await state.store.put(key, imageBytes, assetTypes[ext]);
    next.world.maps[index].background = '/api/assets/' + key;
  }
  const result = await commitCatalogs(state, {theme:parseTheme(next), content:moves.length ? challenges : null, placement:{moved:[], excluded:[], challenges}});
  const explicitMoves = challenges.flatMap((c) => {
    const before = state.challenges.find((old) => old.id === c.id);
    return before.location.x !== c.location.x ||
      before.location.y !== c.location.y
      ? [
          {
            id: c.id,
            object: c.object,
            from: { map: before.map, ...before.location },
            to: { map: c.map, ...c.location },
          },
        ]
      : [];
  });
  return {
    ...result,
    placement: { ...result.placement, moved: explicitMoves },
  };
}
