// Small WebGL2 helpers for the 3D candles.

// Returns null when the PC cannot draw what the 3D views need, or only slowly, without a graphics card.
export function openGl(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true });
  return gl && allowBright(gl) ? gl : null;
}

// Pictures that can hold colours brighter than white. Ask again when a lost graphics card comes back.
export const allowBright = (gl) => gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');

/* Programs */

// attributes: names in the order of their slots, shared by every program.
export function makeProgram(gl, attributes, vertex, fragment) {
  const id = gl.createProgram();
  const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DShadow;\nprecision highp samplerCubeShadow;\n${source}`);
    gl.compileShader(s);
    gl.attachShader(id, s);
    return s;
  });
  attributes.forEach((name, slot) => gl.bindAttribLocation(id, slot, name));
  gl.linkProgram(id);
  return { id, shaders, uniforms: null };
}

function readUniforms(gl, program) {
  if (!gl.getProgramParameter(program.id, gl.LINK_STATUS)) {
    const log = program.shaders.map((s) => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(program.id);
    throw new Error(`A 3D program did not build: ${log}`);
  }
  const n = gl.getProgramParameter(program.id, gl.ACTIVE_UNIFORMS);
  return Array.from({ length: n }, (_, i) => {
    const { name, type } = gl.getActiveUniform(program.id, i);
    return { name, type, at: gl.getUniformLocation(program.id, name) };
  });
}

// Use a program with these values. Textures are given as { target, texture, sampler }.
export function use(gl, program, values) {
  gl.useProgram(program.id);
  program.uniforms ??= readUniforms(gl, program);
  let unit = 0;
  for (const { name, type, at } of program.uniforms) {
    const v = values[name];
    if (v === undefined) throw new Error(`Missing value for ${name}`);
    switch (type) {
      case gl.FLOAT: gl.uniform1f(at, v); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(at, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(at, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(at, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(at, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(at, false, v); break;
      default:
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(v.target, v.texture);
        gl.bindSampler(unit, v.sampler ?? null);
        gl.uniform1i(at, unit++);
    }
  }
}

/* Vectors and matrices (column by column, as WebGL wants them) */

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normalize = (a) => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k);

export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  }
  return out;
}

export function perspective(tanX, tanY, near, far) {
  const out = new Float32Array(16);
  out[0] = 1 / tanX;
  out[5] = 1 / tanY;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

export function orthographic(size, near, far) {
  const out = new Float32Array(16);
  out[0] = out[5] = 1 / size;
  out[10] = 2 / (near - far);
  out[14] = (far + near) / (near - far);
  out[15] = 1;
  return out;
}

export function lookAt(eye, forward, up) {
  const f = normalize(forward);
  const r = normalize(cross(f, up));
  const u = cross(r, f);
  return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1]);
}
