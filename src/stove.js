// The shape of the wood heater, in its own units: about 8 wide, standing on the origin, with its door towards +z.
// Every point is x y z, what it is made of (see stoveFragment) and the way the surface faces.

import { DOOR } from './shaders.js';

const [IRON, GLASS, BRASS, STONE, BARK, SAWN] = [0, 1, 2, 3, 4, 5];

export function stoveShape() {
  const points = [];
  const index = [];

  function grid(across, along, at) {
    const start = points.length / 7;
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) points.push(...at(i / across, j / along));
    for (let j = 0; j < along; j++) {
      for (let i = 0; i < across; i++) {
        const a = start + j * (across + 1) + i;
        const b = a + across + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  // A block with rounded edges
  function block([x, y, z], [w, h, d], made, round = 0.08) {
    const half = [w / 2, h / 2, d / 2];
    const middle = [x, y, z];
    const steps = (k) => [-half[k], -half[k] + round * 0.3, -half[k] + round, half[k] - round, half[k] - round * 0.3, half[k]];
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const side of [-1, 1]) {
        grid(5, 5, (i, j) => {
          const p = [];
          p[axis] = side * half[axis];
          p[u] = steps(u)[Math.round(i * 5)];
          p[v] = steps(v)[Math.round(j * 5)];
          const inside = p.map((c, k) => Math.min(half[k] - round, Math.max(round - half[k], c)));
          const out = p.map((c, k) => c - inside[k]);
          const n = Math.hypot(...out) || 1;
          return [...inside.map((c, k) => middle[k] + c + (out[k] / n) * round), made, ...out.map((c) => c / n)];
        });
      }
    }
  }

  // A round bar from a to b with closed ends
  function bar(a, b, r, made, end = made, around = 28) {
    const way = b.map((v, k) => v - a[k]);
    const long = Math.hypot(...way);
    const f = way.map((v) => v / long);
    const s = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [f[2], 0, -f[0]].map((v) => v / Math.hypot(f[0], f[2]));
    const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
    const out = (i) => s.map((v, k) => v * Math.cos(i * Math.PI * 2) + u[k] * Math.sin(i * Math.PI * 2));
    grid(around, 1, (i, j) => {
      const o = out(i);
      return [...a.map((v, k) => v + way[k] * j + o[k] * r), made, ...o];
    });
    for (const [at, side] of [[a, -1], [b, 1]]) {
      grid(around, 1, (i, j) => {
        const o = out(i);
        return [...at.map((v, k) => v + o[k] * r * j), end === SAWN ? SAWN + j * 0.95 : end, ...f.map((v) => v * side)];
      });
    }
  }

  // Hearth
  block([-1.5, 0.25, 0.4], [15, 0.5, 9.4], STONE, 0.12);
  // Heater
  for (const x of [-2.9, 2.9]) for (const z of [-1.8, 1.8]) bar([x, 0.5, z], [x * 0.95, 1.9, z * 0.95], 0.27, IRON);
  block([0, 1.95, 0], [7.5, 0.4, 5.3], IRON);
  block([0, 5.2, 0], [7, 6.4, 4.8], IRON, 0.14);
  block([0, 8.6, 0], [8, 0.5, 5.7], IRON, 0.12);
  // Door: a frame around the glass
  const z = 2.45;
  const edge = 0.42;
  const [w, h] = [DOOR.w * 2, DOOR.h * 2];
  for (const side of [-1, 1]) {
    block([DOOR.x + side * (DOOR.w + edge / 2), DOOR.y, z + 0.05], [edge, h + edge * 2, 0.45], IRON, 0.07);
    block([DOOR.x, DOOR.y + side * (DOOR.h + edge / 2), z + 0.05], [w + edge * 2, edge, 0.45], IRON, 0.07);
    block([-2.98, DOOR.y + side * 1.35, z + 0.12], [0.34, 0.6, 0.4], IRON, 0.07);
  }
  grid(1, 1, (i, j) => [DOOR.x + (i - 0.5) * w, DOOR.y + (j - 0.5) * h, z + 0.12, GLASS, 0, 0, 1]);
  bar([2.98, DOOR.y - 0.75, z + 0.55], [2.98, DOOR.y + 0.75, z + 0.55], 0.13, BRASS);
  for (const y of [-0.62, 0.62]) bar([2.98, DOOR.y + y, z], [2.98, DOOR.y + y, z + 0.55], 0.09, BRASS);
  // Drawer for the ash, with a knob
  block([0, 2.62, z], [4.6, 0.72, 0.24], IRON, 0.06);
  bar([0, 2.62, z], [0, 2.62, z + 0.42], 0.17, BRASS);
  // Pipe
  bar([0, 8.7, -0.7], [0, 9.3, -0.7], 1.2, IRON, IRON, 40);
  bar([0, 9.2, -0.7], [0, 70, -0.7], 0.95, IRON, IRON, 40);
  bar([0, 15.2, -0.7], [0, 15.6, -0.7], 1.06, IRON, IRON, 40);
  // Firewood
  const r = 0.78;
  const row = Math.sqrt(3) * r;
  [[-7.75, 0], [-6.17, 0], [-4.6, 0], [-6.95, 1], [-5.38, 1], [-6.2, 2]].forEach(([x, up], i) => {
    const y = 0.5 + r + up * row;
    const lean = [0.12, -0.08, 0.05, -0.1, 0.07, 0.02][i];
    bar([x - lean, y, -2.2 + lean * 3], [x + lean, y, 2.6 + lean * 4], r * [1, 0.94, 0.98, 0.95, 1, 0.9][i], BARK, SAWN);
  });
  return { points, index };
}
