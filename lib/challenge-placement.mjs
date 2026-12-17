import { challengeTiles } from "./challenge-icon.mjs";
import { entityTiles, entityOccupiesTile } from './entity-footprint.mjs';
import { entitySourceReference } from "./challenge-dependencies.mjs";
import { createWorld } from "./world-data.mjs";

export function challengeLocationAvailable(world, challenges, map, x, y, id, definition) {
  const candidate = definition || challenges.find(c => c.id === id) || {location:{x,y}};
  return challengeTiles(candidate, {x,y}).every(p => world.canPlaceChallenge(map,p.x,p.y) &&
    !challenges.some(c => c.id !== id && c.map === map && challengeTiles(c).some(t => t.x === p.x && t.y === p.y)) &&
    !(world.world.entities || []).some(e => entityOccupiesTile(e,map,p.x,p.y)));
}

// Index footprints once for scans of the entire placement grid.
export function placementFilter(world, challenges, map, id, definition) {
  const occupied = new Set();
  for (const c of challenges) if (c.map === map && c.id !== id)
    for (const tile of challengeTiles(c)) occupied.add(tile.x + "," + tile.y);
  for (const e of world.world.entities || []) if (e.map === map)
    for (const tile of entityTiles(e)) occupied.add(tile.x + "," + tile.y);
  const candidate = definition || challenges.find(c => c.id === id);
  return (x, y) => challengeTiles(candidate, { x, y }).every(p =>
    !occupied.has(p.x + "," + p.y) && world.canPlaceChallenge(map, p.x, p.y));
}

// Keep coordinates when possible; otherwise choose the nearest free valid tile.
export function findChallengeLocation(world, challenges, map, preferred, id) {
  if (!world.mapInfo(map)) return null;
  const { left, top, right, bottom } = world.mapInfo(map).bounds;
  const available = placementFilter(world, challenges, map, id);
  let best = null, distance = Infinity;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (!available(x, y)) continue;
      const d = Math.abs(x - preferred.x) + Math.abs(y - preferred.y);
      if (d < distance) { best = { x, y }; distance = d; }
    }
  }
  return best;
}

// Reserve valid positions first so relocation never displaces a valid question.
export function planChallengePlacement(theme, challenges) {
  const world = createWorld(theme.world),
    occupied = new Set((theme.world.entities || []).flatMap(e => entityTiles(e).map(p => `${e.map}:${p.x},${p.y}`))),
    assigned = new Map();
  const key = (map, x, y) => `${map}:${x},${y}`;
  for (const c of challenges) {
    if (
      challengeTiles(c).every(p => world.canPlaceChallenge(c.map, p.x, p.y) && !occupied.has(key(c.map,p.x,p.y)))
    ) {
      challengeTiles(c).forEach(p => occupied.add(key(c.map,p.x,p.y)));
      assigned.set(c.id, c);
    }
  }
  const spaces = new Map(
    theme.world.maps.map((m) => {
      const tiles = [];
      for (let y = m.bounds.top; y <= m.bounds.bottom; y++)
        for (let x = m.bounds.left; x <= m.bounds.right; x++)
          if (world.canPlaceChallenge(m.id, x, y)) tiles.push({ x, y });
      return [m.id, tiles];
    }),
  );
  const moved = [],
    excluded = [];
  for (const c of challenges) {
    if (assigned.has(c.id)) continue;
    const maps = [...new Set([c.map, theme.world.startMap, ...spaces.keys()])];
    let destination;
    for (const map of maps) {
      const free = (spaces.get(map) || []).filter(
        (p) => challengeTiles(c,p).every(t => world.canPlaceChallenge(map,t.x,t.y) && !occupied.has(key(map,t.x,t.y))),
      );
      free.sort(
        (a, b) =>
          Math.abs(a.x - c.location.x) +
            Math.abs(a.y - c.location.y) -
            (Math.abs(b.x - c.location.x) + Math.abs(b.y - c.location.y)) ||
          a.y - b.y ||
          a.x - b.x,
      );
      if (free.length) {
        destination = { map, ...free[0] };
        break;
      }
    }
    const from = { map: c.map, ...c.location };
    if (!destination) {
      excluded.push({ id: c.id, object: c.object, from });
      continue;
    }
    challengeTiles(c,destination).forEach(p => occupied.add(key(destination.map,p.x,p.y)));
    assigned.set(c.id, {
      ...c,
      map: destination.map,
      location: { x: destination.x, y: destination.y },
    });
    moved.push({ id: c.id, object: c.object, from, to: destination });
  }
  // A skipped prerequisite also removes its dependents from this import's preview.
  // The existing overflow confirmation covers every affected challenge.
  let pruning = true;
  while (pruning) {
    pruning = false;
    for (const c of challenges) {
      if (!assigned.has(c.id)) continue;
      const missing = (c.dependsOn || []).find((id) => !assigned.has(id) && !(theme.world.entities || []).some(e => `npe:${e.id}` === entitySourceReference(id)));
      if (!missing) continue;
      assigned.delete(c.id);
      excluded.push({ id: c.id, object: c.object, from: { map: c.map, ...c.location }, reason: `Prerequisite ${missing} could not be placed.` });
      pruning = true;
    }
  }
  return {
    challenges: challenges
      .filter((c) => assigned.has(c.id))
      .map((c) => assigned.get(c.id)),
    moved: moved.filter((c) => assigned.has(c.id)),
    excluded,
  };
}
