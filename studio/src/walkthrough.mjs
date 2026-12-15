import {
  challengeUnlocked,
  entityReference,
  entityOutputReference,
  entityUnlocked,
} from "../../lib/challenge-dependencies.mjs";
import { normalizeIncantation } from "../../lib/inventory-data.mjs";

// Preview progress lives outside the editable project, including its undo history.
export function newRun() {
  return { milestones: new Set(), visits: new Map(), unlocked: [], allRewards: false };
}

export function completeChallenge(run, challenge) {
  if (
    challenge.visibility === "hidden" ||
    !challengeUnlocked(challenge, run.milestones) ||
    run.milestones.has(challenge.id)
  )
    return run;
  return { ...run, milestones: new Set(run.milestones).add(challenge.id) };
}

export function visitEntity(run, entity, node) {
  const { milestones, visits } = run;
  if (!node || !entityUnlocked(entity, milestones) || visits.get(entity.id) === node.id) return run;
  const next = new Set(milestones).add(entityReference(entity.id));
  if (!node.choices.length) next.add(entityOutputReference(entity.id, node.id));
  return { ...run, milestones: next, visits: new Map(visits).set(entity.id, node.id) };
}

export function previewInventory(game, run) {
  const keys = new Set(),
    phrases = new Map();
  let solves = 0;
  for (const c of game.challenges) {
    if (c.visibility === "hidden") continue;
    if (run.milestones.has(c.id)) solves++;
    else if (!run.allRewards) continue;
    for (const color of c.rewards.keys) keys.add(color);
    for (const phrase of c.rewards.incantations) phrases.set(normalizeIncantation(phrase), phrase);
  }
  const artifacts = game.theme.world.entities.filter((e) => e.invisible && run.visits.has(e.id));
  return {
    keys: [...keys],
    incantations: [...phrases.values()],
    artifacts,
    solves,
    count: keys.size + phrases.size + artifacts.length,
  };
}

export function previewMap(map, milestones) {
  const visible = (item) => item.visibility !== "hidden" && challengeUnlocked(item, milestones);
  const challenges = map.challenges.filter(visible).map((c) => ({ ...c, solved: milestones.has(c.id) }));
  const entities = map.entities.filter((e) => entityUnlocked(e, milestones));
  const anchors = map.anchors.filter((a) => {
    if (a.kind === "challenge") return visible(a) && !milestones.has(a.id);
    if (a.kind === "character" || a.kind === "artifact") return entityUnlocked(a, milestones);
    return true;
  });
  return { ...map, challenges, entities, anchors };
}

export function acceptsLock(lock, inventory, value) {
  return lock.type === "key"
    ? value === lock.color && inventory.keys.includes(value)
    : normalizeIncantation(value) === normalizeIncantation(lock.phrase);
}
