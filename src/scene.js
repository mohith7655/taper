// Draws the candles in 3D with WebGL2: a few of them close up on a table, or all of them on steps.
// It only draws while something moves or burns, so a still room costs nothing.

import { arrange, GAP } from './arrange.js';
import { openGl, allowBright, makeProgram, use, add, sub, dot, cross, normalize, mix, multiply, perspective, orthographic, lookAt } from './gl.js';
import { airAt, linear } from './room.js';
import * as glsl from './shaders.js';
import { stoveShape } from './stove.js';

const TALLEST = 11.5; // height of a candle that fills the time scale
const CUP = 0.42; // height of the holder's cup, as in the shaders
const LIFT = 0.09; // how far the wax sits above the table
const LENS = [29, 15].map((deg) => Math.tan((deg * Math.PI) / 360)); // half the height of the view at distance 1: close up, all
const ARC = 23; // close up, the candles stand on part of a circle this wide
const BEND = 150; // the steps curve gently around the viewer
const SHADOW = 2048;
const CUBE = 512;
const FLOATS = 16; // per candle
const STUB = [0.5, 1]; // how much is left of a finished candle: least and most
const LAMP = normalize([-0.52, 0.8, 0.56]);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (v) => v * v * (3 - 2 * v);
const step = (a, b, v) => smooth(clamp((v - a) / (b - a), 0, 1));
const scale = (a, k) => a.map((v) => v * k);

// The same colours as the flat view: [day, dusk].
const WALL = ['#CBDAD0', '#14363A'].map(linear);
const TABLE = ['#B7CCBF', '#1D4642'].map(linear);
const INK = ['#16302C', '#E9F0E4'].map(linear);
const ROOM = [[1, 1, 1], [0.4, 0.46, 0.49]];

// The room with the window, in the light of a flame
const ROOM_LIT = { wall: linear('#9DB0A2'), desk: linear('#A87C52'), frame: linear('#CFC6B2') };
const LAND = [linear('#5E7A58'), linear('#0A1519')]; // by day, at night

function seedOf(text) {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 1000) / 1000;
}

/* Shapes */

function gridShape(across, along) {
  const points = [];
  const index = [];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) points.push(i / across, j / along);
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i;
      const b = a + across + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return { points, index };
}

// Turn an outline of [radius, height] around the middle, rounding it through its points.
function turnedShape(outline, around, detail) {
  const at = (i) => outline[clamp(i, 0, outline.length - 1)];
  const curve = [];
  for (let i = 0; i < outline.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < detail; k++) {
      const t = k / detail;
      curve.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t ** 3)));
    }
  }
  curve.push(outline.at(-1));
  const { index } = gridShape(around, curve.length - 1);
  const points = [];
  curve.forEach(([r, y], j) => {
    const [a, b] = [curve[Math.max(0, j - 1)], curve[Math.min(curve.length - 1, j + 1)]];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nr, ny] = [(b[1] - a[1]) / n, -(b[0] - a[0]) / n];
    for (let i = 0; i <= around; i++) {
      const angle = (i / around) * Math.PI * 2;
      points.push(Math.max(0, r) * Math.cos(angle), y, Math.max(0, r) * Math.sin(angle), nr * Math.cos(angle), ny, nr * Math.sin(angle));
    }
  });
  return { points, index };
}

// Drawn from the middle of the underside, out over the dish and up into the cup.
const HOLDER = [[0.5, 0], [0.62, 0], [0.7, 0.03], [0.86, 0.09], [0.97, 0.17], [1.0, 0.225], [0.985, 0.265], [0.945, 0.265], [0.9, 0.215], [0.8, 0.145], [0.68, 0.115], [0.605, 0.125], [0.572, 0.18], [0.565, 0.34], [0.585, 0.44], [0.6, 0.485], [0.585, 0.515], [0.55, 0.51], [0.51, 0.46], [0.49, 0.3]];
const GLASS = [[0.0, 0.02], [0.7, 0.02], [0.8, 0.05], [0.83, 0.14], [0.86, 0.8], [0.9, 1.7], [0.915, 2.05], [0.9, 2.09], [0.875, 2.06], [0.86, 1.7], [0.82, 0.8], [0.79, 0.2]];

function wickShape() {
  const around = 7;
  const along = 8;
  const { index } = gridShape(around, along);
  const points = [];
  for (let j = 0; j <= along; j++) {
    const t = j / along;
    const r = 0.036 * (1 - 0.25 * t) * (j === along ? 0.3 : 1);
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      points.push(0.07 * t * t + r * Math.cos(a), -0.05 + 0.4 * t, 0.03 * t * t + r * Math.sin(a), Math.cos(a), 0.15, Math.sin(a));
    }
  }
  return { points, index };
}

/* The scene */

// events: chosen(id), toggled(id), pointedAt(id or null), drawn()
export function createScene(canvas, events) {
  const gl = openGl(canvas);
  if (!gl) return null;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const candles = new Map();
  let gpu = null; // everything that lives on the graphics card
  let size = { w: 0, h: 0, dpr: 1, names: 0 }; // names: pixels kept clear on the left for the names of the subjects
  let state = { items: [], chosenId: null, runningId: null, dusk: false, all: false, room: null, scale: 1, mark: 1 }; // room: null, or { hour, weather, heater }
  let plan = null; // where every candle stands when all are shown
  let planKey = '';
  let awake = false;
  let raf = 0;
  let timer = 0;
  let last = 0;
  let cam = null;
  let shadowSum = NaN;
  let roomKey = '';

  // What glides from one value to the next.
  let air = null; // the light and the weather in the room, on its way to what was asked for
  const flash = { power: 0, x: 0 }; // lightning
  const now = { morph: 0, dusk: 0, roomy: 0, heat: 0, view: null, turn: 0, side: 0, height: 3, dist: 24, yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0, leanX: 0, leanY: 0 };
  const hand = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0, leanX: 0, leanY: 0 };
  let started = false;
  canvas.style.visibility = 'hidden'; // it is black until the first picture

  /* Graphics card: programs, shapes, pictures to draw into */

  function buildGpu() {
    allowBright(gl);
    const program = (vertex, fragment) => makeProgram(gl, glsl.ATTRIBUTES, vertex, fragment);
    const brassOnly = 'iMark.z > 1.2';
    const glassOnly = 'iMark.z < 1.2';
    const wickLift = '.42 + .09 + iWax.x - .11 * iWax.z';
    const programs = {
      wax: program(glsl.waxVertex(true), glsl.waxFragment),
      waxShadow: program(glsl.waxVertex(false), glsl.nothing),
      brass: program(glsl.turnedVertex(true, '0.', brassOnly), glsl.brassFragment),
      brassShadow: program(glsl.turnedVertex(false, '0.', brassOnly), glsl.nothing),
      wick: program(glsl.turnedVertex(true, wickLift, 'iMark.z < .1'), glsl.wickFragment),
      glass: program(glsl.turnedVertex(true, '0.', glassOnly), glsl.glassFragment),
      room: program(glsl.roomVertex, glsl.roomFragment('desk')),
      wall: program(glsl.roomVertex, glsl.roomFragment('wall')),
      contact: program(glsl.markVertex, glsl.contactFragment),
      ring: program(glsl.markVertex, glsl.ringFragment),
      flame: program(glsl.airVertex, glsl.flameFragment),
      smoke: program(glsl.airVertex, glsl.smokeFragment),
      shrink: program(glsl.screenVertex, glsl.shrinkFragment),
      blur: program(glsl.screenVertex, glsl.blurFragment),
      join: program(glsl.screenVertex, glsl.joinFragment),
      glowDown: program(glsl.screenVertex, glsl.glowDownFragment),
      glowUp: program(glsl.screenVertex, glsl.glowUpFragment),
      finish: program(glsl.screenVertex, glsl.finishFragment),
    };

    // Only for the room, so nobody waits for these who does not look at it
    const roomPrograms = () => ({
      window: program(glsl.roomVertex, glsl.roomFragment('window')),
      stove: program(glsl.stoveVertex(true), glsl.stoveFragment),
      stoveShadow: program(glsl.stoveVertex(false), glsl.nothing),
      mix: program(glsl.screenVertex, glsl.mixFragment),
      pane: program(glsl.paneVertex, glsl.paneFragment),
      door: program(glsl.doorVertex, glsl.doorFragment),
    });

    const buffer = (target, data, usage = gl.STATIC_DRAW) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      if (data) gl.bufferData(target, data, usage);
      return b;
    };
    gl.bindVertexArray(null);
    const shape = ({ points, index }, layout) => ({ points: buffer(gl.ARRAY_BUFFER, new Float32Array(points)), index: buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index)), count: index.length, layout });
    const GRID = [[0, 2]];
    const SOLID = [[1, 3], [2, 3]];
    const shapes = {
      waxNear: shape(gridShape(72, 104), GRID),
      waxFar: shape(gridShape(24, 26), GRID),
      holderNear: shape(turnedShape(HOLDER, 72, 3), SOLID),
      holderFar: shape(turnedShape(HOLDER, 24, 1), SOLID),
      glass: shape(turnedShape(GLASS, 56, 2), SOLID),
      wick: shape(wickShape(), SOLID),
      square: shape(gridShape(1, 1), GRID),
    };

    const group = () => ({ buffer: buffer(gl.ARRAY_BUFFER), data: new Float32Array(0), count: 0, vaos: new Map() });
    const groups = { every: group(), near: group(), far: group(), lit: group(), smoky: group() };
    // Seven numbers for every point: four about the place and three for the way it faces
    const solid = (points, index) => {
      const s = { vao: gl.createVertexArray(), points: buffer(gl.ARRAY_BUFFER, points && new Float32Array(points)), index: null, count: index?.length ?? 0 };
      gl.bindVertexArray(s.vao);
      s.index = buffer(gl.ELEMENT_ARRAY_BUFFER, index && new Uint32Array(index));
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 28, 16);
      gl.bindVertexArray(null);
      return s;
    };
    const room = { ...solid(), steps: 0, wall: 0 };
    const stoveMesh = stoveShape();
    const stove = solid(stoveMesh.points, stoveMesh.index);

    const sampler = (filter, compare) => {
      const s = gl.createSampler();
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.samplerParameteri(s, k, filter);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.samplerParameteri(s, k, gl.CLAMP_TO_EDGE);
      if (compare) gl.samplerParameteri(s, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      return s;
    };
    const samplers = { smooth: sampler(gl.LINEAR), exact: sampler(gl.NEAREST), shadow: sampler(gl.LINEAR, true) };

    const depthTexture = (target, n) => {
      const t = gl.createTexture();
      gl.bindTexture(target, t);
      gl.texStorage2D(target, 1, gl.DEPTH_COMPONENT24, n, n);
      return t;
    };
    const depthFrame = (face, texture) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, face, texture, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return f;
    };
    const lampMap = depthTexture(gl.TEXTURE_2D, SHADOW);
    const flameMap = depthTexture(gl.TEXTURE_CUBE_MAP, CUBE);
    gpu = {
      programs, roomPrograms, shapes, groups, room, stove, samplers, lampMap, flameMap,
      lampFrame: depthFrame(gl.TEXTURE_2D, lampMap),
      flameFrames: Array.from({ length: 6 }, (_, i) => depthFrame(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, flameMap)),
      targets: null,
      ready: false,
    };
    shadowSum = NaN;
    roomKey = '';
    layersKey = null;
  }

  // Programs are built in the background where that is possible, so the page does not freeze on the first picture.
  function gpuReady() {
    if (!gpu) buildGpu();
    if (state.room && !gpu.programs.window) {
      Object.assign(gpu.programs, gpu.roomPrograms());
      gpu.ready = false;
    }
    if (gpu.ready) return true;
    const watch = gl.getExtension('KHR_parallel_shader_compile');
    gpu.ready = !watch || Object.values(gpu.programs).every((p) => gl.getProgramParameter(p.id, watch.COMPLETION_STATUS_KHR));
    return gpu.ready;
  }

  function vaoFor(shape, group) {
    let vao = group.vaos.get(shape);
    if (vao) return vao;
    group.vaos.set(shape, (vao = gl.createVertexArray()));
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shape.index);
    const attributes = (buffer, list, divisor) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const stride = list.reduce((n, [, k]) => n + k, 0) * 4;
      let offset = 0;
      for (const [slot, k] of list) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, k, gl.FLOAT, false, stride, offset);
        gl.vertexAttribDivisor(slot, divisor);
        offset += k * 4;
      }
    };
    attributes(shape.points, shape.layout, 0);
    attributes(group.buffer, [[3, 4], [4, 4], [5, 4], [6, 4]], 1);
    return vao;
  }

  function drawGroup(shape, group) {
    if (!group.count) return;
    gl.bindVertexArray(vaoFor(shape, group));
    gl.drawElementsInstanced(gl.TRIANGLES, shape.count, gl.UNSIGNED_INT, 0, group.count);
  }

  function freeTargets() {
    const t = gpu?.targets;
    if (!t) return;
    t.textures.forEach((x) => gl.deleteTexture(x));
    t.buffers.forEach((x) => gl.deleteRenderbuffer(x));
    t.frames.forEach((x) => gl.deleteFramebuffer(x));
    gpu.targets = null;
  }

  function buildTargets(w, h) {
    freeTargets();
    const t = { textures: [], buffers: [], frames: [] };
    const picture = (pw, ph) => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, pw, ph);
      t.textures.push(texture);
      return { texture, w: pw, h: ph, frame: null };
    };
    const frame = (attach) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      attach();
      t.frames.push(f);
      return f;
    };
    const stored = (format, samples) => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      t.buffers.push(b);
      return b;
    };
    const into = (p, depth) => {
      p.frame = frame(() => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.texture, 0);
        if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      });
      return p;
    };
    const most = Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []));
    const samples = Math.min(8, most);
    const color = stored(gl.RGBA16F, samples);
    const depth = stored(gl.DEPTH_COMPONENT24, samples);
    t.drawing = frame(() => {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    });
    const plainDepth = stored(gl.DEPTH_COMPONENT24, 0);
    const half = [Math.ceil(w / 2), Math.ceil(h / 2)];
    t.sharp = into(picture(w, h), plainDepth);
    t.joined = into(picture(w, h), plainDepth);
    t.small = into(picture(...half));
    t.blurred = into(picture(...half));
    t.glow = [];
    for (let i = 0, [gw, gh] = half; i < 6 && Math.min(gw, gh) > 6; i++, gw = Math.ceil(gw / 2), gh = Math.ceil(gh / 2)) t.glow.push(into(picture(gw, gh)));
    t.layers = null;
    t.makeLayers = () => (t.layers = [0, 1, 2].map(() => into(picture(w, h), plainDepth)));
    t.w = w;
    t.h = h;
    layersKey = null;
    gpu.targets = t;
  }

  /* Where things stand */

  const chosen = () => candles.get(state.chosenId);

  // The steps curve around the viewer: x is measured along a step, z goes back.
  function onSteps(x, z) {
    const r = BEND - z;
    return [Math.sin(x / r) * r, BEND - Math.cos(x / r) * r];
  }

  function makePlan() {
    const aspect = size.w / Math.max(1, size.h);
    const key = `${size.w}x${size.h}|${size.names}|${!!state.room}|${state.items.map((t) => `${t.id}${t.doneAt ? '-' : ''}`).join()}`;
    if (key === planKey) return;
    const first = !planKey;
    planKey = key;
    const tallest = state.items.reduce((m, t) => Math.max(m, t.doneAt ? 0 : t.full * state.scale), 3);
    // In the room the steps stay low and wide, so the window shows above them.
    plan = arrange(state.items, { aspect: aspect * (state.room ? 1.9 : 1), tallest });
    for (const [id, spot] of plan.spots) {
      const c = candles.get(id);
      const [x, z] = onSteps(spot.x, spot.z);
      c.allTo = [x, spot.y, z];
      if (first || !c.all) c.all = c.allTo;
    }
    plan.depth = plan.rows.length ? -plan.rows.at(-1).back : 0;
    plan.tallest = tallest;
    fitAll();
  }

  // The closest camera that sees all these points, with a margin in pixels on every side.
  function fitView(points, pitch, lens, margin, middle) {
    const { r, u, f } = directions(0, pitch);
    const [w, h] = [Math.max(1, size.w / size.dpr), Math.max(1, size.h / size.dpr)];
    const x0 = (-1 + (2 * margin.left) / w) * lens * (w / h);
    const x1 = (1 - (2 * margin.right) / w) * lens * (w / h);
    const y0 = (-1 + (2 * margin.bottom) / h) * lens;
    const y1 = (1 - (2 * margin.top) / h) * lens;
    let [minL, maxR, minB, maxT] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      const [a, b, c] = [dot(p, r), dot(p, u), dot(p, f)];
      minL = Math.min(minL, a - x0 * c);
      maxR = Math.max(maxR, a - x1 * c);
      minB = Math.min(minB, b - y0 * c);
      maxT = Math.max(maxT, b - y1 * c);
    }
    const depth = Math.min((minL - maxR) / (x1 - x0), (minB - maxT) / (y1 - y0));
    const across = (maxR + minL + (x1 + x0) * depth) / 2;
    const high = (maxT + minB + (y1 + y0) * depth) / 2;
    const eye = add(add(scale(r, across), u, high), f, depth);
    const dist = Math.max(6, dot(sub(middle, eye), f));
    return { target: add(eye, f, dist), dist, pitch };
  }

  // The top of a candle, with some room for a flame, so the view stays put when one is lit.
  const topOf = (t) => CUP + (t.doneAt ? STUB[1] : (t.openEnded ? 1.7 : t.full * state.scale) + 1.4);

  function fitAll() {
    const points = [[-5, 0, 0], [5, 0, 0], [0, 7, 0]]; // not too close when there are only a few candles
    for (const row of plan.rows) {
      const [x, z] = onSteps(plan.left, row.z);
      points.push([x, row.y, z + 1.2]);
    }
    for (const t of state.items) {
      const c = candles.get(t.id);
      if (!plan.spots.has(t.id)) continue;
      const [x, y, z] = c.allTo;
      points.push([x + 1, y, z + 1.2], [x, y + topOf(t), z]);
    }
    const row = plan.rows[Math.floor(plan.rows.length / 2)];
    const small = clamp(size.w / size.dpr / 1000, 0.4, 1);
    const [w, h] = [size.w / size.dpr, size.h / size.dpr];
    const margin = state.room ? { left: w * 0.07, right: w * 0.07, top: h * 0.45, bottom: h * 0.07 } : { left: 30 * small + size.names, right: 30 * small, top: 58, bottom: 22 * small };
    plan.view = fitView(points, state.room ? 0.3 : 0.6, LENS[1], margin, [0, row?.y ?? 0, row?.z ?? 0]);
  }

  // Close up: the chosen candle with its flame, and the tops of its neighbours.
  function fitNear(at) {
    const row = state.items;
    const points = [[0, 0, 1.1], [0, 6, 0]];
    for (let i = Math.max(0, at - 5); i <= Math.min(row.length - 1, at + 5); i++) {
      const [x, , z] = onTable(i - at);
      points.push([x, topOf(row[i]) + (i === at ? 1 : -0.7), z]);
    }
    const h = size.h / size.dpr;
    // Only the height matters here: how many neighbours fit depends on the window.
    return fitView(points.map(([, y, z]) => [0, y, z]), 0.15, LENS[0], { left: 0, right: 0, top: state.room ? h * 0.42 : Math.min(54, h * 0.16), bottom: h * (state.room ? 0.12 : 0.13) }, [0, 0, 0]);
  }

  // Close up, the candles stand in a gentle arc, bending away on both sides of the chosen one.
  function onTable(place) {
    const a = (place * GAP) / ARC;
    return [Math.sin(a) * ARC, 0, (Math.cos(a) - 1) * ARC];
  }

  function directions(yaw, pitch) {
    const f = [-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const r = normalize(cross(f, [0, 1, 0]));
    return { f, r, u: cross(r, f) };
  }

  function aim() {
    const m = smooth(now.morph);
    const near = { target: [now.side, now.height, 0], dist: now.dist, pitch: 0.15 };
    const all = now.view ?? near;
    const lens = mix(LENS[0], LENS[1], m);
    const target = mix(near.target, all.target, m);
    // Distances are blended by how large things look, so the way out feels even.
    const dist = (Math.exp(mix(Math.log(near.dist * LENS[0]), Math.log(all.dist * LENS[1]), m)) / lens) * now.zoom;
    const yaw = now.yaw + now.leanX * 0.035 * (1 - m);
    const pitch = clamp(mix(near.pitch, all.pitch, m) + now.pitch + now.leanY * 0.018 * (1 - m), 0.03, 1.45);
    const { f, r, u } = directions(yaw, pitch);
    const at = add(add(target, r, now.panX), u, now.panY);
    const eye = add(at, f, -dist);
    const aspect = size.w / Math.max(1, size.h);
    const view = multiply(perspective(lens * aspect, lens, 1, 1000), lookAt(eye, f, [0, 1, 0]));
    cam = { eye, f, r, u, view, dist, aspect, lens, m };
    if (now.roomy > 0) furnish(add(target, directions(0, mix(near.pitch, all.pitch, m)).f, -dist / now.zoom), mix(near.pitch, all.pitch, m));
  }

  // Hang the window and place the heater where they show well from the camera, whatever the shape of the picture.
  const furniture = { window: [0, 10, 10, 8], stove: [0, 0, 0, 1], wallAt: -11, floor: 0 };
  function furnish(eye, pitch) {
    const { f, r, u } = directions(0, pitch);
    const m = cam.m;
    const wallAt = wallPlace(m);
    const floor = plan?.rows.length ? plan.rows.at(-1).y * step(0.05, 0.85, m) : 0;
    const onWall = (x, y) => {
      const ray = add(add(f, r, x * cam.lens * cam.aspect), u, y * cam.lens);
      return add(eye, ray, (wallAt - eye[2]) / ray[2]);
    };
    const tall = Math.max(6, onWall(0, 1)[1] - floor);
    const side = Math.abs(onWall(1, 0.4)[0] - eye[0]);
    const high = tall * 0.4;
    const wide = Math.min(side * (0.62 - 0.1 * now.heat), high * 1.75);
    const x = -side * 0.2 * now.heat;
    const big = Math.min((tall * 0.6) / 9, (side * 0.62) / 8);
    furniture.window = [x, floor + tall * 0.13 + high, wide, high];
    // It stands nearer than the wall, where less fits in the picture.
    const reach = (side * (eye[2] - wallAt - big * 6.4)) / (eye[2] - wallAt);
    furniture.stove = [Math.min(reach * 0.97 - big * 4.2, x + wide + big * 10.6), floor, wallAt + big * 3.6, Math.max(0.001, big * smooth(now.heat) * now.roomy)];
    furniture.wallAt = wallAt;
  }

  const wallPlace = (m) => mix(-11 - 9 * now.roomy, plan ? -plan.depth - 9 - 12 * now.roomy : -11, m);

  function buildRoom() {
    const m = smooth(now.morph);
    const wallAt = wallPlace(m);
    const key = `${planKey}|${m.toFixed(4)}|${now.roomy.toFixed(3)}`;
    if (key === roomKey) return wallAt;
    roomKey = key;
    const rise = step(0.05, 0.85, m);
    const rows = m > 0 && plan?.rows.length ? plan.rows : [{ y: 0, front: 0, back: 0 }];
    const points = [];
    const index = [];
    const ACROSS = m > 0 ? 80 : 2;
    const strip = (z0, y0, open0, n0, z1, y1, open1, n1) => {
      const start = points.length / 7;
      for (const [z, y, open, n] of [[z0, y0, open0, n0], [z1, y1, open1, n1]]) {
        for (let i = 0; i <= ACROSS; i++) {
          const x = (i / ACROSS - 0.5) * 320;
          const bend = 1 / Math.max(1e-6, m);
          const r = BEND * bend - z;
          const a = x / (BEND * bend);
          const flat = m < 1e-4;
          points.push(flat ? x : Math.sin(a) * r, y, flat ? z : BEND * bend - Math.cos(a) * r, open, flat ? 0 : -Math.sin(a) * n[1], n[0], flat ? n[1] : Math.cos(a) * n[1]);
        }
      }
      for (let i = 0; i < ACROSS; i++) {
        const a = start + i;
        const b = a + ACROSS + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    };
    const UP = [1, 0];
    const OUT = [0, 1];
    const EDGE = 0.09;
    let lastY = -60;
    rows.forEach((row, i) => {
      const y = row.y * rise;
      const front = row.front + (i ? 0 : mix(40, 1.2, m));
      const back = i === rows.length - 1 ? wallAt - 40 : row.back;
      const bevel = Math.min(EDGE, i ? (y - lastY) * 0.4 : EDGE);
      const mid = Math.min(y - bevel, lastY + 0.6);
      if (i && y - lastY > 1e-3) {
        strip(front, lastY, 0.42, OUT, front, mid, 0.95, OUT);
        strip(front, mid, 0.95, OUT, front, y - bevel, 1, OUT);
      } else if (!i) strip(front, lastY, 0.2, OUT, front, y - bevel, 1, OUT);
      strip(front, y - bevel, 1, OUT, front - bevel, y, 1, UP);
      const dark = i < rows.length - 1 ? step(0, 1, (rows[i + 1].y - row.y) * rise) : 0;
      const near = Math.min(1, (front - bevel - back) * 0.4);
      strip(front - bevel, y, 1, UP, back + near, y, 1, UP);
      strip(back + near, y, 1, UP, back, y, 1 - 0.55 * dark, UP);
      lastY = y;
    });
    const steps = index.length;
    const start = points.length / 7;
    const floor = lastY;
    [[floor - 1, 0.5], [floor, 0.5], [floor + 1.4, 0.95], [floor + 5, 1], [floor + 220, 1]].forEach(([y, open]) => {
      for (const x of [-400, 400]) points.push(x, y, wallAt, open, 0, 0, 1);
    });
    for (let i = 0; i < 4; i++) {
      const a = start + i * 2;
      index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    const { room } = gpu;
    gl.bindVertexArray(room.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, room.points);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, room.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.DYNAMIC_DRAW);
    room.steps = steps;
    room.wall = index.length - steps;
    return wallAt;
  }

  /* Movement */

  let moving = false;
  function ease(from, to, speed, dt, tiny = 0.0008) {
    if (calm.matches || Math.abs(to - from) < tiny) return to;
    moving = true;
    return from + (to - from) * (1 - Math.exp(-dt * speed));
  }

  function advance(dt, time) {
    moving = false;
    const goal = state.all ? 1 : 0;
    if (now.morph !== goal) {
      moving = true;
      now.morph = calm.matches ? goal : clamp(now.morph + Math.sign(goal - now.morph) * (dt / 1.5), 0, 1);
    }
    now.dusk = ease(now.dusk, state.dusk ? 1 : 0, 2.6, dt);
    now.roomy = ease(now.roomy, state.room ? 1 : 0, 2.6, dt, 0.004);
    now.heat = ease(now.heat, state.room?.heater ? 1 : 0, 2.2, dt, 0.004);
    if (state.room) {
      const goal = airAt(state.room.hour, state.room.weather);
      air ??= goal;
      for (const [k, v] of Object.entries(goal)) air[k] = Array.isArray(v) ? v.map((x, i) => ease(air[k][i], x, 1.6, dt, 0.002)) : ease(air[k], v, 1.6, dt, 0.002);
    } else if (!now.roomy) air = null;
    if (plan?.view) {
      const { target, dist, pitch } = plan.view;
      now.view = { target: target.map((v, i) => ease(now.view?.target[i] ?? v, v, 4, dt, 0.004)), dist: ease(now.view?.dist ?? dist, dist, 4, dt, 0.01), pitch: ease(now.view?.pitch ?? pitch, pitch, 4, dt) };
    }
    flash.power = flash.power > 0.004 ? flash.power * Math.exp(-dt * 5) : 0;
    for (const k of ['yaw', 'pitch', 'zoom', 'panX', 'panY']) now[k] = ease(now[k], hand[k], 11, dt, 0.0004);
    now.leanX = ease(now.leanX, hand.leanX, 4, dt, 0.002);
    now.leanY = ease(now.leanY, hand.leanY, 4, dt, 0.002);

    const at = Math.max(0, state.items.findIndex((t) => t.id === state.chosenId));
    // A long jump starts a few candles away instead of rushing past hundreds.
    if (Math.abs(at - now.turn) > 9) now.turn = at - Math.sign(at - now.turn) * 9;
    now.turn = ease(now.turn, at, 5, dt);
    const sides = state.three ? 0 : Math.min(4, state.items.length - 1 - at) - Math.min(4, at);
    const roomy = clamp(size.w / Math.max(1, size.h) / 1.8, 0.3, 1);
    now.side = ease(now.side, sides * 1.05 * roomy, 4, dt);
    const near = fitNear(at);
    now.height = ease(now.height, near.target[1], 4, dt);
    now.dist = ease(now.dist, near.dist, 4, dt);

    const m = now.morph;
    const count = Math.max(1, candles.size);
    for (const c of candles.values()) {
      const t = c.item;
      c.h = ease(c.h, c.hTo, t.doneAt ? 2.2 : 5, dt, c.lit === 1 ? 0.01 : 0.0008); // a burning one sinks in steps too small to see
      c.burned = ease(c.burned, c.burnedTo, 1.1, dt, 0.02); // a coarse end, or the slow melting would count as moving
      c.lit = ease(c.lit, c.litTo, c.litTo > c.lit ? 3.2 : 9, dt);
      c.mark = ease(c.mark, t.id === state.chosenId && !state.still ? 1 : 0, 9, dt);
      c.point = ease(c.point, c.pointed ? 1 : 0, 12, dt);
      c.shown = ease(c.shown, c.gone ? 0 : 1, 6, dt);
      if (Math.abs(c.slotTo - c.slot) > 14) c.slot = c.slotTo;
      c.slot = ease(c.slot, c.slotTo, 6, dt);
      c.dim = ease(c.dim, t.doneAt ? 1 : 0, 3, dt);
      c.all = c.all.map((v, i) => ease(v, c.allTo[i], 5, dt));
      const place = c.slot - now.turn;
      const seen = 1 - step(8.2, 9.8, Math.abs(place));
      const lag = 0.3 * (c.order / count);
      const k = smooth(clamp(m * 1.3 - lag, 0, 1));
      if (seen > 0) {
        c.at = mix(onTable(place), c.all, k);
        c.at[1] += Math.sin(Math.PI * k) * 2.5;
      } else c.at = c.all.slice();
      const rise = step(0.05, 0.85, smooth(m));
      if (seen <= 0) c.at[1] = c.all[1] * rise;
      c.size = c.shown * (seen + (1 - seen) * k);
      if (c.gone && c.shown <= 0) candles.delete(c.id);
    }
    c0 = null;
    for (const c of candles.values()) if (c.lit > 0.01 && (!c0 || c.lit > c0.lit)) c0 = c;
    // The flame leans and flutters, and its light with it.
    const s = time / 1000;
    const still = calm.matches ? 0 : 1;
    flame.sway = still * (0.1 * Math.sin(s * 1.3) * Math.sin(s * 0.37 + 1) + 0.045 * Math.sin(s * 4.1 + 2 * Math.sin(s * 0.9)));
    flame.power = 1 + still * (0.045 * Math.sin(s * 9.7 + Math.sin(s * 3.1)) + 0.035 * Math.sin(s * 5.3 + 1.7) + 0.05 * Math.sin(s * 1.9) * Math.sin(s * 2.7));
    return moving;
  }

  let c0 = null; // the candle whose flame lights the room
  const flame = { sway: 0, power: 1 };

  /* Drawing */

  function fill(group, list) {
    if (group.data.length < list.length * FLOATS) group.data = new Float32Array(Math.ceil(list.length * 1.3 + 4) * FLOATS);
    list.forEach((c, i) => {
      const o = i * FLOATS;
      const d = group.data;
      const t = c.item;
      d.set(c.at, o);
      d[o + 3] = c.seed;
      d[o + 4] = c.h;
      d[o + 5] = Math.max(t.full * state.scale, c.h, 0.01);
      d[o + 6] = c.burned;
      d[o + 7] = c.lit;
      const grey = c.dim * 0.3;
      d[o + 8] = c.color[0] * (1 - grey) + 0.05 * grey;
      d[o + 9] = c.color[1] * (1 - grey) + 0.05 * grey;
      d[o + 10] = c.color[2] * (1 - grey) + 0.05 * grey;
      d[o + 11] = 1;
      d[o + 12] = c.mark;
      d[o + 13] = c.point;
      d[o + 14] = t.empty ? 0 : t.openEnded ? 1.52 : 1;
      d[o + 15] = c.size;
    });
    group.count = list.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, group.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, group.data.subarray(0, list.length * FLOATS), gl.DYNAMIC_DRAW);
  }

  const FACES = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
  const NOWHERE = [1e6, 1e6, 1e6];

  function drawShadows(view, skip) {
    const { programs, shapes, groups } = gpu;
    use(gl, programs.waxShadow, { uView: view, uSkip: skip });
    drawGroup(shapes.waxFar, groups.every);
    use(gl, programs.brassShadow, { uView: view, uSkip: skip });
    drawGroup(shapes.holderFar, groups.every);
    if (now.heat > 0 && now.roomy > 0) {
      use(gl, programs.stoveShadow, { uView: view, uPlace: furniture.stove });
      gl.bindVertexArray(gpu.stove.vao);
      gl.drawElements(gl.TRIANGLES, gpu.stove.count, gl.UNSIGNED_INT, 0);
    }
  }

  function screenPass(program, target, values) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null);
    gl.viewport(0, 0, target?.w ?? size.w, target?.h ?? size.h);
    use(gl, program, values);
    gl.bindVertexArray(vaoFor(gpu.shapes.square, gpu.groups.every));
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0);
  }

  // What the still parts of the room look like, as one number that changes when they do. fine: steps for each unit of length
  let layersKey = null;
  function lookOf(shownNow, fine, others) {
    let k = 17;
    const add_ = (v) => (k = (Math.imul(k, 31) + Math.round(v)) | 0);
    for (const v of others) add_(v * 5000);
    for (const c of shownNow) {
      for (const v of [c.at[0], c.at[1], c.at[2], c.h, c.item.full * state.scale]) add_(v * fine);
      for (const v of [c.burned, c.lit, c.dim, c.mark, c.point, c.size, c.color[0], c.color[1], c.color[2], c.item.openEnded ? 1 : 0, c.item.empty ? 1 : 0]) add_(v * 200);
    }
    return k;
  }

  function draw(time) {
    if (gpu.targets?.w !== size.w || gpu.targets?.h !== size.h) buildTargets(size.w, size.h);
    aim();
    const { programs, shapes, groups, room, samplers, targets } = gpu;
    const m = cam.m;
    const wallAt = buildRoom();

    const shownNow = [...candles.values()].filter((c) => c.size > 0.004);
    for (const c of shownNow) {
      const v = sub(add(c.at, [0, 1, 0], c.h / 2), cam.eye);
      c.far = dot(v, cam.f);
      const half = Math.max(1, c.far) * cam.lens;
      c.large = c.far > 0 && Math.abs(dot(v, cam.r)) < half * cam.aspect + 2 && Math.abs(dot(v, cam.u)) < half + c.h / 2 + 2 ? size.h / half / 2 : 0; // pixels per candle width
    }
    // While nothing in the room moves, only its light, its weather and its fire are drawn anew.
    const roomy = smooth(now.roomy);
    const steady = roomy === 1 && !!state.room && !moving && !shownNow.some((c) => c.smokeAt);
    const lit = c0 ? c0.lit * c0.size : 0;
    const key = steady ? lookOf(shownNow, Math.max(8, ...shownNow.map((c) => c.large)) * 3, [size.w, size.h, wallAt, now.heat, lit, state.mark, ...cam.view, ...furniture.window, ...furniture.stove, ...Object.values(air).flat()]) : null;
    const fresh = !steady || key !== layersKey; // are the solid things to be drawn?
    layersKey = key;
    fill(groups.lit, shownNow.filter((c) => c.lit > 0.01));

    const closeUp = shownNow.filter((c) => c.large > 26).sort((a, b) => b.large - a.large).slice(0, 40);
    if (fresh) {
      const close = new Set(closeUp);
      fill(groups.every, shownNow);
      fill(groups.near, closeUp);
      fill(groups.far, shownNow.filter((c) => !close.has(c)));
    }

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);

    // Shadows from the lamp, only when a candle has moved or burned down a little.
    const wide = plan ? Math.max(plan.right - plan.left, plan.depth) * 0.62 + 6 : 24;
    const reach = mix(23, wide, m);
    const middle = plan?.rows.length ? mix([now.side, 2, -5], [0, plan.rows.at(-1).y / 2, -plan.depth / 2], m) : [0, 2, -5];
    const lampView = multiply(orthographic(reach, 20, 200 + reach * 2), lookAt(add(middle, LAMP, 100 + reach), scale(LAMP, -1), [0, 1, 0]));
    const depthRange = 180 + reach * 2;
    const sum = shownNow.reduce((n, c, i) => n + (c.at[0] * 1.7 + c.at[1] * 2.3 + c.at[2] + c.h * 3.1 + c.size * 7 + c.burned) * (1 + (i % 13) * 0.17), reach * 11 + middle[0] + furniture.stove[0] * now.roomy + furniture.stove[3] * 9);
    if (fresh && !(Math.abs(sum - shadowSum) < 0.02)) {
      shadowSum = sum;
      gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.lampFrame);
      gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      drawShadows(lampView, NOWHERE);
    }

    // Shadows from the flame, in every direction but up.
    const power = lit * flame.power;
    const flameAt = c0 ? [c0.at[0] + (steady ? 0 : flame.sway * 0.5), c0.at[1] + LIFT + CUP + c0.h + 0.95, c0.at[2]] : [0, 5, 0];
    const flameFar = 60;
    if (c0 && fresh) {
      const lens = perspective(1, 1, 0.15, flameFar);
      gl.viewport(0, 0, CUBE, CUBE);
      FACES.forEach(([way, up], i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.flameFrames[i]);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        if (i !== 2) drawShadows(multiply(lens, lookAt(flameAt, way, up)), c0.at);
      });
    }

    // In the room the hour decides how dark it is, elsewhere whether a timer runs.
    const inRoom = (plain, there) => (air ? mix(plain, there, roomy) : plain);
    const d = inRoom(now.dusk, air?.night);
    const wallPaint = inRoom(mix(WALL[0], WALL[1], now.dusk), air?.wall);
    const tablePaint = inRoom(mix(TABLE[0], TABLE[1], now.dusk), air?.desk);
    const seconds = (time / 1000) % 1000;
    // The fire flickers, and its light with it.
    const s = time / 1000;
    const fire = calm.matches ? 1 : 1 + 0.1 * Math.sin(s * 7.3 + 2 * Math.sin(s * 2.1)) + 0.07 * Math.sin(s * 12.7 + 1.3 * Math.sin(s * 4.7)) + 0.06 * Math.sin(s * 3.1);
    const heat = smooth(now.heat) * roomy;
    const [stoveX, stoveY, stoveZ, big] = furniture.stove;
    const cubeTexture = (sampler) => ({ target: gl.TEXTURE_CUBE_MAP, texture: gpu.flameMap, sampler });
    const flatTexture = (texture, sampler = samplers.smooth) => ({ target: gl.TEXTURE_2D, texture, sampler });
    const light = {
      uView: cam.view, uSkip: NOWHERE, uEye: cam.eye, uForward: cam.f,
      uLampDir: LAMP, uLamp: [0.58, 0.56, 0.52], uSky: scale([0.58, 0.6, 0.6], 1 - 0.3 * lit), uGround: scale([0.42, 0.43, 0.42], 1 - 0.3 * lit),
      uFlameAt: flameAt, uFlame: scale([1, 0.55, 0.22], 2.1 * power), uFlameFar: flameFar,
      uLampView: lampView, uLampMap: [mix(0.55, 0.8, m) / reach / 2, 0.055 / reach, depthRange, 0.0009],
      uLampShadow: flatTexture(gpu.lampMap, samplers.shadow), uLampDepth: flatTexture(gpu.lampMap, samplers.exact),
      uFlameShadow: cubeTexture(samplers.shadow), uFlameDepth: cubeTexture(samplers.exact),
      uRoom: inRoom(mix(ROOM[0], ROOM[1], now.dusk), air?.light.map((v) => v * (1 + flash.power * 1.5))), uWallColor: wallPaint, uTableColor: tablePaint,
      uMark: state.mark * state.scale, uInk: mix(INK[0], INK[1], d),
      uStoveAt: [stoveX + glsl.DOOR.x * big, stoveY + glsl.DOOR.y * big, stoveZ + 3.2 * big], uStove: scale([1, 0.42, 0.12], (0.55 + 0.75 * d) * heat * fire), uStoveReach: 0.028 / (big * big),
      uPlace: furniture.stove, uHeat: heat, uFlicker: fire,
      uTime: seconds, uFlash: flash.power * roomy, uBolt: flash.x,
      uLayer: 0, uRoomy: roomy, uWallAt: wallAt, uWindow: furniture.window,
      uSkyTop: air?.top ?? wallPaint, uSkyLow: air?.low ?? wallPaint, uFrame: air?.frame ?? wallPaint, uFrameLit: ROOM_LIT.frame,
      uSun: air?.sun ?? [0, 0, 0], uSunColor: air?.sunColor ?? [0, 0, 0], uMoon: air?.moon ?? [0, 0, 0],
      uLand: mix(LAND[0], LAND[1], d).map((v, i) => v * (0.35 + 0.65 * (air?.light[i] ?? 1))), uCloudColor: air ? mix(air.top, air.low, 0.62).map((v) => v * 1.08 + 0.012) : wallPaint,
      uStars: air?.stars ?? 0, uCloud: air?.cloud ?? 0, uRain: air?.rain ?? 0, uSnow: air?.snow ?? 0, uFog: air?.fog ?? 0, uWind: air?.wind ?? 0, uNight: d,
    };

    const drawSolid = (light, into) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.drawing);
      gl.viewport(0, 0, size.w, size.h);
      gl.clearColor(...wallPaint, 200);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const paint = (own, from, lit, light_) => ({ ...light, uFrame: scale(light.uFrame, 1 / light_), uPaint: scale(own, 1 / light_), uPaintLit: inRoom(mix(from[0], from[1], 0.35 + 0.3 * now.dusk), lit) });
      use(gl, programs.room, { ...paint(tablePaint, TABLE, ROOM_LIT.desk, 1.03), uGloss: 1 });
      gl.bindVertexArray(room.vao);
      gl.drawElements(gl.TRIANGLES, room.steps, gl.UNSIGNED_INT, 0);
      use(gl, roomy > 0.001 ? programs.window : programs.wall, { ...paint(wallPaint, WALL, ROOM_LIT.wall, 0.83), uGloss: 0 });
      gl.drawElements(gl.TRIANGLES, room.wall, gl.UNSIGNED_INT, room.steps * 4);
      if (heat > 0.001) {
        use(gl, programs.stove, light);
        gl.bindVertexArray(gpu.stove.vao);
        gl.drawElements(gl.TRIANGLES, gpu.stove.count, gl.UNSIGNED_INT, 0);
      }

      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
      use(gl, programs.contact, light);
      drawGroup(shapes.square, groups.every);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      use(gl, programs.ring, light);
      drawGroup(shapes.square, groups.every);
      gl.disable(gl.BLEND);
      gl.depthMask(true);

      use(gl, programs.wax, light);
      drawGroup(shapes.waxNear, groups.near);
      drawGroup(shapes.waxFar, groups.far);
      use(gl, programs.brass, light);
      drawGroup(shapes.holderNear, groups.near);
      drawGroup(shapes.holderFar, groups.far);
      use(gl, programs.wick, light);
      drawGroup(shapes.wick, groups.every);
      if (shownNow.some((c) => c.item.openEnded)) {
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        use(gl, programs.glass, light);
        drawGroup(shapes.glass, groups.every);
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }

      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.drawing);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into.frame);
      gl.blitFramebuffer(0, 0, size.w, size.h, 0, 0, size.w, size.h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    };

    if (!steady) drawSolid(light, targets.sharp);
    else {
      const [dark, withFlame, withStove] = targets.layers ?? targets.makeLayers();
      if (fresh) {
        const none = { ...light, uLayer: 1, uFlame: [0, 0, 0], uStove: [0, 0, 0], uHeat: 0, uFlicker: 1, uFlash: 0, uRoom: air.light };
        drawSolid(none, dark);
        if (lit > 0) drawSolid({ ...none, uFlame: scale(light.uFlame, 1 / flame.power) }, withFlame);
        if (heat > 0) drawSolid({ ...none, uStove: scale(light.uStove, 1 / fire), uHeat: heat }, withStove);
      }
      const behind = flatTexture(dark.texture, samplers.exact);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      screenPass(programs.mix, targets.sharp, { uDark: behind, uWithFlame: flatTexture(withFlame.texture, samplers.exact), uWithStove: flatTexture(withStove.texture, samplers.exact), uFlamePower: lit > 0 ? flame.power : 0, uFirePower: heat > 0 ? fire : 0, uFlash: light.uFlash });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      screenPass(programs.pane, targets.sharp, { ...light, uDark: behind });
      if (heat > 0) screenPass(programs.door, targets.sharp, { ...light, uDark: behind });
      gl.disable(gl.BLEND);
    }

    // Close up, blur what is nearer or further than the chosen candle.
    gl.disable(gl.DEPTH_TEST);
    const dpr = size.dpr;
    const sharp = chosen();
    const focus = [sharp ? dot(sub(add(sharp.at, [0, CUP + sharp.h * 0.6, 0]), cam.eye), cam.f) : cam.dist, 30 * dpr * (1 - m) * (1 - roomy) * (size.h / dpr / 820), 11 * dpr];
    let picture = targets.sharp;
    if (focus[1] > 0.5) {
      const pixel = (p) => [1 / p.w, 1 / p.h];
      screenPass(programs.shrink, targets.small, { uPicture: flatTexture(targets.sharp.texture), uPixel: pixel(targets.sharp), uFocus: focus });
      screenPass(programs.blur, targets.blurred, { uPicture: flatTexture(targets.small.texture), uPixel: pixel(targets.small), uReach: focus[2] / 2 });
      screenPass(programs.join, targets.joined, { uPicture: flatTexture(targets.sharp.texture), uBlurred: flatTexture(targets.blurred.texture), uPixel: pixel(targets.sharp), uFocus: focus });
      picture = targets.joined;
    }

    // Flames and smoke go on top, but still hide behind what is in front of them.
    gl.bindFramebuffer(gl.FRAMEBUFFER, picture.frame);
    gl.viewport(0, 0, size.w, size.h);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const soft = c0 ? clamp(Math.abs(((c0.far - focus[0]) / c0.far) * focus[1]) / (14 * dpr), 0, 0.8) : 0;
    const lean = clamp(-cam.f[1], 0, 1) * 0.8;
    if (groups.lit.count) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      use(gl, programs.flame, { ...light, uRight: cam.r, uUp: cam.u, uBox: [9, 9, 3.6], uLean: lean, uTime: seconds, uSway: flame.sway, uSoft: soft, uStrength: flame.power });
      drawGroup(shapes.square, groups.lit);
    }
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (const c of shownNow) {
      if (!c.smokeAt) continue;
      const age = (time - c.smokeAt) / 1000;
      if (age > 2.8) {
        c.smokeAt = 0;
        continue;
      }
      fill(groups.smoky, [c]);
      use(gl, programs.smoke, { ...light, uInk: scale(mix([0.16, 0.2, 0.2], [0.3, 0.34, 0.34], d), 1), uRight: cam.r, uUp: cam.u, uBox: [2.6, 6, -0.25], uLean: lean, uAge: age });
      drawGroup(shapes.square, groups.smoky);
    }
    gl.disable(gl.DEPTH_TEST);

    // Glow around whatever is very bright.
    gl.disable(gl.BLEND);
    targets.glow.forEach((g, i) => {
      const from = i ? targets.glow[i - 1] : picture;
      screenPass(programs.glowDown, g, { uPicture: flatTexture(from.texture), uPixel: [1 / from.w, 1 / from.h], uFirst: i ? 0 : 1 });
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = targets.glow.length - 1; i > 0; i--) {
      const from = targets.glow[i];
      screenPass(programs.glowUp, targets.glow[i - 1], { uPicture: flatTexture(from.texture), uPixel: [1 / from.w, 1 / from.h] });
    }
    gl.disable(gl.BLEND);
    screenPass(programs.finish, null, { uPicture: flatTexture(picture.texture), uGlow: flatTexture(targets.glow[0].texture), uDusk: d * (1 - 0.45 * roomy), uGlowPower: 0.075, uSize: [size.w, size.h] });
    gl.bindVertexArray(null);
  }

  /* The loop: up to 150 pictures a second while something moves, 30 while a flame burns or in the room, otherwise none */

  const MOVING = 6.5; // the least time between two pictures, in ms
  const BURNING = 28;
  let due = 0; // no new picture before this time

  // Something changed: draw soon.
  function wake() {
    due = Math.min(due, last + MOVING);
    nextFrame();
  }

  function nextFrame() {
    if (!awake || raf || !size.w || !size.h) return;
    clearTimeout(timer);
    raf = requestAnimationFrame(frame);
  }

  function frame(time) {
    raf = 0;
    if (!awake || gl.isContextLost()) return;
    if (!gpuReady()) {
      timer = setTimeout(nextFrame, 20);
      return;
    }
    if (time < due) return nextFrame(); // a fast screen asks more often than needed
    const dt = started ? clamp((time - last) / 1000, 0, 0.05) : 10;
    last = time;
    const busy = advance(dt, time);
    draw(time);
    if (!started) canvas.style.visibility = '';
    started = true;
    // Candles can slide away from under the mouse. While they do, nothing new is pointed at.
    if (pointer && !press) {
      const under = candleAt(...pointer)?.id ?? null;
      if (under !== pointedId) pointAt(busy ? null : under);
    }
    events.drawn();
    const smoking = [...candles.values()].some((c) => c.smokeAt);
    due = time + (busy || smoking ? MOVING : BURNING);
    if (busy || smoking) nextFrame();
    else if (c0 || (now.roomy > 0 && !calm.matches)) timer = setTimeout(nextFrame, BURNING - 6); // the weather never stands still
  }

  /* Pointing: which candle is under this spot? */

  function rayAt(x, y) {
    const [nx, ny] = [(x / (size.w / size.dpr)) * 2 - 1, 1 - (y / (size.h / size.dpr)) * 2];
    return normalize(add(add(cam.f, cam.r, nx * cam.lens * cam.aspect), cam.u, ny * cam.lens));
  }

  function candleAt(x, y) {
    if (!cam) return null;
    const ray = rayAt(x, y);
    const flatSq = ray[0] ** 2 + ray[2] ** 2;
    let found = null;
    let nearest = Infinity;
    for (const c of candles.values()) {
      if (c.size < 0.5 || c.item.empty) continue;
      const o = sub(cam.eye, c.at);
      // An upright cylinder around the wax, and a flat disc for the dish.
      const b = o[0] * ray[0] + o[2] * ray[2];
      const reach = c.item.openEnded ? 0.95 : 0.62;
      const inside = b * b - flatSq * (o[0] ** 2 + o[2] ** 2 - reach * reach);
      const tests = [];
      if (inside > 0) tests.push([(-b - Math.sqrt(inside)) / flatSq, 0, CUP + c.h + 0.6]);
      const flat = -(o[1] - 0.2) / ray[1];
      if (flat > 0 && Math.hypot(o[0] + ray[0] * flat, o[2] + ray[2] * flat) < 1.05) tests.push([flat, -1, 1]);
      for (const [t, low, high] of tests) {
        const at = o[1] + ray[1] * t;
        if (t > 0 && t < nearest && at >= low && at <= high) {
          nearest = t;
          found = c;
        }
      }
    }
    return found;
  }

  let pointer = null; // where the mouse is, or null when it is elsewhere
  let pointedId = null;
  function pointAt(id) {
    if (id === pointedId) return;
    pointedId = id;
    for (const c of candles.values()) c.pointed = c.id === id;
    canvas.style.cursor = id ? 'pointer' : 'grab';
    events.pointedAt(id);
    wake();
  }

  const local = (e) => {
    const b = canvas.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  };
  let press = null;
  canvas.addEventListener('pointerdown', (e) => {
    press = { x: e.clientX, y: e.clientY, id: candleAt(...local(e))?.id ?? null, moved: false, pan: e.button !== 0 || e.shiftKey };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = (pointer = local(e));
    hand.leanX = clamp((x / canvas.clientWidth) * 2 - 1, -1, 1);
    hand.leanY = clamp((y / canvas.clientHeight) * 2 - 1, -1, 1);
    wake();
    if (!press) return pointAt(candleAt(x, y)?.id ?? null);
    const [dx, dy] = [e.clientX - press.x, e.clientY - press.y];
    if (!press.moved && Math.hypot(dx, dy) < 5) return;
    press.moved = true;
    press.x = e.clientX;
    press.y = e.clientY;
    canvas.style.cursor = 'grabbing';
    if (press.pan) {
      const k = (cam.dist * cam.lens * 2) / canvas.clientHeight;
      hand.panX = clamp(hand.panX - dx * k, -60, 60);
      hand.panY = clamp(hand.panY + dy * k, -40, 40);
    } else {
      hand.yaw = clamp(hand.yaw - dx * 0.0036, -1.25, 1.25);
      hand.pitch = clamp(hand.pitch + dy * 0.003, state.all ? -0.55 : -0.12, state.all ? 0.8 : 1.2);
    }
  });
  const release = (e) => {
    if (press && !press.moved && press.id && e.type === 'pointerup' && e.button === 0) events.chosen(press.id);
    press = null;
    canvas.style.cursor = pointedId ? 'pointer' : 'grab';
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    hand.leanX = hand.leanY = 0;
    if (!press) pointAt(null);
    wake();
  });
  canvas.addEventListener('dblclick', (e) => {
    const c = candleAt(...local(e));
    if (c) events.toggled(c.id);
    else resetView();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const before = hand.zoom;
    hand.zoom = clamp(before * Math.exp(e.deltaY * 0.0011), state.all ? 0.13 : 0.45, state.all ? 1.25 : 1.9);
    // Zoom towards the pointer.
    const [x, y] = local(e);
    const k = (cam.dist / now.zoom) * cam.lens * (before - hand.zoom);
    hand.panX = clamp(hand.panX + ((x / canvas.clientWidth) * 2 - 1) * cam.aspect * k, -60, 60);
    hand.panY = clamp(hand.panY + (1 - (y / canvas.clientHeight) * 2) * k, -40, 40);
    wake();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function resetView() {
    Object.assign(hand, { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 });
    wake();
  }

  /* The graphics card can drop everything, after sleep for example. Build it again when it is back. */

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    gpu = null;
  });
  canvas.addEventListener('webglcontextrestored', wake);

  return {
    // items: { id, title, color, full, left, used, doneAt, openEnded, empty }. Heights are 0 to 1 of the time scale.
    set(next) {
      const wasAll = state.all;
      const before = state;
      state = { ...next, scale: TALLEST };
      if (wasAll !== state.all) resetView();
      // With only three on the desk, the row moves along as one: who leaves goes out on one side, who comes enters on the other.
      let along = 0;
      if (candles.size && (state.three || before.three)) {
        const stays = state.items.findIndex((t) => t.id === state.chosenId && candles.has(t.id));
        const i = stays >= 0 ? stays : state.items.findIndex((t) => candles.has(t.id));
        along = i >= 0 ? i - candles.get(state.items[i].id).slotTo : -3;
        if (!state.three || !before.three) {
          now.turn += along;
          for (const c of candles.values()) c.slot += along;
        }
      }
      const keep = new Set();
      state.items.forEach((t, i) => {
        keep.add(t.id);
        let c = candles.get(t.id);
        if (!c) {
          const spot = [0, 0, 0];
          c = { id: t.id, seed: seedOf(t.id), slot: i - along, h: 0, burned: 0, lit: 0, mark: 0, point: 0, shown: started ? 0 : 1, dim: t.doneAt ? 1 : 0, all: null, allTo: spot, at: spot, size: 0, smokeAt: 0, pointed: false };
          candles.set(t.id, c);
          c.h = started ? 0 : 1e-3;
        }
        if (state.three && before.three && i - c.slotTo !== along) Object.assign(c, { slot: i - along, shown: 0 }); // round to the other end
        c.item = t;
        c.gone = false;
        c.order = i;
        c.slotTo = i;
        c.color = linear(t.color);
        c.hTo = t.empty ? 0 : t.openEnded ? 0.42 : t.doneAt ? mix(STUB[0], STUB[1], c.seed) : Math.max(0.12, t.left * state.scale);
        // The pointed tip of a new candle melts flat over its first minute or so.
        c.burnedTo = t.doneAt || (t.used && t.openEnded) ? 1 : t.used ? clamp((1 - t.left / t.full) / 0.06, 0.16, 1) : 0;
        c.litTo = t.id === state.runningId ? 1 : 0;
      });
      for (const c of candles.values()) {
        if (!keep.has(c.id) && !c.gone) c.slotTo += along;
        if (!keep.has(c.id)) c.gone = true;
      }
      if (size.w) makePlan();
      for (const c of candles.values()) c.all ??= c.allTo;
      wake();
    },
    resize(w, h, dpr, names) {
      const next = { w: Math.round(w * dpr), h: Math.round(h * dpr), dpr, names };
      if (next.w === size.w && next.h === size.h && names === size.names) return;
      size = next;
      if (canvas.width !== next.w) canvas.width = next.w;
      if (canvas.height !== next.h) canvas.height = next.h;
      if (!next.w || !next.h) return;
      if (state.items.length) makePlan();
      if (gpu?.ready && awake && cam && !raf) {
        // Draw at once, so the picture does not flash while the window is being resized.
        now.view = null; // no gliding while the window is being resized
        advance(0, last);
        draw(last);
        events.drawn();
      }
      wake();
    },
    // Stop drawing when nobody can see it.
    awake(on) {
      awake = on;
      if (on) wake();
      else {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        raf = 0;
      }
    },
    smoke(id) {
      const c = candles.get(id);
      if (c && !calm.matches) c.smokeAt = last || performance.now();
      wake();
    },
    resetView,
    // Lightning, somewhere across the window
    flash(x, power = 1) {
      flash.x = x;
      flash.power = power;
      wake();
    },
    // Where the names of the subjects go, in pixels from the top left. Null while the steps are still rising.
    labels() {
      if (!plan || !cam) return [];
      return plan.rows.filter((r) => r.first).map((r) => {
        const [x, z] = onSteps(plan.left - 0.5, r.z);
        return { group: plan.groups[r.group], ...project([x, r.y, z]) };
      });
    },
    // Just above the top of a candle.
    topOf(id) {
      const c = candles.get(id);
      return c && c.size > 0.5 && cam ? project(add(c.at, [0, CUP + c.h + (c.lit > 0.3 ? 2.2 : 0.7), 0])) : null;
    },
    openness: () => now.morph,
  };

  function project(p) {
    const v = sub(p, cam.eye);
    const far = dot(v, cam.f);
    return {
      x: (dot(v, cam.r) / far / cam.lens / cam.aspect / 2 + 0.5) * (size.w / size.dpr),
      y: (0.5 - dot(v, cam.u) / far / cam.lens / 2) * (size.h / size.dpr),
      far,
    };
  }
}
