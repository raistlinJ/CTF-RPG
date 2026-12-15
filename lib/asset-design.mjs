// Appearance records are independent of gameplay coordinates and progression.
import { z } from "zod";
import { MAX_THEME_CHARACTERS, MAX_CHALLENGES } from "./pack-limits.mjs";

export const characterFields = {
  outfit: ["jacket", "lab coat", "uniform", "flight suit", "hoodie"],
  hair: ["crop", "bob", "bun", "swept", "bald", "helmet"],
  face: ["smile", "neutral", "focused"],
  accessory: ["none", "glasses", "headset", "goggles", "cap"],
  equipment: ["none", "badge", "tablet", "tool belt", "backpack"],
  build: ["standard", "slim", "broad"],
  height: ["medium", "short", "tall"],
  idle: ["breathe", "scan", "wave", "still"],
};
export const objectFields = {
  model: ["terminal", "workstation", "drive", "safe", "folder", "radio", "chip", "guardian", "crystal"],
  motion: ["still", "hover", "spin"],
  facing: ["south", "east", "north", "west"],
};
export const isPerson = (kind) => kind === "player" || kind === "character";
export const kindLabels = {
  player: "Player",
  character: "Character",
  challenge: "Challenge",
  boss: "Boss",
  artifact: "Hidden artifact",
};
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
function schema(fields, colors) {
  return z
    .object({
      ...Object.fromEntries(Object.entries(fields).map(([key, values]) => [key, z.enum(values)])),
      ...Object.fromEntries(colors.map((key) => [key, color])),
    })
    .strict();
}
export const personColors = ["primary", "secondary", "accent", "skin", "hairColor"];
export const objectColors = ["primary", "secondary", "accent"];
const person = schema(characterFields, personColors),
  object = schema(objectFields, objectColors);
export const lookSchema = (kind) => (isPerson(kind) ? person : object);
export const designsSchema = z
  .record(
    z.string().regex(/^(player|character|challenge|boss|artifact):[a-z0-9-]+$/),
    z.union([person, object]),
  )
  .superRefine((designs, ctx) => {
    const entries = Object.entries(designs);
    if (entries.length > MAX_CHALLENGES + MAX_THEME_CHARACTERS + 200)
      ctx.addIssue({ code: "custom", message: "Too many 3D designs." });
    for (const [key, value] of entries)
      if (isPerson(key.split(":")[0]) !== "outfit" in value)
        ctx.addIssue({ code: "custom", message: "Invalid design for " + key });
  });
export const personPresets = {
  Researcher: {
    outfit: "lab coat",
    hair: "bun",
    face: "smile",
    accessory: "glasses",
    equipment: "badge",
    build: "standard",
    height: "medium",
    idle: "breathe",
    primary: "#eaf2fd",
    secondary: "#32446a",
    accent: "#1bd5bf",
    skin: "#c98360",
    hairColor: "#442c3b",
  },
};
const base = personPresets.Researcher;
Object.assign(personPresets, {
  Engineer: {
    ...base,
    outfit: "jacket",
    hair: "crop",
    accessory: "headset",
    equipment: "tool belt",
    build: "broad",
    primary: "#e89235",
    skin: "#864d37",
    hairColor: "#211b2a",
    idle: "scan",
  },
  Scout: {
    ...base,
    outfit: "hoodie",
    hair: "swept",
    accessory: "none",
    equipment: "backpack",
    height: "short",
    build: "slim",
    primary: "#489574",
    hairColor: "#79432c",
    skin: "#f0bb92",
    idle: "wave",
  },
  Analyst: {
    ...base,
    outfit: "uniform",
    hair: "bob",
    accessory: "glasses",
    equipment: "tablet",
    height: "tall",
    primary: "#7464b2",
    secondary: "#26223e",
    skin: "#8a513d",
    face: "focused",
  },
  Pilot: {
    ...base,
    outfit: "flight suit",
    hair: "helmet",
    accessory: "none",
    equipment: "backpack",
    primary: "#f47835",
    secondary: "#233450",
    accent: "#52ede6",
    idle: "scan",
  },
});
export const objectPreset = (model) => ({
  model,
  motion: ["guardian", "chip", "crystal"].includes(model) ? "hover" : "still",
  facing: "south",
  primary:
    {
      guardian: "#704775",
      safe: "#638197",
      folder: "#eda84c",
      drive: "#5891b6",
      chip: "#23866f",
      crystal: "#ffd15c",
    }[model] || "#495c7f",
  secondary: "#182239",
  accent: model === "guardian" ? "#ff785e" : "#5ff8df",
});
export function targetKey(item) {
  return (item.kind === "challenge" && item.icon === "boss" ? "boss" : item.kind) + ":" + item.id;
}
export function visibleDesigns(designs, characters, entities, challenges, activated) {
  const result = {};
  function add(kind, id) {
    const key = kind + ":" + id;
    if (designs[key]) result[key] = designs[key];
  }
  for (const c of characters) if (c.appearanceFor !== "entity") add("player", c.id);
  for (const e of entities) {
    if (!e.invisible) add("character", e.id);
    else if (activated.includes(e.id)) add("artifact", e.id);
  }
  for (const c of challenges) add(c.icon === "boss" ? "boss" : "challenge", c.id);
  return result;
}
