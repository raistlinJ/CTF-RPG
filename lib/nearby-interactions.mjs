import { challengeDistance } from "./challenge-icon.mjs";
import { entityInInteractionRange } from "./non-player-entities.mjs";

// Only search can reveal an invisible entity. A discovered artifact with a
// server-supplied model can be inspected again like any other visible object.
export function nearbyInteractions({ map, pos, entities, challenges, solved, designs = {}, transitionAt, unlocked }) {
  const options = [];
  for (const e of entities) {
    if (!entityInInteractionRange(e, map, pos.x, pos.y)) continue;
    const key = (e.invisible ? "artifact:" : "character:") + e.id;
    options.push({
      key, id: e.id, kind: "entity", hidden: !!e.invisible && !designs[key],
      action: e.invisible ? "Inspect" : "Talk", label: (e.invisible ? "Inspect " : "Talk to ") + e.name,
    });
  }
  for (const c of challenges) {
    if (c.map !== map || solved.includes(c.id) || challengeDistance(c, pos) > 2) continue;
    options.push({ key: "challenge:" + c.id, id: c.id, kind: "challenge", action: "Inspect", label: "Inspect " + c.object });
  }
  if (transitionAt) {
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const door = transitionAt(map, pos.x + dx, pos.y + dy);
      if (!door?.lock || unlocked?.includes(door.id)) continue;
      const label = door.lock.type === "key" ? `Requires a ${door.lock.color} key` : "Requires an incantation";
      options.push({ key: "door:" + door.id, id: door.id, kind: "door", action: "Unlock", direction: { dx, dy }, label });
    }
  }
  return { options, prompts: options.filter(option => !option.hidden) };
}
