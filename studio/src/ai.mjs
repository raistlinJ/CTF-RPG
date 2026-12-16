import { z } from "zod";
import { boundaryFor, sceneSchema, safeProps } from "../../lib/studio-scene.mjs";
const point = z
  .object({ x: z.number().int().min(0).max(39), y: z.number().int().min(0).max(27) })
  .strict();
const request = z
  .object({
    instruction: z.string().trim().min(1).max(1200),
    floor: z.array(z.string().regex(/^[.#]{40}$/)).length(28),
    slots: z.array(point).max(1120),
    markers: z
      .array(point.extend({ kind: z.enum(["spawn", "door", "character", "artifact", "challenge"]) }))
      .max(2000),
    current: sceneSchema,
  })
  .strict();
export const parseBrief = (data) => request.parse(data);
export function brief(room, scene, instruction) {
  const grid = Array.from({ length: 28 }, () => Array(40).fill("#"));
  for (const p of room.floor) grid[p.y][p.x] = ".";
  return request.parse({
    instruction,
    floor: grid.map((row) => row.join("")),
    slots: room.slots,
    markers: room.anchors.map((a) => ({ kind: a.kind, x: a.location.x, y: a.location.y })),
    current: {
      boundary: boundaryFor(scene, room),
      palette: scene.palette,
      brightness: scene.brightness,
      props: scene.props,
    },
  });
}
export function validPlan(raw, slots) {
  const plan = sceneSchema.parse(raw);
  if (safeProps(slots, plan.props).length !== plan.props.length)
    throw Error("Only use each listed slot once.");
  return plan;
}
