// Shared Studio and game renderer. World coordinates are X, height, tile Y.
import {
  cameraTurn,
  followCamera,
  idleCameraTurn,
  walkZoom,
  wallOpacity,
} from "./follow-camera.mjs";
import { roomPortals } from "./room-portals.mjs";
import { entityAnchor } from "./chat-links.mjs";
import { WALK_SPEED, walkGait } from "./free-movement.mjs";
import { MOVE_INTERVAL } from "./player-movement.mjs";
import { isAvatarAction } from "./player-emotes.mjs";
import { danceLimbs, dancePose } from "./player-dance.mjs";
import { samplePlayerReplay, updatePlayerReplays } from "./player-replay.mjs";
import { challengeTiles } from "./challenge-icon.mjs";
import { walkMotion } from "./walk-motion.mjs";
import { fadeObject, fadingBatch } from "./scene-fade.mjs";
import { importedKit } from "./imported-model.mjs";
import { modelKit } from "./asset-model.mjs";
import * as T from "three";
import {
  ceilingHeight,
  fence,
  interior,
  landscape,
  skies,
  skyDome,
  upperWall,
} from "./surroundings.mjs";
import { boundaryFor, palettes, tiles, key, safeProps } from "./studio-scene.mjs";

const tau = 2 * Math.PI;
const clamp = (n, a, b) => Math.max(a, Math.min(n, b));
const shadowColor = 0x040b18,
  ivory = 0xc8d7e5,
  black = 0x111c31,
  amber = 0xffb94c;
function haloTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d"),
    gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, "#ffffffff");
  gradient.addColorStop(0.25, "#ffffffaa");
  gradient.addColorStop(0.68, "#ffffff32");
  gradient.addColorStop(1, "#ffffff00");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 96, 96);
  return new T.CanvasTexture(canvas);
}

export function renderRoom(
  canvas,
  {
    engine,
    map,
    scene: plan,
    designs = {},
    media,
    playerId = "",
    challenges,
    entities,
    editing = false,
    walk = false,
    autoCamera = true,
    stepInterval = MOVE_INTERVAL,
    freeMove,
    isSteering,
    unlockedRoutes = [],
    travel,
    onSelect,
    onTurn,
    onNavigate,
    onError,
    initialView,
    onPlayer,
    onInteract,
    onSelf,
    onPlayerLabels,
  },
) {
  const room = engine.mapInfo(map);
  const { left, right, top, bottom } = room.bounds;
  const cx = (left + right) * 0.5,
    cz = (top + bottom) * 0.5,
    w = right - left + 1,
    d = bottom - top + 1;
  const { floor, slots, borders } = tiles(engine, map);
  const props = safeProps(slots, plan.props);
  const sky = skies[boundaryFor(plan, room)];
  const colors = palettes[plan.palette],
    { wall, trim, accent } = colors;
  const scene = new T.Scene(),
    halo = haloTexture();
  const orbitDistance = Math.max(65, Math.hypot(w, d) + 5);
  const camera = walk
    ? new T.PerspectiveCamera(60, 1, 0.06, 110)
    : new T.OrthographicCamera(-1, 1, 1, -1, 0.01, orbitDistance * 2 + 40);
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(1.7, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const brightness = (plan.brightness / 100) * (sky?.intensity ?? 1);
  scene.add(new T.HemisphereLight(sky?.ambient ?? 0xe4f2ff, 0x73739b, 1.54 * brightness));
  const sun = new T.DirectionalLight(sky?.direct ?? 0xfff5e2, 2.04 * brightness);
  if (sky) sun.position.set(cx - 4, 17, cz - 11);
  else sun.position.set(cx + 6, 17, cz + 8);
  sun.target.position.set(cx, 0, cz);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const range = Math.max(w, d) * 0.74 + 2;
  // Keep the complete floor between the shadow camera's clipping planes.
  sun.position.sub(sun.target.position).setLength(range + 8).add(sun.target.position);
  Object.assign(sun.shadow.camera, {
    left: -range,
    right: range,
    top: range,
    bottom: -range,
    near: 0.5,
    far: 2 * range + 16,
  });
  sun.shadow.normalBias = 0.022;
  sun.shadow.bias = -0.0004;
  scene.add(sun, sun.target);
  const rim = new T.DirectionalLight(sky ? sky.mist : colors.light, (sky ? 0.92 : 1.6) * brightness);
  rim.position.set(-6, 5, -5);
  scene.add(rim);
  let skybox;
  if (walk && sky) {
    skybox = skyDome(scene, sky, plan.panorama, media, () => {
      dirty = true;
    });
    scene.fog = new T.Fog(sky.mist, 8, 68);
  } else if (walk) {
    scene.background = new T.Color(trim);
    scene.fog = new T.FogExp2(trim, 0.042);
  }
  const box = new T.BoxGeometry(),
    cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 12);
  const gem = new T.OctahedronGeometry(0.5),
    sphere = new T.SphereGeometry(0.5, 12, 9);
  const ring = new T.TorusGeometry(0.48, 0.024, 6, 32);
  const shapes = [box, cylinder, gem, sphere, ring],
    batches = new Map(),
    materials = new Map(),
    lights = [];
  const targets = [],
    bordersBySide = [[], [], [], []],
    ceiling = [],
    upperWalls = [];
  const roofSection = 4;
  const backdropSection = -2;
  const obstructions = new Set(),
    fadeResources = [];
  const unit = new T.Box3(new T.Vector3(-0.5, -0.5, -0.5), new T.Vector3(0.5, 0.5, 0.5));
  const extent = new T.Box3();
  let object = null;
  function beginObject(solid = false) {
    if (!walk) return;
    object = fadeObject(solid);
    obstructions.add(object);
  }
  let section = -1,
    upper = false,
    origin = new T.Matrix4();
  function material(color, lit = false) {
    const k = color + ":" + lit;
    if (!materials.has(k))
      materials.set(
        k,
        lit
          ? new T.MeshBasicMaterial({ color })
          : new T.MeshStandardMaterial({ color, metalness: 0.12, roughness: 0.78 }),
      );
    return materials.get(k);
  }
  const local = new T.Object3D();
  function part(shape, color, x, y, z, width, height, depth, lit = false, rx = 0, ry = 0, rz = 0) {
    const k = [section, upper, shape.id, lit, !!object].join("/");
    if (!batches.has(k)) batches.set(k, { section, upper, shape, lit, list: [] });
    local.position.set(x, y, z);
    local.rotation.set(rx, ry, rz);
    local.scale.set(width, height, depth);
    local.updateMatrix();
    const matrix = new T.Matrix4().multiplyMatrices(origin, local.matrix);
    if (object) object.bounds.union(extent.copy(unit).applyMatrix4(matrix));
    batches.get(k).list.push({ matrix, color: new T.Color(color), object });
  }
  const block = (...a) => part(box, ...a),
    disk = (...a) => part(cylinder, ...a);
  const at = (x, z, turn = 0) => {
    origin.makeRotationY((turn * Math.PI) / 2);
    origin.setPosition(x, 0, z);
  };
  function glow(x, y, z, color, r, opacity = 0.44) {
    const p = new T.Vector3(x, y, z).applyMatrix4(origin);
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: halo,
        blending: T.AdditiveBlending,
        color,
        opacity,
        transparent: true,
        depthWrite: false,
      }),
    );
    s.position.copy(p);
    s.scale.setScalar(r);
    scene.add(s);
    lights.push(s);
    object?.sprite(s);
  }
  // Keep live targets separate from Studio picking. Bounds stay attached to
  // the object so late-loading models update both the hit box and the prompt.
  const interactables = new Map(), activeTargets = new Map();
  function register(key, x, z, size = 1) {
    if (onInteract && object) interactables.set(key, { x, z, size, bounds: object.bounds });
  }
  function interactions(prompts) {
    for (const [key, target] of activeTargets) {
      if (prompts.some(prompt => prompt.key === key && prompt.label === target.item.label)) continue;
      scene.remove(target.highlight);
      activeTargets.delete(key);
    }
    for (const { key, label } of prompts) {
      const target = interactables.get(key);
      if (!target || activeTargets.has(key)) continue;
      const highlight = new T.Mesh(ring, material(0x8effd5, true));
      highlight.position.set(target.x, 0.08, target.z);
      highlight.rotation.x = Math.PI / 2;
      highlight.scale.setScalar(target.size + 0.26);
      scene.add(highlight);
      activeTargets.set(key, { ...target, highlight, item: { kind: "interaction", id: key, label } });
    }
    dirty = true;
  }
  function mark(item, x, z, height = 1, size = 1) {
    targets.push({
      item,
      bounds: new T.Box3(
        new T.Vector3(x - size * 0.47, 0, z - size * 0.47),
        new T.Vector3(x + size * 0.47, height, z + size * 0.47),
      ),
    });
  }
  at(cx, cz);
  // Non-interactive surroundings share batches but never cast shadows into the room.
  section = backdropSection;
  if (sky) {
    landscape({ sky, w, d, block, part, shapes, panorama: plan.panorama, walk });
  } else if (walk) {
    interior(block, colors, w, d, false);
    section = roofSection;
    interior(block, colors, w, d, true);
  }
  section = -1;
  block(black, 0, -0.36, 0, w + 0.16, 0.58, d + 0.16);
  block(trim, 0, -0.56, 0, w - 0.16, 0.35, d - 0.16);
  block(accent, 0, -0.42, 0, w + 0.17, 0.037, d + 0.17, true);
  block(sky ? 0x50693e : wall, 0, -0.1, 0, w + 0.22, 0.11, d + 0.22);
  for (const { x, y } of floor) {
    const variation = ((x * 3 + y * 13 + x * y) % 13) / 170;
    at(x, y);
    if (sky) {
      const turf = new T.Color(sky.grass).offsetHSL(0, 0, variation - 0.045);
      block(turf, 0, -0.041, 0, 1, 0.085, 1);
      if ((x * 3 + y * 7) % 5 < 2) {
        for (let j = 0; j < 3; j++)
          block(0x8dba58, -0.3 + j * 0.08, 0.026, 0.22, 0.035, 0.08, 0.03, false, 0, 0, (1 - j) * 0.4);
      }
      continue;
    }
    const color = new T.Color(colors.floor).offsetHSL(0, 0, variation).getHex();
    block(color, 0, -0.041, 0, 0.984, 0.085, 0.984);
    if ((x + y) % 3 === 0) block(wall, -0.405, 0.005, -0.405, 0.075, 0.009, 0.075);
    if ((x === room.spawn.x || y === room.spawn.y) && (x + y) % 2 === 0)
      block(ivory, -0.44, 0.006, 0.39, 0.032, 0.01, 0.13);
  }
  // Side sections facing the editor camera are cut away as the orbit changes.
  for (const { x, y, side } of borders) {
    section = side;
    at(x, y, -side);
    if (sky) {
      fence(block, x, y);
      continue;
    }
    if (walk) {
      upper = true;
      upperWall(block, colors, x + y);
      upper = false;
    }
    block(trim, 0, 1, -0.56, 1.012, 2.12, 0.19);
    block(wall, 0, 1, -0.45, 0.946, 1.78, 0.14);
    block(black, 0, 0.15, -0.36, 0.99, 0.28, 0.12);
    block(black, 0, 1.79, -0.35, 1, 0.19, 0.15);
    block(ivory, 0, 2.08, -0.49, 0.992, 0.09, 0.36);
    if ((x + y) % 4 === 0) {
      block(trim, 0, 1, -0.33, 0.32, 2.14, 0.34);
      block(wall, 0, 1, -0.13, 0.22, 1.83, 0.1);
      block(accent, 0, 1.45, -0.07, 0.085, 0.7, 0.03, true);
      block(black, 0, 0.3, -0.12, 0.38, 0.55, 0.28);
    } else {
      block(accent, 0, 1.77, -0.266, 0.89, 0.047, 0.02, true);
      block(trim, 0, 1.07, -0.36, 0.88, 0.8, 0.08);
      block(0x132538, 0, 1.08, -0.307, 0.78, 0.64, 0.04);
      for (let j = 0; j < 3; j++)
        block(j === 1 ? colors.light : wall, 0, 0.91 + j * 0.16, -0.28, 0.68, 0.036, 0.03, j === 1);
      block(accent, 0, 0.235, -0.293, 0.8, 0.03, 0.03, true);
    }
  }
  section = -1;
  const occupied = new Set(props.map((p) => key(p.x, p.y)));
  for (const { x, y } of slots) {
    at(x, y);
    if (!occupied.has(key(x, y))) {
      beginObject(true);
      if (sky) {
        block(0x355542, 0, 0.23, 0, 0.94, 0.56, 0.94);
        block(0x568341, 0, 0.55, 0, 0.99, 0.35, 0.99);
        block(0x78a54d, 0, 0.73, 0, 0.87, 0.1, 0.87);
      } else {
        block(wall, 0, 0.32, 0, 0.99, 0.72, 0.99);
        block(trim, 0, 0.69, 0, 0.94, 0.055, 0.94);
        block(colors.floor, 0, 0.74, 0, 0.9, 0.06, 0.9);
      }
    }
    if (editing && !occupied.has(key(x, y))) mark({ kind: "slot", x, y }, x, y, 0.76);
  }
  function crate(x, h, z, s) {
    block(0xc77735, x, h + s * 0.5, z, s, s, s);
    for (const i of [-1, 1]) {
      block(0x563c39, x + i * s * 0.32, h + s * 0.5, z, s * 0.1, s * 1.035, s * 1.04);
      block(0xea9d4c, x, h + s * (0.5 + i * 0.39), z, s * 1.04, s * 0.075, s * 1.05);
    }
    block(0xffdf9a, x, h + s * 0.57, z + s * 0.51, s * 0.33, s * 0.17, 0.025);
  }
  function display(color) {
    block(trim, 0, 0.34, 0, 0.73, 0.69, 0.52);
    block(black, 0, 0.73, 0, 0.94, 0.12, 0.67);
    block(black, 0, 1, -0.16, 0.87, 0.55, 0.1, false, -0.2);
    block(color, 0, 1, -0.101, 0.77, 0.436, 0.02, true, -0.2);
    for (let i = 0; i < 3; i++)
      block(0x153758, -0.12, 1.11 - 0.094 * i, -0.065, 0.41 - 0.08 * i, 0.034, 0.03, true);
    block(wall, 0, 0.81, 0.22, 0.55, 0.036, 0.18);
    for (let i = 0; i < 3; i++) block(color, -0.14 + i * 0.14, 0.84, 0.22, 0.08, 0.012, 0.1, true);
    block(color, 0, 0.3, 0.27, 0.37, 0.032, 0.02, true);
  }
  const kit = modelKit(),
    imported = importedKit(media),
    animated = [];
  for (const p of props) {
    const { asset, x, y } = p;
    beginObject(true);
    at(x, y, p.turn);
    block(trim, 0, 0.035, 0, 0.97, 0.1, 0.97);
    const replacement = designs[`prop:${map}:${x}:${y}`] || designs["prop:" + asset];
    if (replacement) {
      const model = custom(replacement, x, y, 1, 0.085);
      model.group.rotation.y = (p.turn * Math.PI) / 2;
    } else if (asset === "rack") {
      block(black, 0, 1, 0, 0.87, 1.92, 0.8);
      block(wall, 0, 1.99, 0, 0.93, 0.07, 0.87);
      for (const i of [-1, 1]) block(wall, i * 0.41, 1, 0.4, 0.07, 1.91, 0.09);
      for (let i = 0; i < 7; i++) {
        block(trim, 0, 0.28 + i * 0.235, 0.416, 0.7, 0.19, 0.07);
        block(i % 3 ? accent : amber, 0.242, 0.28 + i * 0.235, 0.46, 0.11, 0.039, 0.015, true);
        block(wall, -0.12, 0.28 + i * 0.235, 0.46, 0.32, 0.067, 0.015);
      }
      block(accent, 0, 1.86, 0.424, 0.66, 0.054, 0.06, true);
    } else if (asset === "reactor") {
      for (const h of [0.2, 2.04]) {
        disk(trim, 0, h, 0, 1, 0.25, 1);
        disk(ivory, 0, h + 0.14, 0, 0.89, 0.09, 0.89);
        disk(accent, 0, h + 0.196, 0, 0.84, 0.04, 0.84, true);
      }
      disk(accent, 0, 1.14, 0, 0.65, 1.52, 0.65, true);
      for (let i = 0; i < 4; i++) {
        const a = (i * tau) / 4 + 0.65;
        block(trim, 0.42 * Math.cos(a), 1.14, 0.42 * Math.sin(a), 0.097, 1.64, 0.097);
      }
      for (const h of [0.58, 1.72]) disk(wall, 0, h, 0, 0.89, 0.084, 0.89);
      disk(trim, 0, 2.31, 0, 0.55, 0.11, 0.55);
      disk(accent, 0, 2.388, 0, 0.36, 0.055, 0.36, true);
      glow(0, 1.33, 0.21, accent, 3.2, 0.63);
    } else if (asset === "plant") {
      disk(ivory, 0, 0.27, 0, 0.69, 0.46, 0.69);
      disk(trim, 0, 0.51, 0, 0.73, 0.12, 0.73);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        part(
          gem,
          [0x37ab88, 0x82d971, 0x219566][i % 3],
          Math.sin(a) * 0.196,
          0.83 + (i % 3) * 0.1,
          Math.cos(a) * 0.196,
          0.25,
          0.93,
          0.28,
          false,
          Math.cos(a) * 0.61,
          0,
          -Math.sin(a) * 0.61,
        );
      }
    } else if (asset === "console") display(accent);
    else if (asset === "beacon") {
      disk(black, 0, 0.22, 0, 0.56, 0.35, 0.56);
      disk(wall, 0, 0.92, 0, 0.15, 1.4, 0.15);
      disk(accent, 0, 1.62, 0, 0.22, 0.78, 0.22, true);
      disk(trim, 0, 2.06, 0, 0.26, 0.1, 0.26);
      glow(0, 1.61, 0, accent, 2.1);
    } else if (asset === "crate") {
      crate(0, 0.095, 0, 0.8);
      if ((x + y) % 2) crate(0.07, 0.9, 0.025, 0.6);
    } else {
      disk(0xd6683e, 0, 0.57, 0, 0.74, 1, 0.74);
      for (const h of [0.16, 0.57, 0.99]) disk(trim, 0, h, 0, 0.785, 0.08, 0.785);
      disk(amber, 0, 1.09, 0, 0.54, 0.03, 0.54);
    }
    if (editing)
      mark(
        { ...p, kind: "prop" },
        x,
        y,
        asset === "reactor" ? 2.4 : asset === "rack" || asset === "beacon" ? 2 : 1.1,
      );
  }
  const links = roomPortals(engine, map, travel);
  const portalTargets = new Map();
  if (!walk && engine.world.transports.some((t) => t.to === map))
    links.push({ id: "return", location: room.spawn });
  for (const t of links) {
    const { x, y } = t.location;
    beginObject();
    at(x, y, x === left ? 1 : x === right ? -1 : 0);
    const color =
      t.lock && !unlockedRoutes.includes(t.id) ? amber : t.id === "return" ? 0xb195ff : 0x44ffe0;
    for (const i of [-1, 1]) {
      block(trim, i * 0.445, 1, 0, 0.17, 2, 0.34);
      block(color, i * 0.365, 0.94, 0, 0.048, 1.82, 0.21, true);
      block(ivory, i * 0.45, 0.2, 0, 0.237, 0.42, 0.45);
    }
    block(trim, 0, 2.04, 0, 1.12, 0.26, 0.39);
    block(color, 0, 2.05, 0.21, 0.64, 0.092, 0.037, true);
    block(color, 0, 0.016, 0, 0.82, 0.025, 0.51, true);
    glow(0, 1.18, 0, color, 2.1, 0.49);
    if (onPlayerLabels) portalTargets.set("portal:" + t.id, { x, z: y, bounds: object.bounds });
    if (t.lock && !unlockedRoutes.includes(t.id)) register("door:" + t.id, x, y);
    if (editing && t.id !== "return") mark({ kind: "door", id: t.id }, x, y, 2.19);
  }
  function custom(look, x, z, size = 1, height = 0) {
    const owner = object;
    const model = look.src
      ? imported.make(
          look,
          (child) => {
            const blocker = owner || model.blocker;
            if (model.avatar || blocker) model.group.updateWorldMatrix(true, true);
            if (model.avatar) model.headHeight = new T.Box3().setFromObject(child).max.y;
            if (blocker) {
              blocker.model(child);
              if (blocker.opacity !== 1) blocker.fade(blocker.opacity);
            }
            dirty = true;
          },
          (error) => {
            console.warn("Using a placeholder for an unavailable 3D model.", error);
            const fallback = new T.Mesh(box, material(0x9bf1da));
            fallback.scale.set(0.65, 1, 0.65);
            fallback.position.y = 0.5;
            model.group.add(fallback);
            model.headHeight = 1;
            (owner || model.blocker)?.model(fallback);
            dirty = true;
          },
        )
      : kit.make(look);
    model.group.position.set(x, height, z);
    model.group.scale.setScalar(size);
    scene.add(model.group);
    object?.model(model.group);
    if (model.animated) animated.push(model);
    return model;
  }
  for (const c of challenges.filter((c) => c.map === map)) {
    beginObject(c.icon === "boss" && !c.solved);
    const size = c.icon === "boss" ? c.iconSize || 1 : 1;
    const x = c.location.x + (size - 1) / 2,
      z = c.location.y + (size - 1) / 2;
    at(x, z);
    const color = c.solved ? 0x6dd3a8 : c.icon === "boss" ? 0xff706d : amber;
    disk(trim, 0, 0.047, 0, 0.87 * size, 0.105, 0.87 * size);
    disk(color, 0, 0.12, 0, 0.78 * size, 0.054, 0.78 * size, true);
    disk(black, 0, 0.157, 0, 0.63 * size, 0.045, 0.63 * size);
    const look = designs[(c.icon === "boss" ? "boss:" : "challenge:") + c.id];
    if (look && !c.solved) {
      custom(look, x, z, size, 0.18 * size);
      part(ring, color, 0, 0.13, 0, 0.965 * size, 0.965 * size, 0.965 * size, true, Math.PI / 2);
    } else if (!c.solved) {
      part(gem, color, 0, 0.87 * size, 0, 0.63 * size, 1.02 * size, 0.63 * size, true);
      part(gem, 0xfff2b7, 0, 0.88 * size, 0.016, 0.454 * size, 0.65 * size, 0.64 * size, true);
      part(ring, color, 0, 0.4 * size, 0, 0.8 * size, 0.8 * size, 0.8 * size, true, Math.PI / 2);
      glow(0, 0.85 * size, 0, color, 1.88 * size);
    }
    if (!c.solved) register("challenge:" + c.id, x, z, size);
    if (editing) mark({ kind: "challenge", id: c.id }, x, z, 1.4 * size, size);
  }
  const entityTargets = new Map();
  let reactionTarget;
  for (const e of entities.filter((e) => e.map === map)) {
    const x = e.location.x + ((e.size || 1) - 1) / 2,
      z = e.location.y + ((e.size || 1) - 1) / 2;
    at(x, z);
    const look = designs[(e.invisible ? "artifact:" : "character:") + e.id];
    if (e.invisible && !look && !editing) {
      // An invisible interaction can share the player's tile without a 3D mesh.
      if (onPlayerLabels) entityTargets.set(e.id, { x, z });
      continue;
    }
    beginObject(!e.invisible);
    if (e.invisible) {
      // During play only discovered artifacts reach this renderer.
      if (look) {
        custom(look, x, z);
        part(ring, 0xf394ff, 0, 0.037, 0, 0.88, 0.88, 0.88, true, Math.PI / 2);
      } else if (editing) {
        part(gem, 0xf394ff, 0, 0.42, 0, 0.44, 0.65, 0.44, true);
        glow(0, 0.5, 0, 0xe665fa, 1.1);
      }
    } else if (look) {
      custom(look, x, z);
      part(gem, 0xe89bff, 0, 2.14, 0, 0.28, 0.45, 0.28, true);
    } else {
      disk(shadowColor, 0, 0.034, 0, 0.72, 0.05, 0.72);
      block(0x996bff, 0, 0.69, 0, 0.54, 0.72, 0.4);
      block(ivory, 0, 1.29, 0, 0.61, 0.56, 0.58);
      block(black, 0, 1.29, 0.276, 0.52, 0.32, 0.094);
      block(0xebbdff, 0, 1.28, 0.333, 0.29, 0.069, 0.036, true);
      for (const i of [-1, 1]) {
        block(trim, i * 0.154, 0.23, 0, 0.21, 0.4, 0.27);
        block(ivory, i * 0.34, 0.8, 0, 0.17, 0.44, 0.3);
      }
      part(gem, 0xe89bff, 0, 1.93, 0, 0.28, 0.45, 0.28, true);
    }
    if (onPlayerLabels) entityTargets.set(e.id, { x, z, bounds: object?.bounds });
    register((e.invisible ? "artifact:" : "character:") + e.id, x, z, e.size);
    if (editing) mark({ kind: e.invisible ? "artifact" : "character", id: e.id }, x, z, 1.9);
  }
  object = null;
  at(room.spawn.x, room.spawn.y);
  if (editing) {
    part(ring, 0x79ffe4, 0, 0.036, 0, 1.05, 1.05, 1.05, true, Math.PI / 2);
    mark({ kind: "spawn", id: "spawn" }, room.spawn.x, room.spawn.y, 1.8);
  }
  for (const batch of batches.values()) {
    const surface = material(0xffffff, batch.lit);
    let mesh;
    if (batch.list[0].object) {
      mesh = fadingBatch(batch, surface, fadeResources);
    } else {
      const wall = walk && batch.section >= 0 && batch.section !== roofSection;
      mesh = new T.InstancedMesh(batch.shape, wall ? surface.clone() : surface, batch.list.length);
      if (wall) fadeResources.push(mesh.material);
      batch.list.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });
    }
    mesh.castShadow =
      !batch.lit && !batch.upper && batch.section !== roofSection && batch.section !== backdropSection;
    mesh.receiveShadow = !batch.lit;
    scene.add(mesh);
    if (batch.upper) upperWalls.push(mesh);
    if (batch.section === roofSection) ceiling.push(mesh);
    else if (batch.section >= 0) bordersBySide[batch.section].push(mesh);
  }
  function explorer(color = 0xff9052, id = "", other = false) {
    const look = designs["player:" + id];
    const model = look ? custom(look, 0, 0) : null;
    // Move the body independently of the floor ring and camera target.
    const group = new T.Group(), body = model?.group || new T.Group(), limbs = [];
    group.add(body);
    scene.add(group);
    // Unrigged imports and the basic explorer use the body for the bow.
    const articulated = !!look && !look.src;
    function add(c, x, y, z, w, h, d, lit = false) {
      const mesh = new T.Mesh(box, material(c, lit));
      mesh.position.set(x, y, z);
      mesh.scale.set(w, h, d);
      mesh.castShadow = true;
      body.add(mesh);
      return mesh;
    }
    function limb(c, x, joint, width, height, depth) {
      const pivot = new T.Group();
      pivot.position.set(x, joint, 0);
      body.add(pivot);
      pivot.add(add(c, 0, -height / 2, 0, width, height, depth));
      limbs.push(pivot);
    }
    if (!model) {
      add(color, 0, 0.72, 0, 0.51, 0.59, 0.38);
      add(black, 0, 0.68, -0.225, 0.43, 0.48, 0.18);
      add(accent, 0, 0.76, -0.32, 0.27, 0.08, 0.03, true);
      add(ivory, 0, 1.25, 0, 0.59, 0.55, 0.54);
      add(black, 0, 1.25, 0.24, 0.56, 0.32, 0.15);
      add(accent, 0, 1.26, 0.323, 0.37, 0.047, 0.02, true);
      for (const i of [-1, 1]) {
        add(color, 0.316 * i, 1.25, 0, 0.091, 0.27, 0.28);
        limb(black, i * 0.15, 0.5, 0.224, 0.49, 0.31);
        limb(color, i * 0.347, 1, 0.17, 0.54, 0.28);
      }
    }
    if (other) {
      const marker = new T.Mesh(ring, material(color, true));
      marker.rotation.x = Math.PI / 2;
      marker.position.y = 0.034;
      group.add(marker);
    }
    const blocker = other ? fadeObject(false) : null;
    if (model) model.avatar = true;
    if (blocker) {
      if (model) model.blocker = blocker;
      blocker.model(group);
      obstructions.add(blocker);
    }
    if (model && !look.src) model.headHeight = (blocker?.bounds ?? new T.Box3().setFromObject(body)).max.y;
    return { group, body, model, id, limbs, color, blocker, articulated };
  }
  const playerColor = p => p.role === "admin" ? 0x69cdff : p.teammate ? 0x57eeae : 0xb199ff;
  const hero = explorer(0xff9052, playerId),
    others = new Map();
  hero.group.position.set(room.spawn.x, 0, room.spawn.y);
  const bosses = new Set(challenges.filter(c => c.map === map && c.icon === "boss")
    .flatMap(c => challengeTiles(c).map(p => key(p.x, p.y))));
  const solid = (x, y) => engine.blocked(map, x, y) || bosses.has(key(x, y));
  const canVisit = (x, y) => !solid(x, y) && !engine.transitionAt(map, x, y);
  const tileMarker = new T.Group();
  if (freeMove) {
    // Translucent fill and four small corner brackets leave the floor visible.
    const plane = new T.PlaneGeometry();
    shapes.push(plane);
    const paint = (opacity) => {
      const m = new T.MeshBasicMaterial({ color: 0x8bffdb, opacity, transparent: true, depthWrite: false });
      materials.set("tile-" + opacity, m);
      return m;
    };
    function strip(x, z, width, depth, ink) {
      const mesh = new T.Mesh(plane, ink);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0, z);
      mesh.scale.set(width, depth, 1);
      tileMarker.add(mesh);
    }
    strip(0, 0, 0.97, 0.97, paint(0.13));
    const line = paint(0.64);
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      strip(i * 0.367, j * 0.465, 0.22, 0.024, line);
      strip(i * 0.465, j * 0.355, 0.024, 0.196, line);
    }
    scene.add(tileMarker);
  }
  let replays = new Map();
  if (walk) hero.group.rotation.y = initialView?.facing ?? Math.PI;
  const selection = new T.Mesh(ring, material(0xffffff, true));
  selection.rotation.x = Math.PI / 2;
  selection.visible = false;
  selection.scale.setScalar(1.32);
  scene.add(selection);
  const defaultPitch = walk ? (sky ? 0.4 : 0.47) : 0.66;
  let yaw = initialView?.yaw ?? (walk ? 0 : 0.59),
    pitch = initialView?.pitch ?? defaultPitch;
  let scale = initialView?.scale ?? 1,
    center = new T.Vector3(cx, 0.67, cz);
  if (initialView?.center) center.fromArray(initialView.center);
  const view = () => ({ yaw, pitch, scale, center: center.toArray(), facing: hero.group.rotation.y });
  const reportHeading = () => {
    if (walk) onTurn?.(cameraTurn(yaw), yaw);
  };
  const follow = followCamera(scale);
  const idleTurn = idleCameraTurn();
  const motion = walkMotion(stepInterval);
  reportHeading();
  let drag = null,
    frame,
    prev = 0,
    dirty = true,
    disposed = false;
  const ray = new T.Raycaster();
  let hover = null, hoverKind = null;
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: ((event.clientX - rect.left) * 2) / rect.width - 1,
        y: 1 - ((event.clientY - rect.top) * 2) / rect.height,
      },
      camera,
    );
    let nearest = Infinity,
      hit = null;
    function check(bounds, item) {
      const p = ray.ray.intersectBox(bounds, new T.Vector3());
      if (!p) return;
      const dist = p.distanceTo(camera.position);
      if (dist < nearest) {
        nearest = dist;
        hit = item;
      }
    }
    for (const t of targets) check(t.bounds, t.item);
    for (const t of activeTargets.values()) check(t.bounds, t.item);
    for (const [name, v] of others)
      check(new T.Box3().setFromObject(v.group), { kind: "player", id: name });
    if (onSelf) check(new T.Box3().setFromObject(hero.body), { kind: "self" });
    return hit;
  }
  function updateCursor() {
    const hit = hover && !drag ? pick(hover) : null;
    const kind = hit?.kind;
    const cursor = kind === "interaction" ? hit : kind;
    if (hoverKind === cursor) return;
    hoverKind = cursor;
    canvas.classList.toggle("over-interaction", kind === "interaction");
    const overPlayer = kind === "player" || kind === "self";
    canvas.classList.toggle("over-player", overPlayer);
    if (kind === "self") canvas.title = "Emoji reactions (R)";
    else if (kind === "interaction") canvas.title = hit.label;
    else if (overPlayer) canvas.title = "Click for player and chat options";
    else canvas.removeAttribute("title");
  }
  function leave() {
    hover = null;
    updateCursor();
  }
  function down(e) {
    if (drag) return;
    leave();
    idleTurn.cancel();
    drag = {
      pointer: e.pointerId,
      moved: false,
      pressed: onInteract ? pick(e) : null,
      x: e.clientX,
      y: e.clientY,
      dx: 0,
      dy: 0,
      yaw,
      pitch,
      center: center.clone(),
      pan: !walk && (e.button === 2 || e.shiftKey),
    };
    canvas.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag && (onPlayer || onInteract) && e.pointerType !== "touch") {
      hover = { clientX: e.clientX, clientY: e.clientY };
      updateCursor();
      return;
    }
    if (drag?.pointer !== e.pointerId) return;
    drag.dx = e.clientX - drag.x;
    drag.dy = e.clientY - drag.y;
    if (Math.hypot(drag.dx, drag.dy) >= 5) drag.moved = true;
    if (drag.pan) {
      const factor = (camera.right - camera.left) / canvas.clientWidth;
      center
        .copy(drag.center)
        .add(
          new T.Vector3(-drag.dx, 0, -drag.dy)
            .applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
            .multiplyScalar(factor),
        );
    } else {
      yaw = drag.yaw - drag.dx * 0.009;
      pitch = clamp(drag.pitch + drag.dy * 0.008, 0.13, 1.48);
      reportHeading();
    }
    dirty = true;
  }
  function up(e) {
    if (drag?.pointer !== e.pointerId) return;
    const { pressed } = drag;
    const click = e.type === "pointerup" && e.button === 0 && !drag.moved &&
      Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5;
    drag = null;
    if (click) {
      const hit = pick(e);
      if (hit?.kind === "interaction" || pressed?.kind === "interaction") {
        if (hit === pressed) onInteract?.(hit.id);
      } else if (hit?.kind === "player") onPlayer?.(hit.id);
      else if (hit?.kind === "self") onSelf?.();
      else onSelect?.(hit);
    }
    if (e.type === "pointerup" && (onPlayer || onInteract) && e.pointerType !== "touch") move(e);
  }
  function zoom(by) {
    scale = walk ? walkZoom(scale * by) : clamp(scale * by, 0.48, 5);
    dirty = true;
  }
  function wheel(e) {
    e.preventDefault();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1);
    zoom(Math.exp(-clamp(pixels, -100, 100) * 0.002));
  }
  const listeners = {
    pointerdown: down,
    pointerleave: leave,
    pointermove: move,
    pointerup: up,
    pointercancel: up,
    lostpointercapture: up,
    wheel,
    contextmenu: (e) => e.preventDefault(),
    webglcontextlost: () => onError?.(),
  };
  for (const [k, fn] of Object.entries(listeners)) canvas.addEventListener(k, fn, { passive: false });
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (width < 1 || height < 1) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    dirty = true;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  function animate(actor, now, dt, wallTime) {
    const { group, limbs, replay } = actor;
    let moving = false;
    let speed = WALK_SPEED;
    if (actor === hero) {
      const point = freeMove ? freeMove(dt, yaw / (Math.PI / 2), solid) : motion.sample(now);
      actor.steering = freeMove ? point?.steering : isSteering?.();
      if (!point) return;
      const dx = point.x - group.position.x,
        dz = point.z - group.position.z;
      if (freeMove) {
        if (!dx && !dz && !point.moving && !actor.walking && !actor.dance && !actor.dancing) return;
        if (dt > 0) speed = Math.hypot(dx, dz) / dt;
      }
      actor.walking = point.moving;
      if (point.moving && (dx || dz)) group.rotation.y = Math.atan2(dx, dz);
      group.position.set(point.x, 0, point.z);
      moving = point.moving;
      dirty = true;
    } else if (replay) {
      const { point } = samplePlayerReplay(replay, now);
      const dx = point.x - group.position.x, dz = point.y - group.position.z;
      if (dt > 0) speed = Math.hypot(dx, dz) / dt;
      if (dx || dz) group.rotation.y = Math.atan2(dx, dz);
      group.position.set(point.x, 0, point.y);
      moving = replay.length > 0 && now < replay.startedAt + replay.duration;
      if (!moving) actor.replay = null;
      dirty = true;
    }
    const dance = !moving && actor.dance &&
      dancePose(actor.dance.expiresAt - wallTime, reducedMotion.matches, actor.dance.emoji);
    if (dance) {
      actor.body.position.set(dance.x, dance.y, 0);
      const bow = !actor.articulated && dance.slump;
      actor.body.rotation.set(bow ? bow * 0.35 : 0, bow ? dance.shake * 0.16 : dance.turn, dance.lean);
      if (actor.model) actor.model.pose(now / 1000, 0, dance);
      else danceLimbs(limbs, dance);
      actor.dancing = true;
      dirty = true;
      return;
    }
    if (actor.dancing) {
      actor.dancing = false;
      actor.body.position.set(0, 0, 0);
      actor.body.rotation.set(0, 0, 0);
      limbs.forEach(l => l.rotation.set(0, 0, 0));
      actor.model?.pose(now / 1000);
      dirty = true;
    }
    if (!moving) {
      if (actor.model && actor.moving) {
        actor.model.pose(now / 1000);
        actor.moving = false;
        dirty = true;
      } else if (!actor.model && limbs[0].rotation.x !== 0) {
        limbs.forEach((l) => (l.rotation.x = 0));
        dirty = true;
      }
      return;
    }
    const gait = walkGait(speed);
    actor.phase = (actor.phase || 0) + dt * gait.cadence;
    const stride = Math.sin(actor.phase) * gait.amplitude;
    if (actor.model) {
      actor.moving = true;
      actor.model.pose(now / 1000, stride);
    }
    limbs.forEach(
      (l, i) => (l.rotation.x = stride * (i === 0 || i === 3 ? 0.46 : -0.46)),
    );
    dirty = true;
  }
  // Project after the camera and interpolated avatars have moved. Anchor labels
  // to the actual model height, including imported meshes that finish loading later.
  const head = new T.Vector3();
  function projectLabels() {
    const anchors = new Map();
    function project(actor, name) {
      head.copy(actor.group.position);
      head.y = Math.max(0.5, actor.model?.headHeight ?? 1.53);
      if (actor.dancing) head.y += actor.body.position.y + 0.08;
      const distance = head.distanceTo(camera.position);
      head.project(camera);
      if (head.z < -1 || head.z > 1 || Math.abs(head.x) > 1 || Math.abs(head.y) > 1) return;
      // Leave room for the visible top of the helmet when looking down.
      const clearance = (0.06 + 0.31 * Math.sin(pitch)) * camera.projectionMatrix.elements[5] / distance;
      const x = (head.x + 1) / 2, y = (1 - head.y - clearance) / 2;
      head.copy(actor.group.position);
      head.y = (actor.model?.headHeight ?? 1.53) * 0.75 + actor.body.position.y;
      head.project(camera);
      anchors.set(name, { x, y, chestY: (1 - head.y) / 2, distance });
    }
    // The local avatar has no nameplate, only temporary reactions and speech.
    project(hero, "");
    others.forEach(project);
    function projectObject(anchor, { x, z, bounds }) {
      const top = Math.max(0.65, bounds?.max.y ?? 0.65);
      head.set(x, top, z);
      const distance = head.distanceTo(camera.position);
      head.project(camera);
      const y = (1 - head.y) / 2;
      head.set(x, top * 0.52, z).project(camera);
      if (Math.abs(head.z) <= 1 && Math.abs(head.x) <= 1 && Math.abs(head.y) <= 1)
        anchors.set(anchor, { x: (1 + head.x) / 2, y, chestY: (1 - head.y) / 2, distance });
    }
    const target = entityTargets.get(reactionTarget);
    if (target) projectObject(entityAnchor(reactionTarget), target);
    for (const [key, item] of activeTargets) projectObject("interaction:" + key, item);
    for (const [key, item] of portalTargets) {
      const dx = item.x - hero.group.position.x, dz = item.z - hero.group.position.z;
      if (dx * dx + dz * dz <= 24 * 24) projectObject(key, item);
    }
    onPlayerLabels(anchors);
  }
  let previousPose = 0;
  function draw(now) {
    if (disposed) return;
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.1, (now - prev) / 1000);
    prev = now;
    if (animated.length && now - previousPose >= 1000 / 24) {
      previousPose = now;
      for (const model of animated) model.pose(now / 1000);
      dirty = true;
    }
    if (walk) {
      const wallTime = Date.now();
      animate(hero, now, dt, wallTime);
      if (autoCamera && !drag) {
        const next = idleTurn.update(yaw, hero.group.rotation.y, hero.walking, hero.steering, dt);
        if (next !== yaw) {
          yaw = next;
          reportHeading();
          dirty = true;
        }
      }
      others.forEach((a) => animate(a, now, dt, wallTime));
    }
    if (!dirty) return;
    dirty = false;
    const s = Math.sin(yaw),
      c = Math.cos(yaw);
    if (walk) {
      const look = hero.group.position;
      onNavigate?.(look.x, look.z, yaw);
      for (const actor of others.values()) {
        const { x, z } = actor.group.position;
        actor.blocker.bounds.min.set(x - 0.4, 0, z - 0.32);
        actor.blocker.bounds.max.set(x + 0.4, 1.8, z + 0.32);
      }
      const { reach, height, moving, offsetX, offsetZ } = follow(
        look, yaw, pitch, scale, obstructions, dt, autoCamera, camera.aspect,
      );
      dirty = moving;
      const targetX = look.x + offsetX, targetZ = look.z + offsetZ;
      camera.position.set(targetX + s * reach, height, targetZ + c * reach);
      const lead = Math.min(0.78, reach * 0.23);
      camera.lookAt(targetX - s * lead, 1.06, targetZ - c * lead);
      skybox?.follow(camera);
      if (ceiling.length) {
        // Keep headroom at steep angles and far zoom. Stretch only the upper
        // panels about the two-tile beam, leaving doors and gameplay fixed.
        const lift = Math.max(0, height + 1.05 - ceilingHeight);
        for (const mesh of ceiling) mesh.position.y = lift;
        for (const mesh of upperWalls) {
          mesh.scale.y = 1 + lift / (ceilingHeight - 2);
          mesh.position.y = 2 * (1 - mesh.scale.y);
        }
      }
      const { x, z } = camera.position;
      const clearances = [z - top + 0.5, right + 0.5 - x, bottom + 0.5 - z, x - left + 0.5];
      bordersBySide.forEach((parts, i) => {
        const opacity = wallOpacity(clearances[i]);
        for (const mesh of parts) {
          mesh.visible = opacity > 0;
          mesh.material.opacity = opacity;
          const fading = opacity < 1;
          if (mesh.material.transparent !== fading) {
            mesh.material.transparent = fading;
            mesh.material.depthWrite = !fading;
            mesh.material.needsUpdate = true;
          }
        }
      });
    } else {
      const dir = new T.Vector3(s * Math.cos(pitch), Math.sin(pitch), c * Math.cos(pitch));
      const a = Math.abs(s),
        b = Math.abs(c);
      const height = Math.max(
        (w * b + d * a + 0.65) / camera.aspect,
        (w * a + d * b) * Math.sin(pitch) + 2.9 * Math.cos(pitch),
      );
      const h = (height * 0.56) / scale;
      camera.left = -h * camera.aspect;
      camera.right = h * camera.aspect;
      camera.top = h;
      camera.bottom = -h;
      camera.position.copy(center).addScaledVector(dir, orbitDistance);
      camera.lookAt(center);
    }
    camera.updateProjectionMatrix();
    if (!walk)
      bordersBySide.forEach((parts, i) =>
        parts.forEach((obj) => (obj.visible = [-c, s, c, -s][i] < 0.04)),
      );
    renderer.render(scene, camera);
    if (onPlayerLabels) projectLabels();
    if (hover) updateCursor();
  }
  frame = requestAnimationFrame(draw);
  return {
    view,
    refreshLabels: projectLabels,
    zoom,
    interactions,
    setAutoCamera(enabled) {
      autoCamera = enabled;
      idleTurn.cancel();
      dirty = true;
    },
    reset() {
      idleTurn.cancel();
      yaw = walk ? 0 : 0.59;
      pitch = defaultPitch;
      center.set(cx, 0.67, cz);
      scale = 1;
      reportHeading();
      dirty = true;
    },
    focus(x, y) {
      if (!walk) {
        center.set(x, 0.6, y);
        scale = Math.max(1, Math.max(w, d) / 9);
        dirty = true;
      }
    },
    select(p) {
      selection.visible = !!p;
      if (p) selection.position.set(p.x, 0.14, p.y);
      dirty = true;
    },
    /**
     * @param {{ emoji: string, expiresAt: number }} [dance]
     * @param {string} [entityId]
     */
    player(pos, players = [], dance, entityId) {
      reactionTarget = entityId;
      hero.dance = dance;
      const now = performance.now();
      if (freeMove) tileMarker.position.set(pos.x, 0.018, pos.y);
      else motion.move(pos.x, pos.y, now);
      replays = updatePlayerReplays(replays, players, now, canVisit, document.hidden, true);
      for (const [name, a] of others)
        if (!players.some((p) => p.username === name && p.hero === a.id && playerColor(p) === a.color)) {
          if (a.model) {
            const index = animated.indexOf(a.model);
            if (index !== -1) animated.splice(index, 1);
            a.model.dispose();
          }
          obstructions.delete(a.blocker);
          a.blocker.dispose();
          scene.remove(a.group);
          others.delete(name);
        }
      for (const p of players) {
        if (!others.has(p.username)) {
          const a = explorer(playerColor(p), p.hero, true);
          a.group.position.set(p.x, 0, p.y);
          others.set(p.username, a);
        }
        const a = others.get(p.username);
        a.replay = replays.get(p.username);
        a.dance = isAvatarAction(p.emote?.emoji) ? p.emote : undefined;
      }
      dirty = true;
    },
    destroy() {
      disposed = true;
      leave();
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const [k, fn] of Object.entries(listeners)) canvas.removeEventListener(k, fn);
      for (const obj of obstructions) obj.dispose();
      for (const resource of fadeResources) resource.dispose();
      skybox?.dispose();
      imported.dispose();
      kit.dispose();
      scene.traverse((obj) => {
        if (obj.isInstancedMesh) obj.dispose();
      });
      for (const g of shapes) g.dispose();
      lights.forEach((s) => s.material.dispose());
      halo.dispose();
      materials.forEach((m) => m.dispose());
      sun.shadow.dispose();
      const gl = renderer.getContext();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      renderer.dispose();
    },
  };
}
