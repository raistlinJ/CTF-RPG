import { z } from "zod";
import { sceneSchema, assets, palettes, safeProps } from "../../lib/studio-scene.mjs";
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
export function brief(room, scene, instruction) {
  const grid = Array.from({ length: 28 }, () => Array(40).fill("#"));
  for (const p of room.floor) grid[p.y][p.x] = ".";
  return request.parse({
    instruction,
    floor: grid.map((row) => row.join("")),
    slots: room.slots,
    markers: room.anchors.map((a) => ({ kind: a.kind, x: a.location.x, y: a.location.y })),
    current: { palette: scene.palette, brightness: scene.brightness, props: scene.props },
  });
}
export function validPlan(raw, slots) {
  const plan = sceneSchema.parse(raw);
  if (safeProps(slots, plan.props).length !== plan.props.length)
    throw Error("Only use each listed slot once.");
  return plan;
}
export async function planWithAI(data, config, send = fetch, signal) {
  const input = request.parse(data);
  const messages = [
    {
      role: "system",
      content: `Edit scenery in a tiled 3D adventure. Return only a JSON object with this structure: {"palette":"polar","brightness":100,"props":[{"asset":"rack","x":3,"y":2,"turn":0}]}. Return the complete scene, preserving unrequested details. Palette must be one of ${Object.keys(palettes).join(", ")}. Brightness must be an integer 35–150. The floor grid uses rows y, columns x, zero-based. Dots are walkable, # is blocked or outside. Props may only use ${assets.join(", ")}. At most 100. For coordinates copy x,y from slots exactly, once per slot. Never place on a marker. turn is an integer from 0 to 3 facing south, east, north or west. All other tiles and interactions are fixed. Do not include code or explanations.`,
    },
    { role: "user", content: JSON.stringify(input) },
  ];
  for (let i = 0; i < 2; i++) {
    const response = await send(config.url, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(config.token ? { Authorization: "Bearer " + config.token } : {}),
      },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.25, max_tokens: 4200 }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(45000)])
        : AbortSignal.timeout(45000),
    });
    if (!response.ok)
      throw Error(
        "Model endpoint returned HTTP " + response.status + ". Check the Studio server settings.",
      );
    const answer = (await response.json()).choices?.[0]?.message?.content;
    try {
      return validPlan(JSON.parse(answer), input.slots);
    } catch {
      messages.push({
        role: "user",
        content:
          "Invalid scene. Retry using the exact JSON schema and unique coordinates from slots. Use fewer props if necessary.",
      });
    }
  }
  throw Error("The model returned two invalid layouts. The existing scene is unchanged.");
}
