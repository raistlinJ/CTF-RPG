import { mapGrid, MAX_COLUMNS, MAX_ROWS } from "./map-grid.mjs";
import { challengeTiles } from "./challenge-icon.mjs";
import { z } from "zod";
import { PLAYER_EMOTES } from "./player-emotes.mjs";
import { entitySize, entityTiles, entityOccupiesTile, entityDistance } from './entity-footprint.mjs';
export { entitySize, entityTiles, entityOccupiesTile } from './entity-footprint.mjs';

const id = z.string().min(1).max(80).regex(/^[a-z0-9-]+$/);
const normalize = text => text.trim().replace(/\s+/g, " ").toLowerCase();
export const entitySchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  characterId: id,
  map: id,
  location: z.object({ x: z.number().int().min(0).max(MAX_COLUMNS - 1), y: z.number().int().min(0).max(MAX_ROWS - 1) }).strict(),
  size: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  invisible: z.boolean().optional(),
  dependsOn: z.array(z.string().regex(/^(?:[a-z0-9-]+|npe:[a-z0-9-]{1,80}(?::[a-z0-9-]{1,80})?)$/)).max(199).default([]),
  restartable: z.boolean().optional(),
  emojiInteractions: z.array(z.object({
    emoji: z.enum(PLAYER_EMOTES.map(option => option.emoji)),
    response: z.string().trim().min(1).max(1000),
    effect: z.enum(["none", "sparkles", "hearts", "fireworks"]).default("sparkles"),
    once: z.boolean().default(false),
    outputNodeId: id.nullable().default(null),
  }).strict()).max(5).default([]),
  startNode: id,
  nodes: z.array(z.object({
    id,
    text: z.string().trim().min(1).max(5000),
    choices: z.array(z.object({ id, label: z.string().trim().min(1).max(120), to: id }).strict()).max(10).default([]),
  }).strict()).min(1).max(50),
}).strict().superRefine((entity, ctx) => {
  if (entity.location.x + entity.size > MAX_COLUMNS || entity.location.y + entity.size > MAX_ROWS)
    ctx.addIssue({code:'custom', message:`${entity.name}: the full character footprint must fit within the map grid.`});
  const ids = new Set(entity.nodes.map(n => n.id));
  if (new Set(entity.emojiInteractions.map(rule => rule.emoji)).size !== entity.emojiInteractions.length)
    ctx.addIssue({code:"custom", message:`${entity.name}: each emoji can have only one reaction.`});
  for (const rule of entity.emojiInteractions) if (rule.outputNodeId && !entity.nodes.some(node => node.id === rule.outputNodeId && !node.choices.length))
    ctx.addIssue({code:"custom", message:`${entity.name}: emoji unlocks must use an existing dialogue ending.`});
  if (ids.size !== entity.nodes.length || !ids.has(entity.startNode))
    ctx.addIssue({ code: "custom", message: `${entity.name}: dialogue IDs must be unique and the first dialogue must exist.` });
  for (const node of entity.nodes) {
    if (new Set(node.choices.map(c => c.id)).size !== node.choices.length ||
        new Set(node.choices.map(c => normalize(c.label))).size !== node.choices.length ||
        node.choices.some(c => !ids.has(c.to)))
      ctx.addIssue({ code: "custom", message: `${entity.name}: choices need unique labels and IDs and an existing response dialogue.` });
    if (node.choices.some((c, index) => /^\d+$/.test(c.label) && Number(c.label) !== index + 1))
      ctx.addIssue({ code: "custom", message: `${entity.name}: a numeric choice label must match its displayed number.` });
  }
});
export const MAX_ENTITIES = 200;
export const entitiesSchema = z.array(entitySchema).max(MAX_ENTITIES).superRefine((entities, ctx) => {
  const tiles = entities.flatMap(e => entityTiles(e).map(p => `${e.map}:${p.x},${p.y}`));
  if (new Set(entities.map(e => e.id)).size !== entities.length ||
      new Set(tiles).size !== tiles.length)
    ctx.addIssue({ code: "custom", message: "Non-player entities need unique IDs and separate map locations." });
});
export const publicEntity = ({ id, name, characterId, map, location, size = 1, restartable, invisible }) => ({ id, name, characterId, map, location, size, restartable: restartable !== false, acceptsEmoji: true, ...(invisible ? { invisible: true } : {}) });
export const publicDialogue = node => ({ id: node.id, text: node.text, choices: node.choices.map(({ id, label }) => ({ id, label })) });
export function resolveEntityDialogue(entity, choices = []) {
  let node = entity.nodes.find(n => n.id === entity.startNode);
  for (const id of choices) {
    const choice = node?.choices.find(c => c.id === id);
    if (!choice) throw Error("That choice is unavailable. Restart the conversation.");
    node = entity.nodes.find(n => n.id === choice.to);
  }
  if (!node) throw Error("This dialogue is unavailable.");
  return publicDialogue(node);
}
export function matchDialogueChoice(node, input) {
  const text = normalize(input);
  if (/^\d+$/.test(text)) return node.choices[Number(text) - 1] || null;
  return node.choices.find(c => normalize(c.label) === text) || null;
}
export function entityLocationAvailable(world, challenges, entities, map, x, y, id, definition) {
  const { columns, rows } = mapGrid(world.mapInfo(map));
  const candidate = definition || entities.find(e => e.id === id) || {size:1};
  return !!world.mapInfo(map) && Number.isInteger(x) && Number.isInteger(y) &&
    [1,2,3].includes(entitySize(candidate)) && entityTiles(candidate,{x,y}).every(p =>
      p.x >= 0 && p.x < columns && p.y >= 0 && p.y < rows &&
      !(world.mapInfo(map).spawn.x === p.x && world.mapInfo(map).spawn.y === p.y) &&
      !(world.portals || []).some(portal => portal.to === map && portal.arrival?.x === p.x && portal.arrival?.y === p.y) &&
      !world.transitionAt(map, p.x, p.y) && !world.transportTiles(map).some(t => t.x === p.x && t.y === p.y) &&
      !challenges.some(c => c.map === map && challengeTiles(c).some(t => t.x === p.x && t.y === p.y)) &&
      !entities.some(e => e.id !== id && entityOccupiesTile(e,map,p.x,p.y)));
}
export function entityInInteractionRange(entity, map, x, y) {
  return entity.map === map && Number.isInteger(x) && Number.isInteger(y) &&
    x >= 0 && x < MAX_COLUMNS && y >= 0 && y < MAX_ROWS &&
    (entity.invisible ? x === entity.location.x && y === entity.location.y : entityDistance(entity,x,y) === 1);
}
export function findEntityLocation(world, challenges, entities, map, preferred, id, definition) {
  const { columns, rows } = mapGrid(world.mapInfo(map));
  let best = null, distance = Infinity;
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    if (!entityLocationAvailable(world, challenges, entities, map, x, y, id, definition)) continue;
    const d = Math.abs(x - preferred.x) + Math.abs(y - preferred.y);
    if (d < distance) { best = { x, y }; distance = d; }
  }
  return best;
}
