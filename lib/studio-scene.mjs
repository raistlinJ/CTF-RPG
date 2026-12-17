import { MAX_COLUMNS, MAX_ROWS } from "./map-grid.mjs";
import { designsSchema } from "./asset-design.mjs";
// Studio decor is data only. Gameplay geometry always comes from createWorld.
import { entityTiles } from "./entity-footprint.mjs";
import { z } from "zod";
import { MAX_THEME_MAPS } from "./pack-limits.mjs";

export const palettes = {
  polar: {
    name: "Arctic lab",
    floor: 0x526685,
    wall: 0x334762,
    trim: 0x1b2a42,
    accent: 0x44e9ff,
    light: 0x79caff,
  },
  moss: {
    name: "Biosphere",
    floor: 0x597675,
    wall: 0x335453,
    trim: 0x1d393c,
    accent: 0x64ffc3,
    light: 0x8df6a8,
  },
  ember: {
    name: "Foundry",
    floor: 0x866954,
    wall: 0x644237,
    trim: 0x382d36,
    accent: 0xffac62,
    light: 0xff9253,
  },
  dusk: {
    name: "Ultraviolet",
    floor: 0x66578b,
    wall: 0x513c72,
    trim: 0x302646,
    accent: 0xe48aff,
    light: 0xac8aff,
  },
};
export const assets = ["reactor", "rack", "console", "crate", "plant", "beacon", "barrel"];
export const decorSchema = z
  .object({
    asset: z.enum(assets),
    x: z.number().int().min(0).max(MAX_COLUMNS - 1),
    y: z.number().int().min(0).max(MAX_ROWS - 1),
    turn: z.number().int().min(0).max(3).default(0),
  })
  .strict();
export const boundaries = { indoor: "Interior", day: "Daylight", sunset: "Sunset", night: "Night" };
export function boundaryFor(scene, room) {
  return (
    scene.boundary ??
    (/\b(park|forest|garden|courtyard|meadow|grove|outdoors|woods|plaza|trail|field)\b/i.test(room.name)
      ? "day"
      : "indoor")
  );
}
export const sceneSchema = z
  .object({
    boundary: z.enum(Object.keys(boundaries)).optional(),
    palette: z.enum(Object.keys(palettes)),
    brightness: z.number().int().min(35).max(150),
    props: z.array(decorSchema).max(100),
  })
  .strict();
const modelPath = z.string().regex(/^\/api\/assets\/[a-f0-9]{64}\.glb$/);
export const librarySchema = z
  .object({
    items: z
      .array(z.object({ src: modelPath, name: z.string().trim().min(1).max(100) }).strict())
      .max(128),
    bindings: z.record(
      z
        .string()
        .regex(
          /^(?:(?:player|character|challenge|boss|artifact):[a-z0-9-]+|prop:(?:[a-z]+|[a-z0-9-]+:\d{1,3}:\d{1,3}))$/,
        ),
      z
        .object({
          src: modelPath,
          scale: z.number().min(0.1).max(3),
          yaw: z.number().min(-180).max(180),
          lift: z.number().min(-0.5).max(1),
          x: z.number().min(-0.5).max(0.5),
          z: z.number().min(-0.5).max(0.5),
          clip: z.number().int().min(-1).max(63),
        })
        .strict(),
    ),
  })
  .strict()
  .refine(({ items, bindings }) => {
    const files = new Set(items.map((item) => item.src));
    return files.size === items.length && Object.values(bindings).every((b) => files.has(b.src));
  }, "Model assignments must reference unique library assets.");

export const studioSchema = z
  .object({
    version: z.literal(1),
    designs: designsSchema.optional(),
    library: librarySchema.optional(),
    scenes: z
      .array(
        sceneSchema.extend({
          map: z.string().regex(/^[a-z0-9-]+$/),
          panorama: z
            .string()
            .regex(/^\/api\/assets\/[a-f0-9]{64}\.(jpg|jpeg|webp|png)$/)
            .optional(),
        }),
      )
      .max(MAX_THEME_MAPS),
  })
  .strict()
  .superRefine(({ scenes }, ctx) => {
    if (new Set(scenes.map((s) => s.map)).size !== scenes.length)
      ctx.addIssue({ code: "custom", message: "Duplicate 3D scene." });
  });
export const key = (x, y) => y * MAX_COLUMNS + x;
export const directions = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
export function tiles(engine, id) {
  const { left, right, top, bottom } = engine.mapInfo(id).bounds;
  const floor = [],
    slots = [],
    borders = [];
  const occupied = new Set(
    (engine.world.entities || [])
      .filter((e) => e.map === id)
      .flatMap((e) => entityTiles(e).map((p) => key(p.x, p.y))),
  );
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      // A solid obstacle spanning multiple tiles can touch the room edge
      // without providing a prop slot. Seal those edges as well.
      if (x === left) borders.push({ x, y, side: 3 });
      if (x === right) borders.push({ x, y, side: 1 });
      if (y === top) borders.push({ x, y, side: 0 });
      if (y === bottom) borders.push({ x, y, side: 2 });
      if (engine.terrainBlocked(id, x, y)) {
        if (
          !occupied.has(key(x, y)) &&
          directions.some(([dx, dy]) => !engine.terrainBlocked(id, x + dx, y + dy))
        )
          slots.push({ x, y });
        continue;
      }
      floor.push({ x, y });
    }
  return { floor, slots, borders };
}
export function safeProps(slots, props) {
  const available = new Set(slots.map((p) => key(p.x, p.y)));
  return props.filter((p) => available.delete(key(p.x, p.y)));
}
export function generateScene(engine, id, style = "polar", seed = 0) {
  const { slots } = tiles(engine, id);
  let state = [...id].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, seed);
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pool = ["rack", "barrel", "plant", "crate", "beacon", "console", "rack", "crate", "reactor"];
  const props = slots
    .map((p) => ({ ...p, order: random() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, Math.min(54, Math.ceil(slots.length * 0.54)))
    .map(({ x, y }) => {
      const turn = directions.findIndex(([dx, dy]) => !engine.terrainBlocked(id, x + dx, y + dy));
      return { x, y, turn: (turn + 2) % 4, asset: pool[Math.floor(random() * pool.length)] };
    });
  return { map: id, palette: style, brightness: 100, props };
}
