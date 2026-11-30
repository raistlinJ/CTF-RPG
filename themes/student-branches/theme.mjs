// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import source from "../doom-holiday/theme.json" with { type: "json" };

const students = ["MK", "AA", "JM", "HT", "AY", "JA"];
const hub = { ...source.world.maps.find(map => map.id === source.world.startMap), name: "Student Developer Hub" };
const branch = source.world.maps.find(map => map.id === "orbital-station");
const destinations = [
  ["latverian-offices", 5],
  ["castle-corridors", 9],
  ["royal-archives", 13],
  ["parcel-depot", 17],
  ["service-tunnels", 22],
  ["frozen-canals", 26],
  ["orbital-labs", 30],
  ["mountain-observatory", 34],
];
const maps = [hub];
const transports = [];
const soundByMap = { [hub.id]: source.sounds.maps[hub.id] ?? null };

for (const [index, initials] of students.entries()) {
  const prefix = initials.toLowerCase();
  const branchId = `${prefix}-${branch.id}`;
  maps.push({ ...branch, id: branchId, name: `${initials} ${branch.name}` });
  soundByMap[branchId] = source.sounds.maps[branch.id] ?? null;
  transports.push({ id: `${prefix}-entrance`, map: hub.id, location: { x: 10 + 4 * index, y: 18 }, to: branchId, label: initials });

  for (const [index, [sourceId, x]] of destinations.entries()) {
    const map = source.world.maps.find(map => map.id === sourceId);
    const id = `${prefix}-${sourceId}`;
    maps.push({ ...map, id, name: `${initials} ${map.name}` });
    soundByMap[id] = source.sounds.maps[sourceId] ?? null;
    transports.push({ id: `${id}-entrance`, map: branchId, location: { x, y: 12 }, to: id, label: `${initials}${index + 1}` });
  }
}

const studentBranches = {
  ...source,
  title: "Student Developer Branches",
  description: "Six student developer branches with eight challenge maps each.",
  world: { startMap: hub.id, renderer: source.world.renderer, maps, transports },
  sounds: { ...source.sounds, maps: soundByMap },
};

export default studentBranches;
