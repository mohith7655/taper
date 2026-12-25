// The GLSL behind the 3D candles. Lengths are in candle widths: a candle is 1 wide at its base.

export const ATTRIBUTES = ['aGrid', 'aAt', 'aNormal', 'iPlace', 'iWax', 'iColor', 'iMark'];

const NOISE = `
const float TAU = 6.2831853;
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
float hash3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// Even, fine-grained randomness per pixel, to hide the steps in soft shadows.
float speckle(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec2 disc(int i, int n, float turn) {
  float a = float(i) * 2.399963 + turn;
  return sqrt((float(i) + .5) / float(n)) * vec2(cos(a), sin(a));
}
`;

/* The shape of the wax. iPlace: x y z seed. iWax: height, full height, burned, lit. iMark: chosen, pointed at, width, shown. */

const WAX_SHAPE = `
const float CUP = .42;
float hash1(float n) { return fract(sin(n * 78.233) * 43758.5453); }
float sideRadius(float y, float full) { return mix(.5, .3125, clamp((y - CUP) / max(full, .01), 0., 1.)); }

// around: angle. t: from the base (0) up the side to the rim and on to the middle of the top (1).
vec3 waxAt(float around, float t, vec4 wax, float wide, float seed) {
  float h = wax.x, full = wax.y, burned = wax.z;
  float top = CUP + h;
  float rTop = sideRadius(top, full);
  float wobble = sin(around * 2. + seed * 40.) * .5 + sin(around * 3. + seed * 71.) * .3 + sin(around * 5. + seed * 13.) * .2;
  float rim = top + .06 * wobble * min(1., h * 1.5);
  float round_ = .085;
  float tip = min(.7, h * .5);
  vec2 fresh, used; // radius and height
  if (t < .72) {
    float k = 1. - pow(1. - t / .72, 1.7); // more rings near the top, where the drips are
    float yf = k * (top - tip), yu = k * (rim - round_);
    fresh = vec2(sideRadius(yf, full), yf);
    used = vec2(sideRadius(yu, full), yu);
  } else {
    float k = (t - .72) / .28;
    // Unused: the drawn-in tip of a dipped candle.
    float b = min(k / .85, 1.), c = 1. - b;
    float r0 = sideRadius(top - tip, full);
    fresh = c*c*c * vec2(r0, top - tip) + 3.*c*c*b * vec2(r0 * .98, top - tip * .42) + 3.*c*b*b * vec2(.15, top - .035) + b*b*b * vec2(.06, top);
    fresh.x *= 1. - smoothstep(.85, 1., k);
    // Burned: a soft rim around a shallow pool.
    if (k < .5) {
      float a = k / .5 * 1.9;
      used = vec2(rTop - round_ + round_ * cos(a), rim - round_ + round_ * sin(a));
    } else {
      float p = (k - .5) / .5;
      used = vec2((rTop - round_ * 1.32) * (1. - p), mix(rim - round_ * .05, top - .1, smoothstep(0., .45, p)));
    }
  }
  vec2 p = mix(fresh, used, burned);
  // Wax that ran down the side.
  float ran = smoothstep(.45, 1., burned) * clamp((full - h) / max(full * .3, .01) + .25, .25, 1.) * smoothstep(.86, .83, t);
  if (ran > 0. && wide < 1.2) {
    float bump = 0.;
    for (int i = 0; i < 5; i++) {
      float s = seed * 17. + float(i) * 3.7;
      float at = (float(i) + .8 * hash1(s)) / 5. * 6.2831853;
      float w = mix(.075, .13, hash1(s + 1.));
      float len = min(mix(.35, 3.2, pow(hash1(s + 2.), 2.2)) * ran, h * .82);
      float da = abs(mod(around - at + 3.14159265, 6.2831853) - 3.14159265) * p.x;
      float below = max(0., (top - len) - p.y);
      w *= mix(.8, 1.25, smoothstep(.55, 0., abs(p.y - (top - len))));
      float d = length(vec2(da, below)) / (1.55 * w);
      float k = clamp(1. - d, 0., 1.);
      bump = max(bump, w * k * k * (3. - 2. * k));
    }
    p.x += bump * smoothstep(0., .12, p.x);
  }
  p.x *= wide;
  return vec3(p.x * cos(around), p.y, p.x * sin(around));
}
`;

const INSTANCE = `
in vec4 iPlace, iWax, iColor, iMark;
uniform mat4 uView;
uniform vec3 uSkip; // where the burning candle stands: it does not block its own light
bool hidden() { return iMark.w < .004 || distance(iPlace.xyz, uSkip) < .05; }
const vec4 NOWHERE = vec4(2., 2., 2., 1.);
`;

export const waxVertex = (shaded) => `
in vec2 aGrid;
${INSTANCE}
${WAX_SHAPE}
${shaded ? `
centroid out vec3 vAt, vNormal; // centroid: never read outside the outline, where the numbers run wild
centroid out vec4 vWax; // height above the cup, height of the top above the cup, lit, burned
flat out vec3 vColor;
flat out vec4 vAxis; // middle of the candle, seed
centroid out float vTop;` : ''}
void main() {
  if (hidden() || iMark.z < .1) { gl_Position = NOWHERE; return; }
  float around = aGrid.x * 6.2831853, t = aGrid.y;
  float shown = iMark.w;
  vec3 p = waxAt(around, t, iWax, iMark.z, iPlace.w);
  vec3 at = iPlace.xyz + (p + vec3(0., .09, 0.)) * shown;
  gl_Position = uView * vec4(at, 1.);
  ${shaded ? `
  float e = .035, f = .006;
  vec3 da = waxAt(around + e, t, iWax, iMark.z, iPlace.w) - waxAt(around - e, t, iWax, iMark.z, iPlace.w);
  vec3 dt = waxAt(around, min(t + f, 1.), iWax, iMark.z, iPlace.w) - waxAt(around, max(t - f, 0.), iWax, iMark.z, iPlace.w);
  vec3 n = cross(dt, da);
  vNormal = t > .985 || dot(n, n) < 1e-12 ? vec3(0., 1., 0.) : normalize(n);
  vAt = at;
  vWax = vec4(p.y - CUP, iWax.x, iWax.w, iWax.z);
  vColor = iColor.rgb;
  vAxis = vec4(iPlace.xyz, iPlace.w);
  vTop = smoothstep(.78, .87, t);` : ''}
}`;

// Holders, wicks and glasses: a shape turned on a lathe, one per candle.
export const turnedVertex = (shaded, lift, skip) => `
in vec3 aAt, aNormal;
${INSTANCE}
${shaded ? `
centroid out vec3 vAt, vNormal, vLocal;
flat out vec4 vMark;
flat out vec4 vWax;` : ''}
void main() {
  if (hidden() || ${skip}) { gl_Position = NOWHERE; return; }
  vec3 at = iPlace.xyz + (aAt + vec3(0., ${lift}, 0.)) * iMark.w;
  gl_Position = uView * vec4(at, 1.);
  ${shaded ? `
  vAt = at;
  vNormal = aNormal;
  vLocal = aAt;
  vMark = iMark;
  vWax = iWax;` : ''}
}`;

export const nothing = 'void main() {}';

/* Light: a wide soft light from the room, one lamp (daylight or the moon) and the flame */

const LIGHT = `
${NOISE}
uniform vec3 uEye, uForward;
uniform vec3 uLampDir, uLamp, uSky, uGround;
uniform vec3 uFlameAt, uFlame;
uniform mat4 uLampView;
uniform vec4 uLampMap; // widest blur and softness on the map, depth range in lengths, bias
uniform float uFlameFar;
uniform sampler2DShadow uLampShadow;
uniform sampler2D uLampDepth;
uniform samplerCubeShadow uFlameShadow;
uniform samplerCube uFlameDepth;

float grazing(vec3 n, vec3 v) { return clamp(1. - dot(n, v), 0., 1.); } // 1 where a surface is seen edge-on
vec3 skyLight(vec3 n) { return mix(uGround, uSky, n.y * .5 + .5); }

// Look for what is in the way first: the further it is, the softer its shadow.
float lampReaches(vec3 p, float turn) {
  vec3 q = (uLampView * vec4(p, 1.)).xyz * .5 + .5;
  if (any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.)))) return 1.;
  float sum = 0., n = 0.;
  for (int i = 0; i < 12; i++) {
    float z = textureLod(uLampDepth, q.xy + disc(i, 12, turn) * uLampMap.x, 0.).r;
    if (z < q.z - uLampMap.w) { sum += z; n += 1.; }
  }
  float blur = n < .5 ? 0. : (q.z - sum / n) * uLampMap.z * uLampMap.y;
  blur = clamp(blur, uLampMap.x * .06, uLampMap.x);
  float open = 0.;
  for (int i = 0; i < 28; i++) open += textureLod(uLampShadow, vec3(q.xy + disc(i, 28, turn) * blur, q.z - uLampMap.w), 0.);
  return open / 28.;
}

const float NEAR = .15;
float cubeDepth(vec3 v) {
  vec3 a = abs(v);
  float m = max(a.x, max(a.y, a.z));
  return ((uFlameFar + NEAR) - 2. * uFlameFar * NEAR / m) / (uFlameFar - NEAR) * .5 + .5;
}
float cubeLength(float z, vec3 dir) {
  vec3 a = abs(dir);
  return 2. * uFlameFar * NEAR / ((uFlameFar + NEAR) - (z * 2. - 1.) * (uFlameFar - NEAR)) / max(a.x, max(a.y, a.z));
}
float flameReaches(vec3 p, float turn) {
  vec3 v = p - uFlameAt;
  float far = length(v);
  if (far > uFlameFar - 1.) return 1.;
  vec3 n = v / far;
  vec3 s = normalize(cross(n, abs(n.y) < .9 ? vec3(0,1,0) : vec3(1,0,0))), u = cross(n, s);
  const float SIZE = .3; // of the flame as a lamp
  float reach = SIZE * max(.75 - 1. / far, .01);
  float sum = 0., found = 0.;
  for (int i = 0; i < 8; i++) {
    vec2 o = disc(i, 8, turn) * reach;
    vec3 d = normalize(n + s * o.x + u * o.y);
    float l = cubeLength(textureLod(uFlameDepth, d, 0.).r, d);
    if (l < far - .12) { sum += l; found += 1.; }
  }
  float blur = found < .5 ? .004 : clamp(SIZE * (found / sum - 1. / far), .004, .3);
  float open = 0.;
  for (int i = 0; i < 24; i++) {
    vec2 o = disc(i, 24, turn) * blur;
    vec3 d = normalize(n + s * o.x + u * o.y) * (far - .1);
    open += textureGrad(uFlameShadow, vec4(d, cubeDepth(d)), vec3(0.), vec3(0.));
  }
  return open / 24.;
}

float flameFade(float far) { return smoothstep(uFlameFar, uFlameFar * .3, far) / (1. + far * far * .055); }

// The fire behind the door of the wood heater shines forwards into the room. l: the way to it.
uniform vec3 uStoveAt, uStove;
uniform float uStoveReach;
vec3 stoveGlow(vec3 p, vec3 n, out vec3 l) {
  vec3 to = uStoveAt - p;
  float far = length(to);
  l = to / far;
  return uStove * smoothstep(-.25, .9, -l.z) * max(0., (dot(n, l) + .25) / 1.25) / (1. + far * far * uStoveReach);
}

vec3 shine(vec3 n, vec3 v, vec3 l, float rough, vec3 f0) {
  vec3 h = normalize(v + l);
  float nl = max(dot(n, l), 0.), nv = max(dot(n, v), 1e-3), nh = clamp(dot(n, h), 0., 1.);
  float a = rough * rough, a2 = a * a, d = nh * nh * (a2 - 1.) + 1., k = a * .5;
  float g = 1. / ((nl * (1. - k) + k) * (nv * (1. - k) + k) * 4.);
  return (f0 + (1. - f0) * pow(grazing(v, h), 5.)) * (a2 / (3.14159 * d * d) * g * nl);
}
`;

const OUT = `
out vec4 outColor; // alpha holds the distance from the camera, for the blur
uniform float uLayer; // 1 while drawing the still parts of the room: alpha then marks what is drawn later
float later = 0.; // 1 on the panes of the window, -1 on the glass of the heater
void paint(vec3 c) { outColor = vec4(clamp(c, 0., 60.), uLayer > .5 ? later : dot(vAt - uEye, uForward)); }
`;

export const waxFragment = `
${LIGHT}
centroid in vec3 vAt, vNormal;
centroid in vec4 vWax;
flat in vec3 vColor;
flat in vec4 vAxis;
centroid in float vTop;
${OUT}
uniform vec3 uRoom; // how much of the room's light wax takes: less at dusk
uniform float uMark; // height of one time mark

void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vAt);
  float turn = speckle(gl_FragCoord.xy) * TAU;
  float up = vWax.x, below = max(vWax.y - vWax.x, 0.), lit = vWax.z, burned = vWax.w;
  vec3 wax = vColor * (.94 + .1 * noise(vAt * vec3(2.6, .9, 2.6) + vAxis.w * 30.));

  // Time marks, like the rings on an old candle clock.
  float m = up / uMark, wide = fwidth(m) + 1e-5;
  float ring = 1. - smoothstep(0., 1., abs(m - floor(m + .5)) / max(wide * 1.1, .012));
  ring *= step(.5, m) * (1. - vTop) * smoothstep(.3, .08, wide);
  wax *= 1. - .26 * ring;

  // Shadows are looked up just outside the candle, so it never shades itself in patches.
  vec3 lampSide = normalize(vec3(uLampDir.x, 0., uLampDir.z)) * .7;
  float lampOpen = lampReaches(vec3(vAxis.x, vAt.y, vAxis.z) + lampSide, turn);
  float nl = dot(n, uLampDir);
  float soft = max(0., (nl + .25) / 1.25);
  vec3 deep = wax / max(max(wax.r, max(wax.g, wax.b)), .05); // light that has been through wax takes its colour
  float foot = mix(.45, 1., smoothstep(-.1, 1.5, up));
  vec3 c = wax * uRoom * (skyLight(n) * foot + uLamp * lampOpen * mix(deep, vec3(1.), .55 + .45 * soft) * soft);
  c += uLamp * uRoom * lampOpen * shine(n, v, uLampDir, .38, vec3(.05)) * 1.6;
  c += uRoom * skyLight(reflect(-v, n)) * .22 * pow(grazing(n, v), 3.5);

  if (uFlame.r > .001) {
    // Another candle's flame: warm on the side that faces it, a little coming through on the other.
    vec3 to = uFlameAt - vAt;
    float far = length(to), other = 1. - lit;
    vec3 l = to / far;
    vec3 side = normalize(vec3(uFlameAt.x - vAxis.x, 1e-4, uFlameAt.z - vAxis.z)) * .7;
    float open = flameReaches(vec3(vAxis.x, vAt.y, vAxis.z) + side, turn);
    float d = max(0., (dot(n, l) + .3) / 1.3);
    float through = pow(max(dot(v, -normalize(l + n * .5)), 0.), 2.) * .3 + .05;
    vec3 warm = uFlame * .8 * flameFade(far) * open * other;
    c += warm * wax * (d + through * deep) * mix(.75, 1., foot);
    c += warm * shine(n, v, l, .36, vec3(.045)) * 1.3;

    // Its own flame: the top glows from within and the glow dies away down the side.
    float power = lit * uFlame.r;
    float edge = .72 + .28 * max(dot(n, v), 0.);
    power = min(power, 2.3);
    vec3 through_ = vec3(1., .5, .2) * mix(wax, sqrt(wax), .6);
    c += power * edge * through_ * (.5 * exp(-below * 1.1) + .16 * exp(-below * .42)) * (1. - vTop);
    vec3 molten = vec3(1., .69, .33) * (.62 + .22 * power) * mix(vec3(1.), sqrt(wax), .22) * edge;
    c = mix(c, molten, min(power, 1.) * max(.86 * exp(-below * 1.55), .94 * vTop));
  }
  if (uStove.r > .001) {
    vec3 l, warm = stoveGlow(vAt, n, l);
    c += warm * wax * (.85 + .3 * deep) * foot + warm * shine(n, v, l, .36, vec3(.045));
  }
  // A used wick leaves a darker middle.
  float centre = length(vAt.xz - vAxis.xz);
  c *= 1. - .35 * burned * vTop * (1. - lit) * smoothstep(.3, .02, centre);
  paint(c);
}`;

export const brassFragment = `
${LIGHT}
centroid in vec3 vAt, vNormal, vLocal;
flat in vec4 vMark;
flat in vec4 vWax;
${OUT}
uniform vec3 uWallColor, uTableColor, uRoom;

// What polished brass sees around it: the table below, a dim wall, the ceiling, a tall window and a strip of light.
vec3 around(vec3 d) {
  vec3 c = mix(uTableColor * .34, uWallColor * .62, smoothstep(-.1, .16, d.y));
  c = mix(c, vec3(dot(c, vec3(.3, .6, .1))) * vec3(1.12, 1., .82), .6); // the room's green, mostly taken out
  c += uSky * uRoom * (.04 + .62 * smoothstep(.35, .95, d.y));
  vec3 way = normalize(vec3(uLampDir.x, .62, uLampDir.z));
  float across = dot(d, normalize(cross(vec3(0., 1., 0.), way))), high = d.y;
  float window = smoothstep(.34, .26, abs(across)) * smoothstep(.2, .3, high) * smoothstep(.93, .84, high) * step(0., dot(d, way));
  float strip = smoothstep(.1, .05, abs(dot(d, normalize(vec3(.55, 0., .35))) - .82)) * smoothstep(.05, .2, high) * smoothstep(.8, .6, high);
  return c + uLamp * uRoom * (2.7 * window + .55 * strip);
}

void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vAt), r = reflect(-v, n);
  float turn = speckle(gl_FragCoord.xy) * TAU;
  const vec3 BRASS = vec3(.9, .66, .3);
  float rad = length(vLocal.xz);
  float ao = mix(.35, 1., smoothstep(.62, .8, rad)) * mix(.6, 1., smoothstep(.02, .2, vLocal.y));
  ao = mix(ao, .9, smoothstep(.2, .36, vLocal.y));
  float lampOpen = lampReaches(vAt + n * .05, turn);
  vec3 c = BRASS * around(r) * ao * mix(.55, 1., lampOpen);
  c += BRASS * uRoom * .16 * (skyLight(n) * ao + uLamp * lampOpen * max(dot(n, uLampDir), 0.));
  c += uLamp * uRoom * lampOpen * shine(n, v, uLampDir, .3, BRASS);
  if (uFlame.r > .001) {
    vec3 to = uFlameAt - vAt;
    float far = length(to), own = vWax.w;
    vec3 l = to / far;
    float open = mix(flameReaches(vAt + n * .06, turn), .55, own);
    vec3 warm = uFlame * flameFade(far) * open;
    c += warm * (BRASS * .5 * max(dot(n, l), 0.) + shine(n, v, l, .28, BRASS) * 1.6) * ao;
  }
  if (uStove.r > .001) {
    vec3 l, warm = stoveGlow(vAt, n, l);
    c += warm * (BRASS * .4 + shine(n, v, l, .28, BRASS) * 1.4) * ao;
  }
  paint(c);
}`;

export const wickFragment = `
${LIGHT}
centroid in vec3 vAt, vNormal, vLocal;
flat in vec4 vMark;
flat in vec4 vWax;
${OUT}
uniform vec3 uRoom;
void main() {
  vec3 n = normalize(vNormal);
  float char_ = smoothstep(0., .15, vWax.z) * smoothstep(-.02, .12, vLocal.y + .06);
  vec3 cotton = mix(vec3(.62, .55, .42), vec3(.022, .018, .016), char_);
  vec3 c = cotton * uRoom * (skyLight(n) + uLamp * max(0., dot(n, uLampDir)));
  c += vWax.w * min(uFlame.r, 1.2) * mix(vec3(.12, .04, .012), vec3(1.5, .42, .05), smoothstep(.2, .33, vLocal.y));
  paint(c);
}`;

export const glassFragment = `
${LIGHT}
centroid in vec3 vAt, vNormal, vLocal;
flat in vec4 vMark;
flat in vec4 vWax;
out vec4 outColor;
uniform vec3 uWallColor, uRoom;
void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vAt);
  if (dot(n, v) < 0.) n = -n;
  float rim = pow(grazing(n, v), 3.);
  vec3 c = (uSky * uRoom + uWallColor) * (.05 + .55 * rim);
  c += uLamp * uRoom * shine(n, v, uLampDir, .16, vec3(.05));
  vec3 to = uFlameAt - vAt;
  float far = length(to);
  c += uFlame * flameFade(far) * (.05 + .3 * rim + shine(n, v, to / far, .3, vec3(.06)));
  outColor = vec4(c, .06 + .4 * rim);
}`;

/* The table, which can fold up into steps, and the wall behind it */

export const roomVertex = `
in vec4 aAt; // w: how open this spot is to the room, 0 in a deep corner
in vec3 aNormal;
uniform mat4 uView;
centroid out vec3 vAt, vNormal;
centroid out float vOpen;
void main() {
  vAt = aAt.xyz;
  vNormal = aNormal;
  vOpen = aAt.w;
  gl_Position = uView * vec4(aAt.xyz, 1.);
}`;

// The desk in the room: boards of oiled wood, with the window faintly mirrored in them.
const DESK = `
float wood(vec3 p) {
  float across = p.z, board = floor(across / 4.4), f = fract(across / 4.4);
  float own = hash(board + 3.1);
  float grain = noise(vec3(p.x * .16 + own * 40., across * 1.5, board)) * .55 + noise(vec3(p.x * .5, across * 9., board * 7.)) * .3 + noise(vec3(p.x * 2.6, across * 30., 1.)) * .15;
  float seam = smoothstep(.012, .0, min(f, 1. - f) - fwidth(across) * .1);
  return (.74 + .5 * grain) * (.92 + .16 * own) * (1. - .55 * seam);
}
vec3 mirrored(vec3 at, vec3 n, vec3 v) {
  vec3 r = reflect(-v, n);
  if (r.z > -.02) return vec3(0.);
  vec2 hit = (at + r * ((uWallAt - at.z) / r.z)).xy - uWindow.xy;
  vec2 e = smoothstep(uWindow.zw * 1.15, uWindow.zw * .75, abs(hit));
  vec3 sky = mix(uSkyLow, uSkyTop, clamp(hit.y / uWindow.w * .5 + .5, 0., 1.));
  return sky * (1. + uFlash * 3.) * e.x * e.y * (.02 + .6 * pow(grazing(n, v), 3.));
}`;

const SASH = `
// How far a spot on the window is from the nearest bar. Two upright bars, or one in a narrow window, and one across
float toBar(vec2 p, vec2 size, float unit) {
  float upright = size.x > size.y * .8 ? abs(abs(p.x) - size.x / 3.) : abs(p.x);
  return min(min(upright, abs(p.y - size.y * .32)) - .2 * unit, -max(abs(p.x) - size.x, abs(p.y) - size.y) - .34 * unit);
}
`;

// What is outside the window. q: 0 in the middle of the glass, 1 at its top edge.
const OUTSIDE = `
uniform vec3 uFrame, uFrameLit, uLand, uCloudColor, uSun, uSunColor, uMoon;
uniform float uStars, uCloud, uRain, uSnow, uFog, uWind, uNight, uBolt;
const vec3 CREAM = vec3(1., .96, .84);

float clouds(vec2 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) { s += a * noise(vec3(p, uTime * .012 + float(i) * 3.)); p = p * 2.07 + 5.3; a *= .5; }
  return s;
}

float conifers(vec2 q, float size, float seed, float ground) {
  float in_ = 0.;
  for (int i = -1; i <= 1; i++) {
    float cell = floor(q.x / size) + float(i), r = hash(cell + seed), r2 = hash(cell * 3.7 + seed);
    float x = q.x - (cell + .5 + (r - .5) * .7) * size, tall = size * (1.5 + 2.1 * r2);
    float y = (q.y - ground) / tall;
    float wide = (1. - y) * size * .43 * (.72 + .28 * fract(-y * 6.)) + .004;
    in_ = max(in_, step(-.4, y) * smoothstep(.008, -.004, abs(x) - wide) * step(y, 1.));
  }
  return in_;
}

float falling(vec2 q, float s, float speed, float amount) {
  q.x += q.y * uWind * .22;
  vec2 g = vec2(q.x * s, q.y * s * .09 + uTime * speed);
  float r = hash(floor(g.x) + s);
  g.y += r * 13.;
  float here = hash3(vec3(floor(g), s)), f = fract(g.y);
  return step(here, amount) * smoothstep(.1, .02, abs(fract(g.x) - .3 - .4 * r)) * smoothstep(0., .4, f) * smoothstep(1., .75, f);
}

float flakes(vec2 q) {
  float sum = 0.;
  for (int i = 0; i < 6; i++) {
    float k = float(i), s = 3.2 + k * 2.6;
    vec2 g = q * s;
    g += vec2(uTime * uWind * (1.6 + k * .2) + .45 * sin(uTime * .5 + g.y * .6 + k * 2.), uTime * (.75 + .16 * k));
    vec2 c = floor(g);
    float r = hash3(vec3(c, k + 1.)), r2 = hash3(vec3(c, k + 21.));
    float size = .05 + .09 * r;
    sum += step(r2, .62) * smoothstep(size, size * .25, length(fract(g) - .5 - (vec2(r, r2) - .5) * .7)) * (1. - k * .1);
  }
  return min(sum, 1.);
}

// Water on the glass. x y: how it bends what is behind it, z: how much there is.
vec3 drops(vec2 q) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 3; i++) {
    float k = float(i), s = i == 0 ? 7. : i == 1 ? 13. : 24.;
    vec2 g = q * s + k * 7.3, c = floor(g);
    float r = hash3(vec3(c, k + 1.)), r2 = hash3(vec3(c, k + 11.));
    float age = fract(uTime * (.03 + .05 * r2) + r * 9.);
    float size = (.1 + .17 * r2) * step(r, .22 + .5 * uRain) * smoothstep(0., .04, age) * smoothstep(1., .7, age) + 1e-4;
    vec2 d = fract(g) - .5 - (vec2(r2, fract(r * 7.7)) - .5) * .5;
    float m = smoothstep(1., .55, length(d * vec2(1., .86)) / size);
    sum += vec3(d / size * m / (1. + k * .5), m * .7);
  }
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 3.1 : 5.3, col = floor(q.x * s), r = hash(col + s);
    float t = uTime * (.05 + .08 * r) * (1. + uRain) + r * 20., n = floor(t), k = fract(t);
    float r2 = hash(col * 7.1 + n + s);
    if (r2 > .35 + .6 * uRain) continue;
    float y = 1.15 - 2.5 * (k + .035 * sin(k * 37.) + .02 * sin(k * 91.));
    float x = (q.x * s - col - .5 - (r2 - .5) * .6) / s - .012 * sin(q.y * 11. + r * 30.) - .006 * sin(q.y * 27.);
    vec2 d = vec2(x, q.y - y);
    float head = smoothstep(.034, .016, length(d * vec2(1., .62)));
    float trail = smoothstep(.012, .002, abs(d.x)) * step(0., d.y) * smoothstep(.85, 0., d.y) * .55;
    sum += vec3(d / .03 * head + vec2(d.x / .012 * trail, 0.), max(head, trail) * .8);
  }
  return sum;
}

vec3 outside(vec2 q) {
  float high = clamp(q.y * .5 + .5, 0., 1.);
  vec3 sky = mix(uSkyLow, uSkyTop, pow(high, .8));
  // Stars, moon and sun
  vec2 g = q * 17.;
  float r = hash3(vec3(floor(g), 4.)), star = smoothstep(.085, .0, length(fract(g) - .5 - (vec2(fract(r * 91.), fract(r * 37.)) - .5) * .7)) * step(.8, r);
  sky += uStars * star * (.55 + .45 * sin(uTime * (1. + 2. * r) + r * 50.)) * smoothstep(-.3, .3, q.y) * vec3(.8, .88, 1.);
  float ds = length(q - uSun.xy), dm = length(q - uMoon.xy);
  sky += uSun.z * uSunColor * (2.4 * smoothstep(.1, .092, ds) + .75 * exp(-ds * 5.) + .28 * exp(-ds * 1.5));
  float moon = smoothstep(.105, .097, dm);
  sky = mix(sky, vec3(1.05, 1.02, .9) * (.8 + .3 * noise(vec3(q * 22., 2.))), uMoon.z * moon);
  sky += uMoon.z * vec3(.5, .6, .8) * .22 * exp(-dm * 4.);
  // Clouds
  float c = clouds(q * vec2(1.15, 2.3) + vec2(uTime * (.008 + .035 * uWind), 0.));
  float thick = smoothstep(.72 - .52 * uCloud, 1. - .42 * uCloud, c);
  float shade = clouds(q * vec2(1.7, 3.) + vec2(uTime * .02 * uWind + .13, .21));
  vec3 cloud = mix(uCloudColor * .72, uCloudColor * 1.14, smoothstep(.28, .66, shade));
  cloud += uSun.z * uSunColor * .3 * exp(-ds * 2.2);
  sky = mix(sky, cloud, thick * (.55 + .4 * uCloud));
  if (uFlash > .003) {
    float x = uBolt + (noise(vec3(q.y * 3.2, uBolt * 40., 1.)) - .5) * .7 + (noise(vec3(q.y * 13., uBolt * 90., 2.)) - .5) * .13;
    float d = abs(q.x - x) + step(q.y, -.4) * 9.;
    sky += uFlash * vec3(.55, .65, .95) * (.55 + .9 * thick * exp(-abs(q.x - uBolt) * .8));
    sky += uFlash * uFlash * vec3(.85, .9, 1.) * (5. * smoothstep(.012, .002, d) + .7 * exp(-d * 16.));
  }
  // Hills, and conifers in front of them
  vec3 land = uLand * (1. + uFlash * 2.5);
  vec3 white = uCloudColor * 1.12;
  float h1 = -.3 + .2 * noise(vec3(q.x * 1.1 + 3., 1., 1.)) + .05 * noise(vec3(q.x * 4., 2., 1.));
  float h2 = -.55 + .26 * noise(vec3(q.x * 1.5 + 9., 4., 1.)) + .03 * noise(vec3(q.x * 9., 2., 1.));
  float h3 = -.9 + .14 * noise(vec3(q.x * 1.3, 7., 3.));
  vec3 far = mix(land, uSkyLow, .62), middle = mix(land, uSkyLow, .3);
  far = mix(far, mix(white, uSkyLow, .35), uSnow * .75 * smoothstep(-.32, .02, q.y - h1 + .2));
  middle = mix(middle, white * .82, uSnow * .7 * (.5 + .5 * noise(vec3(q * 20., 3.))));
  sky = mix(sky, mix(far, uSkyLow, uFog * .75), smoothstep(.004, -.004, q.y - h1));
  sky = mix(sky, mix(middle, uSkyLow, uFog * .55), max(smoothstep(.004, -.004, q.y - h2), .92 * conifers(q, .07, 5., h2 - .02)));
  // A few lit windows in the valley at night
  vec2 w = q * vec2(9., 15.);
  float lamp = step(.9, hash3(vec3(floor(w), 9.))) * smoothstep(.17, .05, length(fract(w) - .5)) * smoothstep(-.02, -.06, q.y - h2) * step(-.76, q.y);
  sky += lamp * smoothstep(.45, .9, uNight) * (1. - .75 * uFog) * vec3(1.3, .62, .2);
  float trees = max(smoothstep(.004, -.004, q.y - h3), conifers(q, .21, 1., h3 - .03));
  vec3 near = land * .42 * (.8 + .5 * noise(vec3(q * vec2(30., 16.), 1.)));
  near = mix(near, white * .8, uSnow * .72 * smoothstep(.25, .85, noise(vec3(q * vec2(13., 26.), 6.)) * .7 + noise(vec3(q * vec2(40., 70.), 8.)) * .3));
  sky = mix(sky, mix(near, uSkyLow, uFog * .3), trees);
  sky = mix(sky, uSkyLow * 1.02, uFog * clamp(.25 + .9 * clouds(q * vec2(.9, 2.) + vec2(uTime * .03, 0.)) - .25 * q.y, 0., .9));
  if (uRain > .01) sky += (falling(q, 16., 2.3, .4 * uRain) * .10 + falling(q * 1.1 + .4, 27., 2.9, .5 * uRain) * .06) * (uCloudColor + .05);
  if (uSnow > .01) sky = mix(sky, white * 1.15 + .04, flakes(q) * uSnow * .85);
  return sky;
}

// The view as it is seen through the glass. p: from the middle of the window, bar: how far from the nearest sash bar
vec3 pane(vec2 p, vec2 size, float unit, float bar) {
  vec2 q = p / size.y, look = (uEye.xy - uWindow.xy) / size.y;
  vec3 wet = uRain > .01 ? drops(q) * min(1., uRain * 3.) : vec3(0.);
  vec3 view = outside(q - look * .035 - wet.xy * .16);
  view = mix(view, uSkyLow * .9 + uCloudColor * .12, min(wet.z, 1.) * .13);
  view += min(wet.z, 1.) * smoothstep(.2, -.9, wet.y) * smoothstep(1.3, .2, length(wet.xy)) * uCloudColor * .16;
  // Snow on the ledge outside, frost in the corners
  float ledge = -1. + .035 + .06 * noise(vec3(q.x * 3., 1., 5.)) + .02 * noise(vec3(q.x * 13., 1., 5.));
  view = mix(view, uCloudColor * 1.12 * (.86 + .2 * smoothstep(0., .1, q.y + 1.)), uSnow * smoothstep(.012, -.012, q.y - ledge));
  vec2 corner = size / size.y - abs(q);
  float frost = smoothstep(.5, .0, corner.x + corner.y + .35 * (clouds(q * 5.) - .5)) * uSnow;
  view = mix(view, uCloudColor * 1.1, frost * .55);
  view *= .72 + .28 * smoothstep(0., .5 * unit, bar);
  // The flame and the fire, faintly mirrored in the glass
  float m = length((p + uWindow.xy - uFlameAt.xy) / size.y);
  view += uFlame * (.035 * exp(-m * 7.) + .16 * exp(-m * m * 900.));
  return view;
}
`;

// what: 'desk', 'wall' (without the window) or 'window' (the wall with it)
export const roomFragment = (what) => `
${LIGHT}
centroid in vec3 vAt, vNormal;
centroid in float vOpen;
${OUT}
uniform vec3 uPaint; // its colour in the room's light
uniform vec3 uPaintLit; // its colour in the flame's light
uniform float uGloss;
uniform float uRoomy, uWallAt, uTime, uFlash; // 0: a plain wall and table, 1: the room with the window
uniform vec4 uWindow; // middle, half its width and height
uniform vec3 uSkyTop, uSkyLow;
${{ desk: DESK, wall: '', window: SASH + OUTSIDE }[what]}
void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vAt);
  float turn = speckle(gl_FragCoord.xy) * TAU;
  float grain = uGloss * ((noise(vAt * vec3(.35, 9., 9.)) - .5) * .05 + (noise(vAt * vec3(1.7, 26., 26.)) - .5) * .035);
  vec3 own = uPaint * (1. + grain), ownLit = uPaintLit * (1. + grain);
  float shut = 1.; // less in the corners of the window frame
  ${what === 'window' ? `
  vec2 p = vAt.xy - uWindow.xy, size = uWindow.zw;
  float unit = size.y / 10., casing = 1.05 * unit;
  vec2 a = abs(p) - size;
  float outer = max(a.x, a.y), inner = -outer;
  float bar = toBar(p, size, unit);
  // The sill sticks out a little and is wider than the frame
  vec2 s = abs(p - vec2(0., -size.y - casing * .62)) - vec2(size.x + casing * 1.9, casing * .42);
  float sill = max(s.x, s.y);
  if (uRoomy > .001) {
    float onSill = step(sill, 0.), onFrame = max(onSill, step(outer, casing) * step(0., max(outer, -bar)));
    float edge = outer > 0. ? min(outer, casing - outer) : min(inner, -bar);
    if (onSill > .5) edge = -sill;
    shut = mix(1., .7 + .3 * smoothstep(0., .22 * unit, edge), onFrame * uRoomy);
    float beside = max(outer - casing, 0.);
    if (onFrame < .5 && outer > 0.) shut *= 1. - .34 * uRoomy * exp(-max(min(beside, max(sill, 0.)), 0.) / unit * 1.8) - .3 * uRoomy * smoothstep(1.6 * unit, 0., -s.y - casing * .84) * step(s.x, 0.) * step(p.y, -size.y - casing);
    if (onSill > .5 && s.y > -.28 * unit && p.y > -size.y - casing * .62) shut *= 1.12;
    own = mix(own * (.97 + .06 * noise(vAt * 1.4)), uFrame, onFrame * uRoomy);
    ownLit = mix(ownLit, uFrameLit, onFrame * uRoomy);
  }` : what === 'wall' ? '' : `
  if (uRoomy > .001) {
    float w = mix(1., wood(vAt), uRoomy);
    own *= w;
    ownLit *= w;
  }`}
  float lampOpen = lampReaches(vAt + n * .04, turn);
  vec3 c = own * shut * (1. + uFlash * 2.2) * (skyLight(n) * vOpen + uLamp * lampOpen * max(dot(n, uLampDir), 0.));
  c += own * uLamp * lampOpen * shine(n, v, uLampDir, .5, vec3(.05)) * uGloss;
  if (uFlame.r > .001) {
    vec3 to = uFlameAt - vAt;
    float far = length(to);
    vec3 l = to / far;
    vec3 warm = uFlame * flameReaches(vAt + n * .06, turn);
    float close = dot(to.xy, to.xy);
    warm *= uGloss > .5 ? flameFade(far) : .62 * pow(1. + close * .075, -1.35) / (1. + pow(to.z / 15., 4.)) + .05 * flameFade(far);
    c += warm * ownLit * shut * (uGloss > .5 ? max(dot(n, l), 0.) : 1.) * mix(.5, 1., vOpen);
    c += warm * shine(n, v, l, .4, vec3(.05)) * uGloss * vOpen;
  }
  if (uStove.r > .001) {
    vec3 l, warm = stoveGlow(vAt, n, l);
    float far = length(uStoveAt - vAt);
    c += (warm + uStove * .06 / (1. + far * far * uStoveReach * 2.)) * ownLit * shut * mix(.4, 1., vOpen);
    c += warm * shine(n, v, l, .42, vec3(.05)) * uGloss * vOpen;
  }
  ${what === 'window' ? `
  if (uRoomy > .001 && outer < 0. && bar > 0. && sill > 0.) {
    if (uLayer > .5) { c = vec3(0.); later = 1.; }
    else c = mix(c, pane(p, size, unit, bar), uRoomy);
  }` : what === 'wall' ? '' : `
  if (uRoomy > .001) c += uRoomy * vOpen * mirrored(vAt, n, v);`}
  paint(c);
}`;

/* The wood heater. aAt.w is what a part is made of: 0 iron, 1 the glass of the door, 2 brass, 3 stone, 4 bark, 5 to 6 a sawn end */

export const DOOR = { x: 0, y: 5.45, w: 2.1, h: 1.85 }; // the middle of the glass and half its size

export const stoveVertex = (shaded) => `
in vec4 aAt;
in vec3 aNormal;
uniform mat4 uView;
uniform vec4 uPlace; // where it stands and its size
${shaded ? 'out vec3 vAt, vNormal, vLocal;\nout float vMade;' : ''}
void main() {
  vec3 at = uPlace.xyz + aAt.xyz * uPlace.w;
  gl_Position = uView * vec4(at, 1.);
  ${shaded ? 'vAt = at;\n  vNormal = aNormal;\n  vLocal = aAt.xyz;\n  vMade = aAt.w;' : ''}
}`;

const FIRE = `
uniform float uTime, uHeat, uFlicker;
float round_(vec2 p, vec2 a, vec2 b, float r) { // a log: a line with round ends
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0., 1.)) - r;
}

vec3 fire(vec2 u) {
  float y = u.y * .5 + .5, t = uTime;
  float sway = (noise(vec3(u.x * 1.3, y * 1.6 - t * .9, t * .3)) - .5) * .5 * y;
  float x = u.x + sway;
  float f = noise(vec3(x * 2.4, y * 1.9 - t * 1.35, t * .3)) * .5 + noise(vec3(x * 5.2, y * 3.8 - t * 2.5, t * .55 + 9.)) * .32 + noise(vec3(x * 11., y * 8. - t * 4., t)) * .18;
  float shape = 1.12 - y * 1.25 - .55 * u.x * u.x;
  float heat = clamp((f * 1.25 + shape - .92) * 1.9, 0., 1.);
  float hot = heat * heat;
  vec3 c = vec3(1., .22, .02) * heat * .95 + vec3(1., .5, .1) * hot * hot * 1.6 + vec3(1., .82, .45) * pow(heat, 9.) * 2.4;
  c += vec3(.5, .1, .01) * (.35 + .3 * f) * smoothstep(1.1, .1, y); // the glow of the bed behind it
  // Logs, dark on top and glowing where they crack
  float d = min(min(round_(u, vec2(-.72, -.74), vec2(.35, -.62), .15), round_(u, vec2(-.2, -.6), vec2(.74, -.78), .15)), round_(u, vec2(-.42, -.46), vec2(.34, -.36), .13));
  float cracks = noise(vec3(u * vec2(5., 13.), 3.)) * .6 + noise(vec3(u * vec2(14., 30.), t * .15)) * .4;
  float ember = smoothstep(.5, .72, cracks + .1 * sin(t * .8 + u.x * 5.)) * (.8 + .4 * noise(vec3(u * 3., t * .6)));
  vec3 log_ = vec3(.03, .014, .008) + vec3(1., .24, .03) * ember * 1.5;
  float front = smoothstep(.01, -.02, d);
  c = mix(c, log_ + c * .12, front);
  float bed = smoothstep(-.82, -.94, u.y + .05 * noise(vec3(u.x * 9., 2., 1.)));
  c = mix(c, vec3(1., .26, .03) * (.5 + 1.5 * ember), bed * .85);
  // Sparks
  vec2 g = vec2(u.x * 7. + sway * 3., u.y * 3. - t * 1.7);
  float r = hash3(vec3(floor(g), 2.));
  c += step(.93, r) * smoothstep(.09, .02, length(fract(g) - .5 - (r - .965) * 6.)) * vec3(2., .9, .25) * smoothstep(1., -.3, u.y);
  return c * uHeat * uFlicker;
}


// u: -1 to 1 over the glass, with soot at its edges
vec3 behindGlass(vec2 u) {
  return fire(u * vec2(1.02, 1.05)) * smoothstep(1.01, .82, abs(u.x)) * smoothstep(1.01, .8, u.y) * (.55 + .45 * smoothstep(-1., -.7, u.y));
}
`;

export const stoveFragment = `
${LIGHT}
in vec3 vAt, vNormal, vLocal;
in float vMade;
${OUT}
uniform vec3 uRoom;
${FIRE}
void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vAt);
  float turn = speckle(gl_FragCoord.xy) * TAU;
  float lampOpen = lampReaches(vAt + n * .08, turn);
  vec2 door = vec2(${DOOR.x.toFixed(2)}, ${DOOR.y.toFixed(2)}), half_ = vec2(${DOOR.w.toFixed(2)}, ${DOOR.h.toFixed(2)});
  vec3 own, f0 = vec3(.05);
  float rough = .45, mirror = .03;
  if (vMade < .5) own = vec3(.03, .029, .03) * (.8 + .5 * noise(vLocal * 7.));
  else if (vMade < 1.5) { own = vec3(.012); rough = .12; mirror = .05; }
  else if (vMade < 2.5) { own = vec3(.45, .3, .12); f0 = vec3(.9, .66, .3); rough = .28; mirror = .3; }
  else if (vMade < 3.5) { own = vec3(.24, .235, .225) * (.7 + .55 * noise(vLocal * vec3(2.2, 5., 2.2))) ; rough = .7; mirror = 0.; }
  else if (vMade < 4.5) { own = vec3(.16, .095, .055) * (.45 + 1.1 * noise(vLocal * vec3(9., 9., 1.6))); rough = .8; mirror = 0.; }
  else {
    float ring = vMade - 5.;
    own = mix(vec3(.56, .37, .2), vec3(.4, .235, .11), .5 + .5 * sin(ring * 42. + 2.5 * noise(vLocal * 2.)));
    own = mix(own, vec3(.13, .08, .05), smoothstep(.86, .92, ring));
    rough = .8; mirror = 0.;
  }
  float ground = .45 + .55 * smoothstep(.2, 3., vLocal.y);
  vec3 c = own * uRoom * (1.2 * skyLight(n) * ground + uLamp * lampOpen * max(dot(n, uLampDir), 0.));
  c += uRoom * skyLight(reflect(-v, n)) * (mirror + .3 * pow(grazing(n, v), 4.) * step(vMade, 2.5));
  c += uLamp * uRoom * lampOpen * shine(n, v, uLampDir, rough, f0);
  if (uFlame.r > .001) {
    vec3 to = uFlameAt - vAt;
    float far = length(to);
    vec3 l = to / far, warm = uFlame * flameFade(far) * flameReaches(vAt + n * .1, turn);
    c += warm * (own * max(dot(n, l), 0.) + shine(n, v, l, rough, f0) * 1.4);
  }
  // The iron around the door catches the glow, and so do the stone and the logs in front of it.
  vec2 d = max(abs(vLocal.xy - door) - half_, 0.);
  if (vMade < .5 || (vMade > 1.5 && vMade < 2.5)) c += uHeat * uFlicker * vec3(1., .34, .07) * .22 * exp(-length(d) * 2.6) * smoothstep(2.3, 2.8, vLocal.z);
  else if (vMade > 2.5) {
    vec3 l, warm = stoveGlow(vAt + vec3(0., 0., .4), n, l);
    c += own * warm * 1.4;
  }
  if (vMade > .5 && vMade < 1.5) {
    if (uLayer > .5) later = -1.;
    else c += behindGlass((vLocal.xy - door) / half_);
  }
  paint(c);
}`;

/* Flat marks on the table: the dark where a holder touches it, and the ring around the chosen candle */

export const markVertex = `
in vec2 aGrid;
${INSTANCE}
out vec2 vSpot;
flat out vec4 vMark;
void main() {
  if (hidden()) { gl_Position = NOWHERE; return; }
  vSpot = (aGrid - .5) * 3.2;
  vMark = iMark;
  gl_Position = uView * vec4(iPlace.xyz + vec3(vSpot.x, .014, vSpot.y) * iMark.w, 1.);
}`;

export const contactFragment = `
in vec2 vSpot;
flat in vec4 vMark;
out vec4 outColor;
void main() {
  float r = length(vSpot);
  outColor = vec4(vec3(1. - .62 * smoothstep(1.3, .45, r) * vMark.w), 1.);
}`;

export const ringFragment = `
in vec2 vSpot;
flat in vec4 vMark;
uniform vec3 uInk;
out vec4 outColor;
void main() {
  float r = length(vSpot), e = fwidth(r);
  float w = max(.018, e * .8);
  float ring = smoothstep(w + e, w, abs(r - 1.26)) * max(vMark.x * .85, vMark.y * .45);
  outColor = vec4(uInk * ring, ring * .9);
}`;

/* Flame and smoke: flat pictures that turn towards the camera */

export const airVertex = `
in vec2 aGrid;
${INSTANCE}
uniform vec3 uRight, uUp, uBox; // width, height, how far it starts below the wick
uniform float uLean;
out vec2 vSpot;
flat out vec4 vWax;
out vec3 vAt;
flat out float vSeed;
void main() {
  float shown = iMark.w;
  float top = (iMark.z > 1.2 ? .42 + iWax.x : .42 + iWax.x - .06 * iWax.z) + .09;
  vSpot = vec2(aGrid.x * 2. - 1., aGrid.y);
  vec3 p = iPlace.xyz + vec3(0., top * shown, 0.);
  p += uRight * vSpot.x * uBox.x * .5 * shown + mix(vec3(0,1,0), uUp, uLean) * (vSpot.y * uBox.y - uBox.z) * shown;
  vAt = p;
  vWax = iWax;
  vSeed = iPlace.w;
  gl_Position = uView * vec4(p, 1.);
}`;

export const flameFragment = `
${NOISE}
in vec2 vSpot;
flat in vec4 vWax;
flat in float vSeed;
in vec3 vAt;
uniform float uTime, uSway, uSoft, uStrength;
uniform vec3 uBox;
out vec4 outColor;
void main() {
  // y runs from 0 at the foot of the flame to 1 at its tip.
  float lit = vWax.w;
  float tall = 1.8 * mix(.35, 1., lit);
  float y = (vSpot.y * uBox.y - uBox.z + .1) / tall;
  float x = vSpot.x * uBox.x * .5;
  float up = clamp(y, 0., 1.);
  x -= uSway * up * up + (noise(vec3(up * 2.4 - uTime * 2.6, vSeed * 9., uTime * .7)) - .5) * .16 * up * up;
  float w = .335 * pow(max(sin(3.14159 * pow(up, .54)), 0.), 1.1) * mix(1., .8, up) + 1e-3;
  float edge = abs(x) / w;
  float inside = step(0., y) * step(y, 1.);
  float s = .45 + uSoft;
  float body = smoothstep(1. + uSoft * .8, 1. - s, edge) * inside;
  float bright = smoothstep(.0, .3, up) * smoothstep(1.05, .62, up);
  float core = smoothstep(.82, .1, edge) * smoothstep(.1, .34, up) * smoothstep(.98, .55, up);
  vec3 c = body * mix(vec3(1., .26, .03), vec3(1., .5, .11), bright) * (.7 + 1.5 * bright);
  c += core * vec3(1., .74, .36) * 2.6;
  // The foot is clear, with a trace of blue at its edge.
  float foot = smoothstep(.3, .04, up);
  c *= 1. - .82 * foot;
  c += body * foot * smoothstep(.25, .9, edge) * vec3(.015, .05, .2);
  c *= uStrength;
  // The glow the flame leaves in the air.
  float r = length(vec2(vSpot.x * uBox.x * .5, vSpot.y * uBox.y - uBox.z - .75));
  c += vec3(1., .5, .17) * (.34 * exp(-r * 1.7) + .06 * exp(-r * .6)) * smoothstep(uBox.x * .5, uBox.x * .2, r);
  outColor = vec4(c * lit * lit * uStrength, 0.);
}`;

export const smokeFragment = `
${NOISE}
in vec2 vSpot;
flat in vec4 vWax;
flat in float vSeed;
in vec3 vAt;
uniform vec3 uInk;
uniform float uAge;
out vec4 outColor;
void main() {
  float y = vSpot.y, x = vSpot.x;
  float rise = uAge * .75;
  float curl = (noise(vec3(y * 3.4 - uAge * 1.4, vSeed * 20., uAge * .3)) - .5) * 1.3 * smoothstep(0., .9, y);
  float w = mix(.035, .26, y);
  float line = exp(-pow((x - curl) / w, 2.)) * mix(1., .35, y);
  line += .5 * exp(-pow((x - curl * .55 - .1 * y) / (w * .6), 2.)) * y;
  float seen = smoothstep(rise, rise - .5, y) * smoothstep(rise - 1.35, rise - .75, y) * smoothstep(1., .55, y) * smoothstep(2.8, 1.4, uAge);
  float a = clamp(line * seen * .34, 0., 1.);
  outColor = vec4(uInk * a, a);
}`;

/* After the picture is drawn: blur by distance, glow, and colours a screen can show */

export const screenVertex = `
in vec2 aGrid;
out vec2 vUv;
void main() { vUv = aGrid; gl_Position = vec4(aGrid * 2. - 1., 0., 1.); }`;

const BLUR = `
uniform vec3 uFocus; // distance in focus, strength, largest blur in pixels
float blurOf(float far) {
  float off = far - uFocus.x;
  off = sign(off) * max(abs(off) - .9, 0.); // a whole candle fits in the sharp part
  return clamp(off / max(far, .1) * uFocus.y, -uFocus.z, uFocus.z);
}
`;

export const shrinkFragment = `
in vec2 vUv;
uniform sampler2D uPicture;
uniform vec2 uPixel;
${BLUR}
out vec4 outColor;
void main() {
  vec4 sum = vec4(0.);
  float most = 0., low = 1e6, high = 0.;
  vec4 mid[4];
  for (int i = 0; i < 16; i++) {
    ivec2 at = ivec2(i & 3, i >> 2);
    vec4 s = textureLod(uPicture, vUv + (vec2(at) - 1.5) * uPixel, 0.);
    low = min(low, s.a);
    high = max(high, s.a);
    if (all(equal((at + 1) >> 1, ivec2(1)))) mid[(at.x - 1) + (at.y - 1) * 2] = s;
  }
  for (int i = 0; i < 4; i++) {
    vec4 s = mid[i];
    float b = blurOf(s.a), w = (abs(b) + .2) / (1. + max(s.r, max(s.g, s.b)));
    // Pixels on an outline are part candle, part wall. Leave them out, or bright wax smears into the wall.
    if (high - low > 1. && s.a < high - .04 * (high - low)) w *= .01;
    sum += vec4(s.rgb, 1.) * w;
    if (abs(b) > abs(most)) most = b;
  }
  outColor = vec4(sum.rgb / sum.a, most);
}`;

export const blurFragment = `
in vec2 vUv;
uniform sampler2D uPicture;
uniform vec2 uPixel;
uniform float uReach;
out vec4 outColor;
void main() {
  vec4 mid = textureLod(uPicture, vUv, 0.);
  vec3 sum = mid.rgb;
  float n = 1., own = abs(mid.a) * .5;
  for (int i = 0; i < 40; i++) {
    float r = sqrt((float(i) + .5) / 40.) * uReach, a = float(i) * 2.399963;
    vec4 s = textureLod(uPicture, vUv + vec2(cos(a), sin(a)) * r * uPixel, 0.);
    float b = abs(s.a) * .5;
    if (s.a > mid.a) b = min(b, own * 2.); // what is further away must not spill over what is nearer
    float m = smoothstep(r - .7, r + .7, b);
    sum += mix(sum / n, s.rgb, m);
    n += 1.;
  }
  outColor = vec4(sum / n, mid.a);
}`;

export const joinFragment = `
in vec2 vUv;
uniform sampler2D uPicture, uBlurred;
uniform vec2 uPixel;
${BLUR}
out vec4 outColor;

// The blurred picture is half the size. Between its pixels, the ones that are not blurred do not count.
vec4 softAt(vec2 uv) {
  ivec2 size = textureSize(uBlurred, 0);
  vec2 p = uv * vec2(size) - .5, f = fract(p);
  vec4 sum = vec4(0.);
  float n = 0.;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    vec4 s = texelFetch(uBlurred, clamp(ivec2(floor(p)) + o, ivec2(0), size - 1), 0);
    float w = (o.x > 0 ? f.x : 1. - f.x) * (o.y > 0 ? f.y : 1. - f.y) * (abs(s.a) + .02);
    sum += s * w;
    n += w;
  }
  return sum / max(n, 1e-5);
}

void main() {
  vec4 sharp = textureLod(uPicture, vUv, 0.);
  vec4 soft = softAt(vUv);
  // On an outline, go by the nearer side, so the edge of a sharp candle stays sharp and smooth.
  float near = sharp.a;
  for (int i = 0; i < 4; i++) near = min(near, textureLod(uPicture, vUv + vec2(ivec2(i & 1, i >> 1) * 2 - 1) * uPixel, 0.).a);
  float blur = max(abs(blurOf(near)), -soft.a * .8);
  outColor = vec4(mix(sharp.rgb, soft.rgb, smoothstep(.4, 2.2, blur)), sharp.a);
}`;

export const glowDownFragment = `
in vec2 vUv;
uniform sampler2D uPicture;
uniform vec2 uPixel;
uniform float uFirst;
out vec4 outColor;
vec3 at(float x, float y) {
  vec3 c = textureLod(uPicture, vUv + vec2(x, y) * uPixel, 0.).rgb;
  return uFirst > .5 ? min(c, vec3(40.)) : c;
}
void main() {
  vec3 c = at(0., 0.) * .125;
  c += (at(-2., 2.) + at(2., 2.) + at(-2., -2.) + at(2., -2.)) * .03125;
  c += (at(0., 2.) + at(-2., 0.) + at(2., 0.) + at(0., -2.)) * .0625;
  c += (at(-1., 1.) + at(1., 1.) + at(-1., -1.) + at(1., -1.)) * .125;
  if (uFirst > .5) c = max(c - .85, 0.); // only what is brighter than paint can be
  outColor = vec4(c, 1.);
}`;

export const glowUpFragment = `
in vec2 vUv;
uniform sampler2D uPicture;
uniform vec2 uPixel;
out vec4 outColor;
void main() {
  vec3 c = vec3(0.);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    float w = float((2 - abs(x)) * (2 - abs(y))) / 16.;
    c += textureLod(uPicture, vUv + vec2(x, y) * uPixel, 0.).rgb * w;
  }
  outColor = vec4(c, 1.);
}`;

export const finishFragment = `
${NOISE}
in vec2 vUv;
uniform sampler2D uPicture, uGlow;
uniform float uDusk, uGlowPower;
uniform vec2 uSize;
out vec4 outColor;

// Leaves ordinary colours as they are and lets only very bright ones roll off to white.
vec3 toScreen(vec3 c) {
  const float START = .76, FADE = .15;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < START) return c;
  float d = 1. - START, now = 1. - d * d / (peak + d - START);
  c *= now / peak;
  float g = 1. - 1. / (FADE * (peak - now) + 1.);
  return mix(c, vec3(now), g);
}
void main() {
  vec3 c = textureLod(uPicture, vUv, 0.).rgb + textureLod(uGlow, vUv, 0.).rgb * uGlowPower;
  vec2 q = vUv - .5;
  c *= 1. - uDusk * .55 * smoothstep(.25, .85, length(q * vec2(1.05, .9)));
  c = toScreen(max(c, 0.));
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  // A trace of grain, so dark walls fade smoothly instead of in bands.
  float g = speckle(gl_FragCoord.xy) + speckle(gl_FragCoord.yx + 37.) - 1.;
  outColor = vec4(c + g / 255., 1.);
}`;

/* While nothing in the room moves, its still parts are drawn once: without a fire, with the flame and with the heater.
   Each picture then mixes these by how bright they burn, and adds what is behind the glass. */

export const mixFragment = `
in vec2 vUv;
uniform sampler2D uDark, uWithFlame, uWithStove;
uniform float uFlamePower, uFirePower, uFlash;
out vec4 outColor;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 dark = texelFetch(uDark, at, 0).rgb;
  vec3 c = dark * (1. + uFlash * 2.2);
  if (uFlamePower > .001) c += (texelFetch(uWithFlame, at, 0).rgb - dark) * uFlamePower;
  if (uFirePower > .001) c += (texelFetch(uWithStove, at, 0).rgb - dark) * uFirePower;
  outColor = vec4(max(c, 0.), 0.);
}`;

const placed = (at) => `
in vec2 aGrid;
uniform mat4 uView;
uniform vec4 uWindow, uPlace;
uniform float uWallAt;
out vec3 vAt;
out vec2 vOn;
void main() {
  vOn = aGrid * 2. - 1.;
  vAt = ${at};
  gl_Position = uView * vec4(vAt, 1.);
}`;

export const paneVertex = placed('vec3(uWindow.xy + vOn * uWindow.zw, uWallAt)');
export const paneFragment = `
${NOISE}
in vec3 vAt;
in vec2 vOn;
uniform sampler2D uDark;
uniform vec3 uEye, uFlameAt, uFlame, uSkyTop, uSkyLow;
uniform vec4 uWindow;
uniform float uTime, uFlash;
out vec4 outColor;
${SASH}
${OUTSIDE}
void main() {
  float seen = texelFetch(uDark, ivec2(gl_FragCoord.xy), 0).a;
  if (seen < .004) discard;
  vec2 p = vOn * uWindow.zw;
  float unit = uWindow.w / 10.;
  outColor = vec4(clamp(pane(p, uWindow.zw, unit, toBar(p, uWindow.zw, unit)), 0., 60.) * min(seen, 1.), 0.);
}`;

export const doorVertex = placed(`uPlace.xyz + uPlace.w * vec3(vec2(${DOOR.x.toFixed(2)}, ${DOOR.y.toFixed(2)}) + vOn * vec2(${DOOR.w.toFixed(2)}, ${DOOR.h.toFixed(2)}), 2.57)`);
export const doorFragment = `
${NOISE}
in vec2 vOn;
uniform sampler2D uDark;
out vec4 outColor;
${FIRE}
void main() {
  float seen = -texelFetch(uDark, ivec2(gl_FragCoord.xy), 0).a;
  if (seen < .004) discard;
  outColor = vec4(clamp(behindGlass(vOn), 0., 60.) * min(seen, 1.), 0.);
}`;
