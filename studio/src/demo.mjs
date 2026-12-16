import { normalize } from "./project.mjs";

export function demo() {
  const plans = [
    [
      "atrium",
      "Reactor Hall",
      "polar",
      13,
      10,
      [
        "rack 1 0",
        "rack 2 0",
        "console 3 0",
        "plant 5 0",
        "rack 9 0",
        "rack 10 0",
        "beacon 11 0",
        "console 0 3 1",
        "barrel 0 4",
        "plant 0 7",
        "crate 1 8",
        "crate 2 8 1",
        "reactor 6 4",
        "console 5 4",
        "console 7 4",
        "plant 9 6",
        "crate 11 7",
        "barrel 11 8",
        "rack 12 3 3",
        "rack 12 4 3",
        "console 3 6",
        "console 3 7",
        "beacon 5 9",
        "beacon 7 9",
      ],
    ],
    [
      "relay",
      "Server Vault",
      "dusk",
      11,
      9,
      [
        "plant 0 0",
        "console 5 0",
        "beacon 10 0",
        "crate 8 8",
        ...[2, 4, 6, 8].flatMap((x) => [2, 3, 4, 5].map((y) => "rack " + x + " " + y)),
      ],
    ],
    [
      "garden",
      "Bio Lab",
      "moss",
      12,
      8,
      [
        "console 1 0",
        "reactor 3 3",
        "reactor 8 3",
        "barrel 8 6",
        ...[1, 4, 7, 10].flatMap((x) => [1, 4, 5].map((y) => "plant " + x + " " + y)),
      ],
    ],
    [
      "cargo",
      "Cargo Bay",
      "ember",
      12,
      11,
      [
        "rack 10 0",
        "console 6 0",
        "barrel 4 5",
        "barrel 5 5",
        "barrel 6 5",
        ...[1, 2, 3, 8, 9, 10].flatMap((x) => [1, 2, 7].map((y) => "crate " + x + " " + y)),
      ],
    ],
    [
      "uplink",
      "Signal Tower",
      "polar",
      9,
      9,
      [
        "reactor 4 3",
        "console 3 3",
        "console 5 3",
        "beacon 0 0",
        "plant 8 8",
        "plant 0 8",
        "beacon 8 0",
        "rack 0 4",
        "rack 8 4",
      ],
    ],
  ];
  const scenes = plans.map(([map, , palette, , , list]) => ({
    map,
    palette,
    boundary: map === "garden" ? "day" : map === "uplink" ? "sunset" : "indoor",
    brightness: 100,
    props: list.map((s) => {
      const [asset, x, y, turn = 0] = s.split(" ");
      return { asset, x: +x, y: +y, turn: +turn };
    }),
  }));
  const maps = plans.map(([id, name, , w, h], i) => ({
    id,
    name,
    spawn: { x: Math.floor(w / 2), y: h - 2 },
    bounds: { left: 0, top: 0, right: w - 1, bottom: h - 1 },
    obstacles: scenes[i].props.map(({ x, y }) => ({ x, y, w: 1, h: 1 })),
  }));
  const transports = [
    [0, 6, 0, 1],
    [0, 0, 1, 2],
    [0, 12, 6, 3],
    [1, 5, 1, 4],
  ].map(([from, x, y, to]) => ({
    id: "to-" + maps[to].id,
    map: maps[from].id,
    location: { x, y },
    to: maps[to].id,
    label: "0" + (to + 1),
    ...(to === 4 ? { lock: { type: "key", color: "blue" } } : {}),
  }));
  const entities = [
    [
      0,
      "guide",
      "Mara",
      4,
      5,
      "Welcome to Helix. Check the three consoles in the hall, then look for a blue key in the vault.",
    ],
    [0, "chip", "Memory chip", 10, 7, "A tiny chip. Someone etched the word ORBIT on the back.", true],
    [1, "keeper", "Vault keeper", 1, 7, "Find the access code to earn the blue key."],
    [2, "botanist", "Botanist", 5, 3, "Each plant monitors a different part of the air supply."],
    [3, "log", "Shipping label", 7, 5, "The next delivery is scheduled for midnight.", true],
  ].map(([i, id, name, x, y, text, invisible]) => ({
    map: maps[i].id,
    id,
    name,
    location: { x, y },
    characterId: "web",
    invisible: !!invisible,
    startNode: "intro",
    nodes: [{ id: "intro", text, choices: [] }],
  }));
  const challenges = [
    [0, 2, 3, "Power check", "Which number follows 2, 4, 8, 16?", "32"],
    [0, 9, 2, "Console cipher", "Read this string backwards: XILEH", "helix"],
    [0, 8, 7, "Memory search", "Find the chip east of the reactor. What word is etched on it?", "orbit"],
    [1, 5, 3, "Access code", "Convert binary 1010 to decimal.", "10"],
    [2, 6, 1, "Air monitor", "What gas do plants release during photosynthesis?", "oxygen"],
    [3, 6, 7, "Cargo manifest", "A crate contains six groups of eight cells. How many cells?", "48"],
    [4, 4, 1, "Final signal", "What does the last letter of CTF stand for?", "flag"],
  ].map(([i, x, y, object, text, answer], n) => ({
    id: "station-" + n,
    map: maps[i].id,
    location: { x, y },
    object,
    text,
    region: maps[i].name,
    flags: [answer],
    points: 10,
    ...(n === 3 ? { rewards: { keys: ["blue"] } } : {}),
  }));
  const theme = {
    format: "quest-theme",
    version: 1,
    title: "Helix Research Station",
    badge: "cpu",
    audio: {},
    characters: [
      { id: "web", name: "Explorer" },
      { id: "thunder", name: "Engineer" },
      { id: "shield", name: "Guard" },
    ],
    world: { startMap: "atrium", maps, transports, entities },
    studio: { version: 1, scenes },
  };
  return {
    game: normalize({ format: "quest-game", version: 1, theme, challenges, files: {} }),
    media: {},
  };
}
