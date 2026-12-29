import { looks, type Painted } from "./pixel-scenes";

// What the painted scenes share. Lengths are in scene units, about five screen pixels on
// a laptop. x counts from the Guardian and y from the top. Each scene mixes
// free colors. The last step snaps them to the theme's own small palette.

// How strongly the brightest colors give way behind the Guardian's body. Dark
// ones hardly change, so the contrast drops and no shadow shows.
export const calm = 1.1;
const calmAt = `
float calmAt(vec2 px) {
  vec2 d = (px - body.xy) / (body.z * vec2(.45, 1.2));
  return ${calm} * dim * exp(-dot(d, d));
}`;

export const quad = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0, 1);
}`;

// One seamless noise tile, drawn once: soft clouds, ridges, billows and a
// second set of clouds.
export const noise = `#version 300 es
precision highp float;
precision highp int;
out vec4 result;
uint mixed(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u;
  v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u;
  return v.x ^ (v.x >> 16u);
}
float chance(ivec2 at, int cells, int seed) {
  at = (at % cells + cells) % cells;
  return float(mixed(uvec2(at + seed * 211)) & 65535u) / 65535.;
}
float corner(ivec2 at, vec2 f, int cells, int seed) {
  float a = chance(at, cells, seed) * 6.2832;
  return dot(vec2(cos(a), sin(a)), f);
}
float soft(vec2 p, int cells, int seed) {
  p *= float(cells);
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  vec2 e = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(
    mix(corner(i, f, cells, seed), corner(i + ivec2(1, 0), f - vec2(1, 0), cells, seed), e.x),
    mix(corner(i + ivec2(0, 1), f - vec2(0, 1), cells, seed), corner(i + 1, f - 1., cells, seed), e.x),
    e.y);
}
float puff(vec2 p, int cells, int seed) {
  p *= float(cells);
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  float near = 1.;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      ivec2 o = ivec2(x, y);
      vec2 d = vec2(o) + vec2(chance(i + o, cells, seed), chance(i + o, cells, seed + 1)) - f;
      near = min(near, dot(d, d));
    }
  return 1. - sqrt(near);
}
void main() {
  vec2 p = gl_FragCoord.xy / 512.;
  float cloud = 0., ridge = 0., billow = 0., other = 0., gain = .5;
  int cells = 4;
  for (int i = 0; i < 6; i++) {
    cloud += soft(p, cells, 1 + i) * gain;
    other += soft(p, cells, 21 + i) * gain;
    ridge += (1. - abs(soft(p, cells, 41 + i)) * 2.6) * gain;
    if (i < 5) billow += puff(p, cells * 2, 61 + i * 2) * gain;
    gain *= .52;
    cells *= 2;
  }
  result = clamp(vec4(cloud * 1.15 + .5, ridge * 1.5 - .62, billow * 1.35 - .22, other * 1.15 + .5), 0., 1.);
}`;

const shared = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
uniform vec2 size, focus, look, place;
uniform vec3 body;
uniform float unit, pixel, t, fade, phone, dim, grain;
uniform sampler2D noise, before;
uniform sampler3D colors;
out vec4 result;
// The block being drawn, counted from the top left.
vec2 block;

vec3 hex(int h) {
  return vec3(h >> 16 & 255, h >> 8 & 255, h & 255) / 255.;
}
float rnd(vec2 p) {
  vec3 a = fract(p.xyx * .1031);
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
// Reads the tile at the detail one block can show, so nothing shimmers.
vec4 tex(vec2 p, float period) {
  return textureLod(noise, p / period, max(0., log2(512. / period * unit)));
}
mat2 turn(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}
float glow(float d, float r) {
  return exp(-d * d / (r * r));
}
// Where a scene puts its main shapes. Narrow screens pull them together.
vec2 at(float x, float y) {
  return vec2(x * place.x, y + place.y);
}
// Coverage of an edge, softened over one block.
float edge(float inside) {
  return clamp(inside / unit + .5, 0., 1.);
}
vec3 bulge(vec2 d) {
  return vec3(d, sqrt(max(0., 1. - dot(d, d))));
}
// Longitude and latitude on a ball that leans and turns.
vec2 globe(vec3 n, float lean, float spin) {
  n.xy = turn(lean) * n.xy;
  return vec2(atan(n.x, n.z) + spin, asin(clamp(n.y, -1., 1.)));
}
vec3 ramp(vec3 a, vec3 b, vec3 c, vec3 d, float v) {
  v = clamp(v, 0., 1.) * 3.;
  return v < 1. ? mix(a, b, v) : v < 2. ? mix(b, c, v - 1.) : mix(c, d, v - 2.);
}
// Stars are whole blocks, so they stay crisp while the view slides.
vec3 stars(float depth, float gap, float odds, float seed, vec3 warm, vec3 cool) {
  vec2 p = floor(block - round(look * depth / unit)) + 4000.;
  vec2 g = floor(p / gap);
  float h = rnd(g + seed);
  if (h > odds) return vec3(0);
  vec2 d = abs(p - g * gap - 2. - floor(vec2(rnd(g + seed + 7.), rnd(g + seed + 13.)) * (gap - 4.)));
  float bright = rnd(g + seed + 21.);
  float beat = .62 + .38 * sin(t * (.5 + 2.2 * rnd(g + seed + 31.)) + h * 900.);
  float core = step(max(d.x, d.y), .5);
  float arms = step(.86, bright) * step(min(d.x, d.y), .5) * step(d.x + d.y, 2.5) * (.62 - .2 * (d.x + d.y));
  return mix(cool, warm, rnd(g + seed + 43.)) * max(core * (.35 + .65 * bright), arms) * beat;
}
// A turning block. x is its light from 0 to 1, y its coverage and z how close
// to an edge of its face this spot is.
vec3 solid(vec2 d, vec3 r, float yaw, float tip) {
  if (dot(d, d) > dot(r, r)) return vec3(0);
  float cy = cos(yaw), sy = sin(yaw), cx = cos(tip), sx = sin(tip);
  mat3 m = mat3(cy, 0, -sy, sx * sy, cx, sx * cy, cx * sy, -sx, cx * cy);
  vec3 o = vec3(d, -60) * m, ray = vec3(0, 0, 1) * m + 1e-4;
  vec3 n = -o / ray, k = abs(1. / ray) * r, a = n - k, b = n + k;
  float near = max(max(a.x, a.y), a.z), far = min(min(b.x, b.y), b.z);
  if (near > far) return vec3(0);
  vec3 side = -sign(ray) * step(a.yzx, a) * step(a.zxy, a);
  vec3 q = abs(o + ray * near) / r * (1. - abs(side));
  return vec3(clamp(dot(m * side, vec3(-.5, -.68, -.53)) * .8 + .22, 0., 1.), 1, max(q.x, max(q.y, q.z)));
}
${calmAt}
`;

const finish = `
void main() {
  block = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 p = (block - focus) * unit;
  ivec2 b = ivec2(block) & 3;
  int order = (((b.x ^ b.y) & 1) << 3) | ((b.y & 1) << 2) | ((b.x ^ b.y) & 2) | ((b.y & 2) >> 1);
  float dots = (float(order) + .5) / 16.;
  vec3 color = clamp(scene(p) + (dots - .5) * grain, 0., 1.);
  color = textureLod(colors, color * (31. / 32.) + .5 / 32., 0.).rgb;
  // Brightest around the Guardian, quiet behind titles and gear. Dimming comes
  // after the palette, so a color keeps its hue in the dark.
  vec2 px = block * pixel;
  float side = abs(px.x - focus.x * pixel) / (phone > .5 ? 190. : 300. * max(1., .2 * pixel / unit));
  float light = (1. - .45 * min(side * side, 1.)) * (.75 + .25 * clamp((px.y - 90.) / 130., 0., 1.));
  light = mix(1., light * (phone > .5 ? .8 : .88), dim);
  // Dim colors get a little richer, or they would look grey. Dim yellows lean to
  // red, or they would look green.
  float gone = clamp(1. - light, 0., .5);
  color = max(vec3(0), mix(vec3(dot(color, vec3(.3, .6, .1))), color, 1. + gone * .4));
  color.g *= 1. - gone * .34 * clamp((color.r - color.b) * 1.6, 0., 1.);
  color = light > 1. ? color * light : mix(hex(0x050810), color, light);
  float keep = 1. / (1. + calmAt(px) * dot(color, vec3(.3, .6, .1)));
  result = vec4(mix(hex(0x050810), color, keep), 1);
  // A new theme arrives block by block.
  if (fade < 1. && rnd(floor(block / 3.)) * .7 + dots * .3 > fade)
    result = texelFetch(before, ivec2(gl_FragCoord.xy), 0);
}`;

export const sceneShader = (theme: Painted) =>
  shared + looks[theme].paint + finish;

// Motes float in front. Each is a small sprite of whole blocks. Nothing about them is kept between frames.
export const moteVertex = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 size, focus, look, drift;
uniform float unit, pixel, t, phone, dim;
uniform int shape;
uniform vec3 body, tints[3];
flat out vec4 tint;
flat out int kind;
flat out float wide, beat;
float rnd(float n, float k) {
  vec3 a = fract(vec3(n, k, n) * vec3(.1031, .1137, .0973) + k * .017);
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
${calmAt}
void main() {
  float n = float(gl_VertexID) + 1.;
  // Few are near. Those are bigger, quicker and move more with the view.
  float near = pow(rnd(n, 5.), 5.), pace = .45 + near * 1.5;
  vec2 p = vec2(rnd(n, 1.), rnd(n, 2.)) * (size + 16.);
  p += drift * pace * t / unit + look * (2. + near * 6.) / unit;
  p.x += sin(t * (.3 + rnd(n, 7.) * .5) + n) * (1. + near * 3.) / unit;
  p.y += cos(t * (.25 + rnd(n, 8.) * .4) + n * 2.) * (1. + near * 2.) / unit;
  p = mod(p, size + 16.) - 8.;
  p = floor(p) + .5;
  float pulse = sin(t * (.7 + rnd(n, 3.) * 1.6) + rnd(n, 6.) * 6.3);
  vec2 px = p * pixel;
  float side = abs(px.x - focus.x * pixel) / (phone > .5 ? 190. : 300. * max(1., .2 * pixel / unit));
  float light = 1. - .42 * min(side * side, 1.) * dim;
  light *= mix(1., .55 + .45 * clamp((px.y - 110.) / 120., 0., 1.), dim);
  light /= 1. + calmAt(px);
  kind = shape;
  wide = near > .5 ? 5. : near > .12 ? 3. : 1.;
  beat = pulse;
  float power = (.42 + near * .5 + pulse * .22) * light;
  tint = vec4(tints[int(rnd(n, 4.) * 2.999)], clamp(power, .06, 1.));
  gl_PointSize = wide;
  gl_Position = vec4(p.x / size.x * 2. - 1., 1. - p.y / size.y * 2., 0, 1);
}`;
export const moteFragment = `#version 300 es
precision highp float;
precision highp int;
flat in vec4 tint;
flat in int kind;
flat in float wide, beat;
out vec4 result;
void main() {
  vec2 d = floor(gl_PointCoord * wide) - floor(wide * .5), a = abs(d);
  float on = 1.;
  if (wide > 1.) {
    if (kind == 0) on = min(a.x, a.y) > 0. ? (a.x + a.y < 2.5 && wide > 3. ? .22 : 0.) : 1. - (a.x + a.y) * (wide > 3. ? .3 : .55);
    else if (kind == 1) on = a.x + a.y < wide * .5 ? 1. - (a.x + a.y) * .16 : 0.;
    else if (kind == 2) {
      // A leaf seen flat, then edge on, as it tumbles.
      vec2 r = beat > .3 ? d : beat > -.3 ? vec2(d.x + d.y, d.y) : d.yx;
      on = abs(r.y) < (wide > 3. ? 1.5 : .5) && abs(r.x) < wide * .5 - abs(r.y) ? 1. - abs(r.y) * .35 + d.x * .06 : 0.;
    } else on = a.x < .5 ? 1. - max(0., -d.y) * .1 - max(0., d.y) * .36 : a.x + a.y < 1.5 ? .3 : 0.;
  }
  float power = clamp(on, 0., 1.) * tint.a;
  if (power < .04) discard;
  // Steps of light, like everything else here.
  power = ceil(power * 6.) / 6.;
  // Lights add to what is behind them. Leaves cover it.
  result = kind == 2 ? vec4(tint.rgb * max(power, .5), 1) : vec4(tint.rgb * power, 0);
}`;

// The finished picture, unchanged.
export const copy = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D whole;
out vec4 result;
void main() {
  result = texelFetch(whole, ivec2(gl_FragCoord.xy), 0);
}`;

// Chunks of the finished picture, thrown out of their places. A first pass
// leaves a dark hole where each one was. A second draws the chunk where it is
// now. Turn, size and light follow from the distance, so all three are back to
// normal just as a chunk snaps in.
export const chunkVertex = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 chunk;
uniform vec2 size;
uniform float part, hole;
flat out vec2 home, middle, spin;
flat out float away, shine;
float rnd(vec2 p) {
  vec3 a = fract(p.xyx * .1031);
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
void main() {
  float far = length(chunk.zw), luck = rnd(chunk.xy), other = rnd(chunk.xy + 41.);
  away = hole > .5 ? 0. : smoothstep(0., 1.6, far);
  float a = (luck - .5) * 3.4 * far / (1. + far * .16);
  // Some come toward the viewer, most fall back.
  float scale = mix(1., .5 + other * other * 1.1, away);
  if (hole > .5) a = 0., scale = 1.;
  home = (chunk.xy + .5) * part;
  middle = home + (hole > .5 ? vec2(0) : round(chunk.zw * part));
  home.y = size.y - home.y;
  middle.y = size.y - middle.y;
  spin = vec2(cos(a), sin(a)) / scale;
  // Faces flash as they turn past the light.
  shine = 1. + away * (.55 * sin(a * 1.7 + luck * 6.3) + .2 * (scale - .7));
  gl_PointSize = part * scale * (abs(cos(a)) + abs(sin(a))) + 1.;
  gl_Position = vec4(middle / size * 2. - 1., 0, 1);
}`;
export const chunkFragment = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 size;
uniform float part, hole;
uniform sampler2D whole;
flat in vec2 home, middle, spin;
flat in float away, shine;
out vec4 result;
void main() {
  vec2 d = gl_FragCoord.xy - middle, q = vec2(d.x * spin.x + d.y * spin.y, d.y * spin.x - d.x * spin.y);
  float half_ = part * .5;
  if (max(abs(q.x), abs(q.y)) > half_) discard;
  vec3 c = texelFetch(whole, ivec2(clamp(home + q, vec2(0), size - 1.)), 0).rgb;
  if (hole > .5) {
    result = vec4(c * .1 + vec3(.008, .01, .02), 1);
    return;
  }
  // One lit and one shaded edge make it a tile rather than a smudge.
  float bevel = step(half_ - 1., q.y) + step(q.x, 1. - half_) - step(q.y, 1. - half_) - step(half_ - 1., q.x);
  result = vec4(c * (shine + away * bevel * .16) + away * (.02 + max(0., bevel) * .025), 1);
}`;
