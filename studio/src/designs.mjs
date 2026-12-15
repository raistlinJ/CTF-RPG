import { z } from "zod";
import {
  isPerson,
  kindLabels,
  lookSchema,
  targetKey,
  objectPreset,
  personPresets,
} from "../../lib/asset-design.mjs";

// Name matching runs locally. The provider only sees visual properties and generic roles.
function suggested(kind, name) {
  if (isPerson(kind)) {
    const preset = /engineer|tech|mechanic/i.test(name)
      ? "Engineer"
      : /analyst|detective|officer/i.test(name)
        ? "Analyst"
        : /scout|guide|guard/i.test(name)
          ? "Scout"
          : kind === "player"
            ? "Pilot"
            : "Researcher";
    return personPresets[preset];
  }
  if (kind === "boss") return objectPreset("guardian");
  const match = [
    [/chip|circuit|processor/i, "chip"],
    [/file|report|document|note|brief|letter|transcript|paper|label/i, "folder"],
    [/usb|drive|disk|memory|evidence/i, "drive"],
    [/key|safe|vault|lock|cipher|crypto|code/i, "safe"],
    [/signal|radio|voice|audio/i, "radio"],
    [/network|packet|forensic|server|workstation/i, "workstation"],
  ].find(([re]) => re.test(name));
  return objectPreset(match?.[1] || (kind === "artifact" ? "drive" : "terminal"));
}
export function designTargets(game, maps) {
  const result = game.theme.characters
    .filter((c) => c.appearanceFor !== "entity")
    .map((c) => ({ kind: "player", id: c.id, name: c.name }));
  for (const m of maps)
    for (const a of m.anchors) {
      if (!["character", "artifact", "challenge"].includes(a.kind)) continue;
      result.push({
        kind: a.icon === "boss" ? "boss" : a.kind,
        id: a.id,
        name: a.name,
        map: m.id,
        room: m.name,
      });
    }
  return result.map((t) => ({ ...t, key: targetKey(t), suggestion: suggested(t.kind, t.name) }));
}
export function groupsFor(targets) {
  const groups = new Map();
  for (const t of targets) {
    const key = t.kind + ":" + (t.suggestion.outfit || t.suggestion.model);
    if (!groups.has(key)) groups.set(key, { kind: t.kind, current: t.suggestion, keys: [] });
    groups.get(key).keys.push(t.key);
  }
  return [...groups.values()];
}

const item = z
  .object({
    kind: z.enum(Object.keys(kindLabels)),
    current: z.union([lookSchema("player"), lookSchema("challenge")]),
  })
  .strict()
  .refine(({ kind, current }) => isPerson(kind) === "outfit" in current);
export const designBrief = z
  .object({
    instruction: z.string().trim().min(1).max(1200),
    items: z.array(item).min(1).max(6),
  })
  .strict();
export function validateLooks(result, items) {
  const { looks } = z
    .object({ looks: z.array(z.unknown()).length(items.length) })
    .strict()
    .parse(result);
  return { looks: looks.map((look, index) => lookSchema(items[index].kind).parse(look)) };
}
