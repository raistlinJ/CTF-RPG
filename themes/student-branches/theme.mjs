// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import source from "../doom-holiday/theme.json" with { type: "json" };

const branches = [
  ...["MK", "AA", "JM", "HT", "AY", "JA"].map(name => ({ name, label: name })),
  { name: "Misc", label: "MSC" },
];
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

for (const [branchIndex, { name, label }] of branches.entries()) {
  const prefix = name.toLowerCase();
  const branchId = `${prefix}-${branch.id}`;
  maps.push({ ...branch, id: branchId, name: `${name} ${branch.name}` });
  soundByMap[branchId] = source.sounds.maps[branch.id] ?? null;
  transports.push({ id: `${prefix}-entrance`, map: hub.id, location: { x: 10 + 4 * branchIndex, y: 18 }, to: branchId, label });

  for (const [index, [sourceId, x]] of destinations.entries()) {
    const map = source.world.maps.find(map => map.id === sourceId);
    const id = `${prefix}-${sourceId}`;
    maps.push({ ...map, id, name: `${name} ${map.name}` });
    soundByMap[id] = source.sounds.maps[sourceId] ?? null;
    transports.push({ id: `${id}-entrance`, map: branchId, location: { x, y: 12 }, to: id, label: `${label.slice(0, 2)}${index + 1}` });
  }
}

const studentBranches = {
  ...source,
  title: "Student Developer Branches",
  description: "Six student developer branches and a Misc branch, each with eight challenge maps.",
  world: { startMap: hub.id, renderer: source.world.renderer, maps, transports },
  sounds: { ...source.sounds, maps: soundByMap },
};

export default studentBranches;
