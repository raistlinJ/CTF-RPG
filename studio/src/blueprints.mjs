// Starter models use the same limited, editable vocabulary as AI suggestions.
const shell = "#2b4255",
  edge = "#67849a",
  inset = "#101e2f",
  light = "#51edd6",
  gold = "#ffae52";
const part = (shape, at, size, color, finish = "metal", rotate = [0, 0, 0]) => ({
  shape,
  at,
  size,
  color,
  finish,
  rotate,
});
const box = (...args) => part("box", ...args);
const drum = (z, d, h, color, finish) => part("cylinder", [0, 0, z], [d, d, h], color, finish);
const sides = (fn) => [-1, 1].flatMap(fn);
export const blueprints = {
  "Field terminal": [
    box([0, 0, 0.065], [1.12, 0.8, 0.13], inset),
    box([0, 0.08, 0.42], [0.74, 0.47, 0.76], shell),
    ...sides((s) => [box([s * 0.38, 0.08, 0.42], [0.07, 0.49, 0.68], edge)]),
    ...[0, 1, 2].map((i) => box([0, -0.16, 0.28 + 0.092 * i], [0.5, 0.025, 0.04], inset)),
    box([0, -0.04, 0.8], [1.13, 0.81, 0.11], edge),
    box([0, 0.18, 1.2], [1.1, 0.25, 0.79], shell),
    box([0, 0.04, 1.23], [0.98, 0.05, 0.62], inset),
    box([0, 0.005, 1.23], [0.88, 0.03, 0.52], "#097f91", "matte"),
    ...[0.48, 0.24, 0.58, 0.4].map((w, i) =>
      box([-0.34 + w / 2, -0.016, 1.385 - i * 0.095], [w, 0.015, 0.028], light, "light"),
    ),
    box([0.34, -0.017, 1.38], [0.067, 0.017, 0.059], gold, "light"),
    box([0, -0.22, 0.89], [0.82, 0.31, 0.075], inset),
    ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) =>
      [0, 1, 2].map((j) =>
        box(
          [-0.32 + 0.107 * i, -0.31 + 0.089 * j, 0.936],
          [0.092, 0.068, 0.028],
          i === 6 && j === 0 ? gold : edge,
        ),
      ),
    ),
    ...sides((s) => [box([s * 0.55, 0.18, 1.33], [0.07, 0.31, 0.37], edge)]),
  ],
  "Pulse reactor": [
    drum(0.09, 1.13, 0.18, inset),
    drum(0.22, 0.97, 0.12, edge),
    drum(0.32, 0.89, 0.08, light, "light"),
    drum(0.42, 0.98, 0.14, shell),
    drum(0.99, 0.58, 1.14, "#19c5fe", "light"),
    ...[0, 1, 2, 3].map((i) => drum(0.62 + i * 0.23, 0.72, 0.052, light, "light")),
    ...[0, 1, 2, 3].map((i) => {
      const r = ((i + 0.5) * Math.PI) / 2;
      return box([0.415 * Math.sin(r), 0.415 * Math.cos(r), 1], [0.112, 0.112, 1.22], edge);
    }),
    drum(1.6, 0.99, 0.18, shell),
    drum(1.74, 0.89, 0.1, light, "light"),
    drum(1.85, 0.99, 0.15, inset),
    part("cone", [0, 0, 2.01], [0.8, 0.8, 0.2], edge),
    drum(2.12, 0.35, 0.08, gold, "light"),
  ],
  "Archive vault": [
    box([0, 0, 0.61], [1, 0.93, 1.16], shell),
    box([0, -0.47, 0.61], [0.92, 0.08, 1.02], inset),
    box([0, -0.51, 0.61], [0.84, 0.1, 0.94], edge),
    box([0, -0.57, 0.61], [0.73, 0.04, 0.81], shell),
    ...sides((s) => [
      box([0, 0, 0.61 + s * 0.55], [1.08, 1, 0.1], inset),
      box([-0.44, -0.53, 0.61 + s * 0.27], [0.12, 0.15, 0.21], gold),
    ]),
    ...[0.47, 0.39, 0.31, 0.125].map((d, i) =>
      part(
        "cylinder",
        [0, -0.62 - i * 0.04, 0.61],
        [d, d, 0.07],
        [inset, gold, inset, edge][i],
        "metal",
        [90, 0, 0],
      ),
    ),
    ...[0, 60, 120].map((a) => box([0, -0.73, 0.61], [0.43, 0.05, 0.039], edge, "metal", [0, a, 0])),
    box([0, -0.603, 0.932], [0.3, 0.045, 0.071], light, "light"),
  ],
};
