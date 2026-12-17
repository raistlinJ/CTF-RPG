// The editor turntable and both walkthroughs share the same articulated models.
import * as T from "three";
import { danceLimbs } from "./player-dance.mjs";

const dark = "#142035",
  paper = "#f6f4e9";
export function modelKit() {
  const box = new T.BoxGeometry(),
    gem = new T.OctahedronGeometry(0.5),
    disc = new T.CylinderGeometry(0.5, 0.5, 1, 16);
  const matte = new T.MeshStandardMaterial({ roughness: 0.71, metalness: 0.12 }),
    lit = new T.MeshBasicMaterial();
  const models = new Set();
  function make(look) {
    const group = new T.Group(),
      body = new T.Group();
    group.add(body);
    const batches = new Map(),
      parts = [],
      temp = new T.Object3D();
    function pivot(parent, x, y, z) {
      const g = new T.Group();
      g.position.set(x, y, z);
      parent.add(g);
      return g;
    }
    function piece(parent, color, x, y, z, w, h, d, ry = 0, rz = 0, light = false, shape = box) {
      const material = light ? lit : matte;
      const id = [parent.id, shape.id, material.id].join("/");
      if (!batches.has(id)) batches.set(id, { parent, shape, material, items: [] });
      temp.position.set(x, y, z);
      temp.scale.set(w, h, d);
      temp.rotation.set(0, ry, rz);
      temp.updateMatrix();
      batches.get(id).items.push({ matrix: temp.matrix.clone(), color: new T.Color(color) });
    }
    const { primary: p, secondary: s, accent: a } = look;
    const b = (...args) => piece(body, ...args);
    const limbs = [];
    let head, torso;
    if (look.outfit) {
      const { skin, hairColor: hair, accessory, equipment, outfit } = look;
      const width = { slim: 0.86, standard: 1, broad: 1.12 }[look.build];
      body.scale.set(width, { tall: 1.1, medium: 1, short: 0.89 }[look.height], 1);
      torso = pivot(body, 0, 0.61, 0);
      const chest = (...args) => piece(torso, ...args);
      head = pivot(torso, 0, 0.55, 0);
      const h = (...args) => piece(head, ...args);
      chest(p, 0, 0.22, 0, 0.48, 0.54, 0.33);
      chest(s, 0, -0.02, 0, 0.46, 0.15, 0.32);
      chest(a, 0, 0.475, 0, 0.27, 0.07, 0.35);
      for (const i of [-1, 1]) {
        const leg = pivot(body, i * 0.127, 0.57, 0);
        piece(leg, s, 0, -0.224, 0, 0.217, 0.47, 0.267);
        piece(leg, dark, 0, -0.49, 0.035, 0.232, 0.152, 0.35);
        piece(leg, a, 0, -0.42, 0.165, 0.165, 0.026, 0.025);
        const arm = pivot(torso, i * 0.335, 0.4, 0);
        piece(arm, p, 0, -0.135, 0, 0.169, 0.425, 0.275);
        piece(arm, a, 0, -0.306, 0, 0.173, 0.058, 0.282);
        piece(arm, skin, 0, -0.413, 0.01, 0.146, 0.156, 0.203);
        limbs.push(leg, arm);
        if (outfit === "lab coat") {
          chest(p, i * 0.142, 0.11, 0.024, 0.229, 0.74, 0.355);
          chest("#bcd2e5", i * 0.092, 0.332, 0.215, 0.1, 0.276, 0.032, 0, -i * 0.37);
          chest("#bcd2e5", i * 0.15, 0.01, 0.21, 0.15, 0.145, 0.018);
        }
        if (outfit === "uniform") chest(a, i * 0.217, 0.467, 0, 0.134, 0.04, 0.368);
        if (outfit === "hoodie") chest(paper, i * 0.053, 0.35, 0.18, 0.018, 0.168, 0.015);
        if (outfit === "flight suit") chest(s, i * 0.16, 0.247, 0.17, 0.063, 0.48, 0.04);
      }
      if (outfit === "hoodie") {
        chest(p, 0, 0.438, -0.148, 0.607, 0.248, 0.33);
        chest(p, 0, 0.084, 0.179, 0.34, 0.134, 0.031);
      }
      if (outfit === "jacket") chest(s, 0, 0.23, 0.178, 0.042, 0.47, 0.017);
      if (equipment === "backpack") {
        chest(s, 0, 0.218, -0.23, 0.433, 0.496, 0.228);
        chest(dark, 0, 0.145, -0.342, 0.391, 0.198, 0.073);
        chest(a, 0, 0.297, -0.353, 0.288, 0.059, 0.031, 0, 0, true);
      } else if (equipment === "badge") {
        chest(a, -0.143, 0.251, 0.221, 0.132, 0.156, 0.026);
        chest(paper, -0.143, 0.239, 0.237, 0.104, 0.103, 0.011);
        chest(s, -0.143, 0.263, 0.245, 0.07, 0.02, 0.006);
      } else if (equipment === "tool belt") {
        chest(dark, 0, 0.04, 0, 0.554, 0.104, 0.428);
        for (const i of [-1, 0, 1]) chest(i ? s : a, i * 0.177, 0.02, 0.225, 0.13, 0.135, 0.082);
      } else if (equipment === "tablet") {
        limbs[3].rotation.x = -0.72;
        piece(limbs[3], dark, -0.09, -0.41, 0.094, 0.355, 0.443, 0.041);
        piece(limbs[3], a, -0.09, -0.41, 0.12, 0.302, 0.377, 0.014, 0, 0, true);
        for (let i = 0; i < 3; i++) piece(limbs[3], s, -0.1, -0.32 - i * 0.058, 0.132, 0.2, 0.028, 0.01);
      }
      if (look.hair === "helmet") {
        h(p, 0, 0.189, 0, 0.61, 0.555, 0.544);
        h(dark, 0, 0.188, 0.262, 0.562, 0.324, 0.094);
        h(a, 0, 0.196, 0.314, 0.403, 0.058, 0.025, 0, 0, true);
        for (const i of [-1, 1]) h(s, 0.307 * i, 0.166, 0, 0.073, 0.241, 0.192);
      } else {
        h(skin, 0, 0.166, 0, 0.491, 0.476, 0.445);
        for (const i of [-1, 1]) {
          h(skin, 0.251 * i, 0.12, 0, 0.052, 0.117, 0.101);
          h(dark, i * 0.109, 0.172, 0.227, 0.043, 0.056, 0.019);
          h(
            hair,
            i * 0.107,
            0.238,
            0.234,
            0.102,
            0.019,
            0.012,
            0,
            look.face === "focused" ? i * 0.23 : 0,
          );
          if (look.face === "smile")
            h("#843d3f", i * 0.054, 0.07, 0.228, 0.037, 0.022, 0.014, 0, i * 0.56);
        }
        h("#843d3f", 0, 0.06, 0.232, 0.096, 0.023, 0.012);
        if (look.hair !== "bald") {
          h(hair, 0, 0.394, -0.025, 0.545, 0.129, 0.52);
          h(hair, 0, 0.215, -0.19, 0.548, 0.325, 0.157);
          for (const i of [-1, 1])
            h(
              hair,
              i * 0.243,
              look.hair === "bob" ? 0.159 : 0.303,
              -0.04,
              0.073,
              look.hair === "bob" ? 0.52 : 0.168,
              0.401,
            );
          if (look.hair === "bun") h(hair, 0, 0.433, -0.252, 0.29, 0.228, 0.26, 0, 0.26);
          if (look.hair === "swept") h(hair, -0.058, 0.378, 0.187, 0.437, 0.115, 0.137, 0, 0.22);
        }
      }
      const front = look.hair === "helmet" ? 0.348 : 0.251;
      if (accessory === "glasses" || accessory === "goggles") {
        for (const i of [-1, 1]) {
          if (accessory === "glasses") {
            for (const j of [-1, 1]) {
              h(dark, i * 0.115, 0.169 + j * 0.065, front, 0.212, 0.019, 0.028);
              h(dark, i * 0.115 + j * 0.096, 0.17, front, 0.02, 0.132, 0.028);
            }
          } else {
            h(dark, i * 0.121, 0.161, front, 0.237, 0.172, 0.07);
            h(a, i * 0.121, 0.17, front + 0.04, 0.173, 0.101, 0.023);
          }
        }
        h(dark, 0, 0.19, front, 0.059, 0.024, 0.031);
      } else if (accessory === "headset") {
        h(dark, 0, 0.471, 0, 0.64, 0.041, 0.12);
        for (const i of [-1, 1]) {
          h(dark, i * 0.315, 0.309, 0, 0.039, 0.307, 0.12);
          h(a, i * 0.323, 0.157, 0, 0.093, 0.196, 0.189);
        }
        h(dark, 0.301, 0.072, 0.158, 0.033, 0.031, 0.312);
        h(dark, 0.22, 0.072, 0.3, 0.196, 0.041, 0.033);
      } else if (accessory === "cap") {
        h(s, 0, 0.459, -0.009, 0.607, 0.151, 0.55);
        h(a, 0, 0.395, 0.239, 0.572, 0.036, 0.315);
      }
    } else {
      const led = (x, y, z, w, h, d) => b(a, x, y, z, w, h, d, 0, 0, true);
      if (["terminal", "workstation"].includes(look.model)) {
        b(s, 0, 0.298, -0.08, 0.541, 0.596, 0.439);
        b(p, 0, 0.614, 0, 0.92, 0.102, 0.677);
        for (let i = 0; i < 3; i++) led(-0.089, 0.25 + i * 0.086, 0.144, 0.25, 0.025, 0.016);
        const dual = look.model === "workstation";
        for (const sign of dual ? [-1, 1] : [0]) {
          const x = sign * 0.242,
            w = dual ? 0.463 : 0.764;
          b(s, x, 0.789, -0.12, 0.092, 0.262, 0.096);
          b(dark, x, 1.028, -0.088, w, 0.442, 0.103);
          b(a, x, 1.031, -0.031, w - 0.066, 0.36, 0.014, 0, 0, true);
          for (let i = 0; i < 4; i++)
            b(
              s,
              x - 0.043,
              1.133 - i * 0.061,
              -0.018,
              (w - 0.17) * (0.65 + (i % 2) * 0.34),
              0.027,
              0.012,
            );
        }
        b(s, 0, 0.699, 0.183, 0.55, 0.056, 0.181);
        for (let j = 0; j < 2; j++)
          for (let i = -3; i <= 3; i++)
            b(paper, i * 0.068, 0.73, 0.146 + j * 0.069, 0.052, 0.017, 0.049);
      } else if (look.model === "safe") {
        b(s, 0, 0.457, 0, 0.855, 0.914, 0.676);
        b(p, 0, 0.461, 0.34, 0.746, 0.795, 0.078);
        for (const i of [-1, 1]) b(dark, -0.351, 0.46 + 0.25 * i, 0.398, 0.084, 0.163, 0.069);
        b(dark, 0.144, 0.493, 0.393, 0.31, 0.443, 0.047);
        led(0.142, 0.624, 0.428, 0.227, 0.063, 0.019);
        for (let i = -1; i <= 1; i++)
          for (let j = 0; j < 3; j++)
            b(paper, 0.142 + i * 0.072, 0.53 - 0.07 * j, 0.43, 0.048, 0.046, 0.018);
        b(s, -0.174, 0.44, 0.421, 0.062, 0.29, 0.089);
      } else if (look.model === "folder") {
        b(p, 0, 0.29, -0.127, 0.858, 0.579, 0.098);
        b(p, -0.216, 0.608, -0.125, 0.348, 0.114, 0.095);
        b(paper, 0.01, 0.282, -0.051, 0.762, 0.551, 0.086);
        b(p, 0, 0.24, 0.04, 0.866, 0.476, 0.076);
        b(s, -0.127, 0.308, 0.086, 0.426, 0.133, 0.013);
        led(-0.143, 0.314, 0.096, 0.294, 0.045, 0.01);
        b(s, 0.281, 0.458, 0.078, 0.078, 0.208, 0.03);
      } else if (look.model === "drive") {
        b(s, 0, 0.423, 0, 0.607, 0.846, 0.271);
        b(p, 0, 0.442, 0.146, 0.566, 0.721, 0.044);
        b(dark, 0, 0.468, 0.174, 0.448, 0.335, 0.033);
        for (let i = 0; i < 4; i++) led(0, 0.387 + 0.056 * i, 0.194, 0.286, 0.021, 0.019);
        b(paper, 0, 0.864, 0, 0.337, 0.176, 0.136);
        for (const i of [-1, 1]) b(s, i * 0.083, 0.883, 0.07, 0.062, 0.057, 0.022);
      } else if (look.model === "radio") {
        b(p, 0, 0.41, 0, 0.553, 0.82, 0.297);
        b(s, 0.173, 0.994, 0, 0.064, 0.442, 0.082);
        led(0, 0.63, 0.156, 0.39, 0.185, 0.034);
        for (let i = 0; i < 5; i++) b(s, 0, 0.159 + i * 0.065, 0.16, 0.412, 0.036, 0.044);
        b(a, -0.106, 0.846, 0, 0.144, 0.08, 0.185);
      } else if (look.model === "chip") {
        b(p, 0, 0.437, 0, 0.665, 0.665, 0.12);
        b(s, 0, 0.437, 0.071, 0.426, 0.425, 0.082);
        led(0, 0.437, 0.117, 0.274, 0.267, 0.021);
        for (const i of [-1, 1])
          for (let j = -2; j <= 2; j++) {
            b("#fcc766", i * 0.371, 0.437 + j * 0.116, 0, 0.119, 0.043, 0.055);
            b("#fcc766", j * 0.116, 0.437 + i * 0.371, 0, 0.043, 0.119, 0.055);
          }
      } else if (look.model === "guardian") {
        b(s, 0, 0.69, 0, 0.493, 0.763, 0.423);
        b(p, 0, 1.253, 0, 0.559, 0.485, 0.52);
        b(dark, 0, 1.26, 0.217, 0.487, 0.21, 0.149);
        led(0, 1.25, 0.301, 0.362, 0.047, 0.022);
        b(a, 0, 0.731, 0.227, 0.214, 0.277, 0.216, 0, 0.785, true, gem);
        for (const i of [-1, 1]) {
          b(p, i * 0.344, 0.906, 0, 0.285, 0.357, 0.465, 0, i * 0.25);
          b(s, i * 0.385, 0.599, 0, 0.186, 0.319, 0.26);
          b(p, i * 0.15, 0.218, 0, 0.253, 0.407, 0.366);
          b(a, i * 0.188, 1.527, 0, 0.074, 0.243, 0.099, 0, -i * 0.3, true);
        }
      } else {
        b(s, 0, 0.07, 0, 0.75, 0.14, 0.75, 0, 0, false, disc);
        b(p, 0, 0.707, 0, 0.63, 1.04, 0.63, 0, 0, false, gem);
        b(a, 0, 0.707, 0, 0.53, 0.982, 0.53, 0.785, 0, true, gem);
      }
    }
    for (const batch of batches.values()) {
      const mesh = new T.InstancedMesh(batch.shape, batch.material, batch.items.length);
      batch.items.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });
      mesh.castShadow = mesh.receiveShadow = batch.material === matte;
      batch.parent.add(mesh);
      parts.push(mesh);
    }
    const rest = limbs.map((l) => l.rotation.x);
    const angle = (["south", "east", "north", "west"].indexOf(look.facing) * Math.PI) / 2;
    function pose(seconds, stride = 0, dance = null) {
      if (torso) {
        const phase = seconds * 2.4;
        torso.position.y = 0.61 + (look.idle === "still" ? 0 : 0.014 * Math.sin(phase));
        torso.rotation.x = (dance?.slump ?? 0) * 0.44;
        head.rotation.x = (dance?.slump ?? 0) * 0.46;
        const scan = look.idle === "scan" ? Math.sin(seconds * 1.3) * 0.53 : 0;
        head.rotation.y = scan * (1 - (dance?.slump ?? 0)) + (dance?.shake ?? 0) * 0.35;
        limbs.forEach((l, i) => {
          l.rotation.x = rest[i] + stride * (i === 0 || i === 3 ? 0.47 : -0.47);
          l.rotation.z = 0;
        });
        limbs[1].rotation.z = look.idle === "wave" && !stride ? -1.96 + 0.28 * Math.sin(phase * 2) : 0;
        if (dance) danceLimbs(limbs, dance);
      } else {
        body.rotation.y = angle + (look.motion === "spin" ? seconds * 1.28 : 0);
        body.position.y = look.motion === "hover" ? 0.143 + Math.sin(seconds * 2.8) * 0.085 : 0;
      }
    }
    pose(0);
    const model = {
      group,
      pose,
      animated: look.outfit ? look.idle !== "still" : look.motion !== "still",
      dispose() {
        group.removeFromParent();
        parts.forEach((m) => m.dispose());
        models.delete(model);
      },
    };
    models.add(model);
    return model;
  }
  return {
    make,
    dispose() {
      for (const m of models) m.dispose();
      for (const item of [box, gem, disc, matte, lit]) item.dispose();
    },
  };
}
