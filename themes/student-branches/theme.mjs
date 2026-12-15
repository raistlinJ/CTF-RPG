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
// Preserve door numbers used in the authored directions when retiring rooms.
const branchRooms = {
  ja: destinations.filter(([id]) => ["latverian-offices", "royal-archives", "service-tunnels", "orbital-labs"].includes(id)),
  jm: [["orbital-labs", 17, "LAB"], ["mountain-observatory", 22, "LMO"]],
  ht: destinations
    .map(([id, x], i) => [id, x, `HT${i + 1}`])
    .filter(([id]) => !["service-tunnels", "mountain-observatory"].includes(id)),
};
const maps = [hub];
const transports = [];
const soundByMap = { [hub.id]: source.sounds.maps[hub.id] ?? null };

for (const [branchIndex, { name, label }] of branches.entries()) {
  const prefix = name.toLowerCase();
  const branchId = `${prefix}-${branch.id}`;
  maps.push({ ...branch, id: branchId, name: `${name} ${branch.name}` });
  soundByMap[branchId] = source.sounds.maps[branch.id] ?? null;
  transports.push({ id: `${prefix}-entrance`, map: hub.id, location: { x: 10 + 4 * branchIndex, y: 18 }, to: branchId, label });

  const branchDestinations = branchRooms[prefix] ?? destinations;
  for (const [index, [sourceId, x, doorLabel]] of branchDestinations.entries()) {
    const map = source.world.maps.find(map => map.id === sourceId);
    const id = `${prefix}-${sourceId}`;
    maps.push({ ...map, id, name: `${name} ${map.name}` });
    soundByMap[id] = source.sounds.maps[sourceId] ?? null;
    transports.push({ id: `${id}-entrance`, map: branchId, location: { x, y: 12 }, to: id, label: doorLabel ?? `${label.slice(0, 2)}${index + 1}` });
  }
}

const studentBranches = {
  ...source,
  title: "Student Developer Branches",
  description: "Six student developer branches, a Misc branch, and a five-act Story route. JA has five challenge rooms.",
  world: { startMap: hub.id, renderer: source.world.renderer, maps, transports },
  sounds: { ...source.sounds, maps: soundByMap },
};

// JA is a self-contained forensic route through Doom's winter dominion.
const ja = studentBranches.world;
const jaDoor = id => ja.transports.find(link => link.id === `ja-${id}-entrance`);
jaDoor("orbital-labs").lock = { type: "key", color: "red" };
jaDoor("royal-archives").lock = { type: "key", color: "blue" };
jaDoor("service-tunnels").lock = { type: "key", color: "green" };
const guide = (id, name, characterId, map, location, subject, clue, question = "What should I examine?") => ({
  id, name, characterId, map, location, size: 1, startNode: "welcome",
  nodes: [
    { id: "welcome", text: subject, choices: [{ id: "ask", label: question, to: "briefing" }] },
    { id: "briefing", text: clue, choices: [] },
  ],
});
const challengeUnlock = (x, y, prerequisite) =>
  `You unlocked a new challenge at (${x}, ${y}) on this map. The marker appears after you solve ${prerequisite}.`;
const frostCacheReply = challengeUnlock(24, 14, "Frost Ledger");
const snowflakeCacheReply = challengeUnlock(28, 18, "Strange's XOR Ward");
const parcelTagReply = challengeUnlock(24, 15, "Deleted Ion Dispatch");
const frostRuneReply = challengeUnlock(24, 12, "Runestone Ward");
const starSigilReply = challengeUnlock(24, 12, "Warmth Override");

ja.entities = [
  guide("ja-rocket", "Rocket Raccoon, Winter Evidence Lead", "rocket-raccoon", "ja-orbital-station", { x: 19, y: 23 },
    "Doom has taken the Holiday Star. Your Kali VM desktop has shortcuts for the tools we'll need. Use Volatility 3 for memory captures, Wireshark for network traffic, and Autopsy 4 for disk images.",
    "Start in the office wing with ja-memory.elf. The red, blue, and green seals open the next evidence rooms. The transcript desk is on this station. To find the frost cache, stand on the unmarked tile at (8,20), use Search nearby, then wave to the tag.",
    "Where do I start?"),
  guide("ja-bill", "Beta Ray Bill, Memory Examiner", "beta-ray-bill", "ja-latverian-offices", { x: 19, y: 23 },
    "The office workstation was captured before Doom's updater vanished.",
    "Open ja-memory.elf with Volatility 3. The capture is from Debian 11, so use the Linux plugins and the symbols supplied with the evidence. Start by comparing process IDs. The first case earns the red key for the orbital labs."),
  guide("ja-moon", "Moon Knight, Packet Watch", "moon-knight", "ja-orbital-labs", { x: 19, y: 22 },
    "The sleigh relay's packets were captured in five short windows.",
    "Open each PCAP in Wireshark. Try dns, http, tls.handshake.extensions_server_name, and Follow TCP Stream. The third packet case, Vault SNI, earns the blue key for the royal archives."),
  guide("ja-archivist", "Radio Archivist, Disk Custodian", "radio-archivist", "ja-royal-archives", { x: 19, y: 23 },
    "Five tiny FAT12 disks survived Doom's archive purge.",
    "Add each .img as a disk image in Autopsy 4. The second case, Approved Aurora Row, earns the green key for the service tunnels. The fourth case asks you to recover a deleted file."),
  guide("ja-strange", "Doctor Strange, Cipher Warden", "doctor-strange", "ja-service-tunnels", { x: 19, y: 22 },
    "My wards twist the Holiday Star messages in five different ways.",
    "Read each encoding note carefully, and apply its named transforms in order. Another unmarked tile waits at (32,18) in these tunnels. Search it and wave to the snowflake before the final seal."),
  {
    id: "ja-frost-cache", name: "Invisible Frost Cache", characterId: "doombot", map: "ja-orbital-station",
    location: { x: 8, y: 20 }, size: 1, invisible: true, dependsOn: ["npe:ja-rocket:briefing"], startNode: "found",
    nodes: [
      { id: "found", text: "A frostbound tag appears under your boots. It asks for a friendly wave.", choices: [] },
      { id: "opened", text: frostCacheReply, choices: [] },
    ],
    emojiInteractions: [{ emoji: "👋", response: frostCacheReply, effect: "sparkles", once: true, outputNodeId: "opened" }],
  },
  {
    id: "ja-snowflake-cache", name: "Invisible Snowflake Cache", characterId: "snowglobe-keeper", map: "ja-service-tunnels",
    location: { x: 32, y: 18 }, size: 1, invisible: true, dependsOn: ["npe:ja-strange:briefing"], startNode: "found",
    nodes: [
      { id: "found", text: "A silver snowflake glints beneath the floor frost. Wave to reveal its seal.", choices: [] },
      { id: "opened", text: snowflakeCacheReply, choices: [] },
    ],
    emojiInteractions: [{ emoji: "👋", response: snowflakeCacheReply, effect: "sparkles", once: true, outputNodeId: "opened" }],
  },
];

// The top hub door leads through five acts of the main Winter Dominion story.
const storyStops = [
  ["post-office", "Sleigh Signal Relay"],
  ["parcel-depot", "Parcel Archive"],
  ["service-tunnels", "Frostbound Tunnels"],
  ["orbital-labs", "Orbital Star Engine"],
  ["castle", "Doom's Holiday Throne"],
];
for (const [sourceId, name] of storyStops) {
  const original = source.world.maps.find(map => map.id === sourceId);
  const id = `story-${sourceId}`;
  const room = { ...original, id, name: `Story · ${name}` };
  // Hidden interactions require standing on the exact tile. Only change the Story copy.
  if (id === "story-parcel-depot" && !room.ground.some(([x, y]) => x === 8 && y === 18))
    room.ground = [...room.ground, [8, 18]];
  ja.maps.push(room);
  studentBranches.sounds.maps[id] = source.sounds.maps[sourceId] ?? null;
}
ja.transports.push(
  { id: "story-entrance", map: hub.id, location: { x: 20, y: 4 }, to: "story-post-office", label: "STY" },
  { id: "story-depot-door", map: "story-post-office", location: { x: 34, y: 12 }, to: "story-parcel-depot", label: "ARC", lock: { type: "key", color: "red" } },
  { id: "story-tunnel-door", map: "story-parcel-depot", location: { x: 34, y: 12 }, to: "story-service-tunnels", label: "TUN", lock: { type: "key", color: "blue" } },
  { id: "story-orbit-door", map: "story-service-tunnels", location: { x: 34, y: 12 }, to: "story-orbital-labs", label: "ENG", lock: { type: "key", color: "green" } },
  { id: "story-throne-door", map: "story-orbital-labs", location: { x: 34, y: 12 }, to: "story-castle", label: "THR", lock: { type: "key", color: "silver" } },
);
ja.entities.push(
  guide("story-santa", "Santa Claus, Relay Witness", "santa-claus", "story-post-office", { x: 19, y: 23 },
    "The Holiday Star went cold when Doom's sleigh relay came online. We captured three bursts of its traffic.",
    "Find the approved beacon in the first PCAP. The second case, The Glass Key, earns the red key for the ARC door. You can inspect the gateway stream before moving on.",
    "Where do we start?"),
  guide("story-squirrel", "Squirrel Girl, Parcel Investigator", "squirrel-girl", "story-parcel-depot", { x: 19, y: 23 },
    "The archive is full of draft routes. One approved convoy may lead us toward the Star's stolen warmth.",
    "Find the approved NIGHT route in Night Manifest to earn the blue key for the TUN door. If you stay to investigate the hidden tunnel file, stand on (8,18), use Search nearby, and wave to the parcel tag.",
    "Which files matter?"),
  guide("story-strange", "Doctor Strange, Frost Ward Keeper", "doctor-strange", "story-service-tunnels", { x: 19, y: 22 },
    "Three encoded notes guard the route from these tunnels to the Star Engine.",
    "Decode the live echo, then solve Runestone Ward for the green key to the ENG door. To investigate the final note, stand on (32,18), use Search nearby, and wave to the frost rune.",
    "How do we pass the wards?"),
  guide("story-rocket", "Rocket Raccoon, Star Engine Mechanic", "rocket-raccoon", "story-orbital-labs", { x: 19, y: 22 },
    "Doom's star-lift process is sending the Holiday Star's warmth from this lab toward his throne.",
    "Open story-memory.elf with Volatility 3 on the Kali VM. Match star-lift to its socket in the first case to earn the silver key for the THR door. The other cases examine its memory and recover an open file.",
    "What did the process do?"),
  guide("story-surfer", "Silver Surfer, Truce Envoy", "silver-surfer", "story-castle", { x: 19, y: 23 },
    "Doom's agent logs disagree about where the warmth went. Some entries are drafts or rejected; the final records matter.",
    "In the three JSONL logs, confirm the approved exit IP, decode the accepted override, then rebuild the final chain. Before Doom's case, stand on (31,18), use Search nearby, and wave to the Star sigil. The last case restores the Star.",
    "What proves the truce?"),
  {
    id: "story-parcel-tag", name: "Hidden Parcel Tag", characterId: "doombot", map: "story-parcel-depot",
    location: { x: 8, y: 18 }, size: 1, invisible: true, dependsOn: ["npe:story-squirrel:briefing"], startNode: "found",
    nodes: [
      { id: "found", text: "You found a parcel tag under the snow. Wave to open it.", choices: [] },
      { id: "opened", text: parcelTagReply, choices: [] },
    ],
    emojiInteractions: [{ emoji: "👋", response: parcelTagReply, effect: "sparkles", once: true, outputNodeId: "opened" }],
  },
  {
    id: "story-rune", name: "Frost Rune", characterId: "snowglobe-keeper", map: "story-service-tunnels",
    location: { x: 32, y: 18 }, size: 1, invisible: true, dependsOn: ["npe:story-strange:briefing"], startNode: "found",
    nodes: [
      { id: "found", text: "You found the frost rune beneath the ice. Wave to activate it.", choices: [] },
      { id: "opened", text: frostRuneReply, choices: [] },
    ],
    emojiInteractions: [{ emoji: "👋", response: frostRuneReply, effect: "sparkles", once: true, outputNodeId: "opened" }],
  },
  {
    id: "story-star-sigil", name: "Star Sigil", characterId: "aurora-engineer", map: "story-castle",
    location: { x: 31, y: 18 }, size: 1, invisible: true, dependsOn: ["npe:story-surfer:briefing"], startNode: "found",
    nodes: [
      { id: "found", text: "You found the Star sigil beneath the throne frost. Wave to activate it.", choices: [] },
      { id: "opened", text: starSigilReply, choices: [] },
    ],
    emojiInteractions: [{ emoji: "👋", response: starSigilReply, effect: "sparkles", once: true, outputNodeId: "opened" }],
  },
);

export default studentBranches;
