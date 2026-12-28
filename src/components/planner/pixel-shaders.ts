import type { Theme } from "./pixel-scenes";

// The painted scenes. Lengths are in scene units, about five screen pixels on
// a laptop. x counts from the Guardian and y from the top. Each scene mixes
// free colors. The last step snaps them to the theme's own small palette.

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
uniform float unit, pixel, t, cell, fade, phone, dim, grain;
uniform sampler2D noise, jelly, before;
uniform sampler3D colors;
out vec4 result;
// This block, and how far the jelly has pushed it.
vec2 block, pushed;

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
// Stars are whole blocks, so they stay crisp while the picture sways.
vec3 stars(float depth, float gap, float odds, float seed, vec3 warm, vec3 cool) {
  vec2 p = floor(block - round(pushed + look * depth / unit)) + 4000.;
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
`;

const finish = `
void main() {
  block = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec3 j = textureLod(jelly, block / size, 0.).xyz;
  pushed = j.xy * cell;
  vec2 p = (block - focus - pushed) * unit;
  // The picture is never quite still. It sways on its own slow beat.
  p += vec2(
    sin(p.y * .13 + t * 1.25) * .35 + sin(p.y * .047 - t * .7),
    sin(p.x * .11 - t * 1.05) * .35 + sin(p.x * .039 + t * .6));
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
  // Slopes in the jelly catch the light.
  light *= 1. - clamp(j.z, -1.6, 1.6) * .3;
  // Dim colors get a little richer, or they would look grey. Dim yellows lean to
  // red, or they would look green.
  float gone = clamp(1. - light, 0., .5);
  color = max(vec3(0), mix(vec3(dot(color, vec3(.3, .6, .1))), color, 1. + gone * .4));
  color.g *= 1. - gone * .34 * clamp((color.r - color.b) * 1.6, 0., 1.);
  result = vec4(light > 1. ? color * light : mix(hex(0x050810), color, light), 1);
  // A new theme arrives block by block.
  if (fade < 1. && rnd(floor(block / 3.)) * .7 + dots * .3 > fade)
    result = texelFetch(before, ivec2(gl_FragCoord.xy), 0);
}`;

export type Look = {
  // Color ramps from dark to bright. Each is spread over a few steps.
  palette: string[];
  paint: string;
};

export const looks: Record<Theme, Look> = {
  starfall: {
    palette: [
      "#050810 #0a1029 #131c4a #232c78 #3a3d9c #5b50bd #8a6fd8 #bf9cf0 #ead6ff",
      "#1a1038 #35194f #5d2670 #94408f #cf6ba9 #f6abc4",
      "#071326 #0d2a52 #174a86 #2b77bd #58aee0 #a0dcf5 #e8fbff",
      "#241f3c #4b4166 #857493 #bfa9b3 #ecd9c6 #fff6e2",
      "#ffd58a #fff0c4 #ffffff",
    ],
    paint: `
vec3 scene(vec2 p) {
  vec2 q = p - look * .7, flow = vec2(t * .45, t * .16);
  float w = tex(q + flow, 270.).r;
  vec2 a = q + (w - .5) * vec2(90, 70);
  float broad = tex(a * vec2(.85, 1.2) + flow * .5 + 37., 240.).r;
  float fine = tex(a + 91. - flow * .5, 105.).a;
  float dust = tex(a * .9 + 140. + flow * .3, 250.).g;
  // The nebula leans across the sky from the lower left to the upper right.
  float lane = glow(q.y - 84. + q.x * .34 + (w - .5) * 60., 46.);
  float gas = broad * .75 + fine * .4 + lane * .42 - .5;
  gas -= smoothstep(.45, .95, dust) * .3 * (1. - lane * .5);
  vec3 c = ramp(hex(0x060a18), hex(0x161f56), hex(0x4a45aa), hex(0x9a7fe0), gas * 1.15);
  float rose = smoothstep(.1, .9, gas + (fine - .5) * .5) * smoothstep(.36, .72, tex(q + vec2(150, 60), 300.).a);
  c = mix(c, ramp(hex(0x5d2670), hex(0xa8489a), hex(0xe88ab4), hex(0xffd9d0), gas * 1.1 - .1), rose * .85);
  c += hex(0x2b77bd) * smoothstep(.55, .9, tex(a + 260., 300.).b) * lane * .35;
  // Clusters of young stars light the gas around them.
  vec2 one = q - at(-66., 48.), two = q - at(68., 118.), three = q - at(-32., 126.);
  float young = glow(length(one), 15.) + glow(length(two), 17.) * .8 + glow(length(three), 13.) * .7;
  c += hex(0x5870d8) * young * .4;
  vec3 warm = hex(0xffd9a0), cool = hex(0xbcd6ff);
  float open = 1. - smoothstep(.35, .8, gas) * .6;
  c += stars(.5, 9., .3, 3., cool, hex(0x7f8fe0)) * .6 * open;
  c += stars(.9, 23., .42, 11., warm, cool) * open;
  c += stars(.7, 6., .62 * min(1., young), 29., hex(0xffffff), cool);

  // A small moon far off to the left.
  vec2 m = (p - look * 1.6 - at(-37., 92.)) / 5.5;
  if (dot(m, m) < 1.2) {
    vec3 n = bulge(m);
    float lit = dot(n, vec3(.66, -.6, .45)) + (tex(m * 14. + 20., 60.).r - .5) * .9;
    c = mix(c, ramp(hex(0x131c4a), hex(0x4b4166), hex(0xbfa9b3), hex(0xfff6e2), lit), edge((1. - length(m)) * 5.5));
  }

  // The ringed ice world.
  const float R = 25.;
  vec2 d = p - look * 2.4 - at(49., 53.);
  float far = length(d) / R;
  c += hex(0x2b77bd) * glow(max(0., far - 1.), .34) * .5;
  vec3 sun = vec3(-.66, -.5, .56);
  vec2 tilt = turn(.36) * d / R;
  float across = tilt.y * 3.6, orbit = length(vec2(tilt.x, across));
  if (far < 1.05) {
    vec3 n = bulge(d / R);
    vec2 g = globe(n, .36, t * .02);
    float warp = tex(g * vec2(18, 40), 110.).r - .5;
    float belts = tex(vec2(g.x * 5., g.y * 46. + warp * 14.), 80.).r;
    float swirl = tex(g * vec2(26, 44) + warp * 30., 75.).a;
    float lit = dot(n, sun);
    float v = lit * .82 + .1 + (belts - .5) * .55 * smoothstep(-.2, .4, lit) + (swirl - .5) * .22;
    // The ring's shadow lies across the globe as a curved, darker belt.
    float shade = length(vec2(tilt.x + .1, across + n.z * 1.45));
    v -= .34 * smoothstep(1.32, 1.4, shade) * (1. - smoothstep(1.95, 2.05, shade)) * smoothstep(0., .3, lit);
    v += pow(1. - n.z, 3.) * smoothstep(-.1, .5, lit) * .5;
    vec3 ice = ramp(hex(0x071326), hex(0x174a86), hex(0x58aee0), hex(0xf2fdff), v);
    c = mix(c, ice, edge((1. - far) * R));
  }
  if (orbit > 1.28 && orbit < 2.3 && (across > 0. || far > 1.)) {
    float around = atan(across, tilt.x) - t * .05 / orbit;
    float bands = tex(vec2(orbit * 60., 9.), 90.).r;
    float rocks = tex(vec2(orbit * 90., around * 34.), 60.).b;
    float body = smoothstep(1.28, 1.36, orbit) * (1. - smoothstep(2.16, 2.3, orbit));
    body *= 1. - .85 * (1. - smoothstep(0., .028, abs(orbit - 1.86) - .02));
    body *= .35 + bands * .9;
    // The globe throws its shadow across the far side of the ring.
    vec2 spot = vec2(tilt.x, across), ray = vec2(.8, -.6);
    float hidden = (1. - smoothstep(.86, 1.06, abs(spot.x * ray.y - spot.y * ray.x))) * smoothstep(.2, .9, dot(spot, ray));
    float v = bands * .55 + rocks * .5 + .12 - hidden * .95;
    vec3 ring = ramp(hex(0x241f3c), hex(0x857493), hex(0xecd9c6), hex(0xfff6e2), v);
    c = mix(c, ring, clamp(body * (.55 + rocks * .75), 0., 1.));
  }

  // Now and then a shower of meteors.
  for (float i = 0.; i < 4.; i++) {
    float beat = t * .16 + i * .055 + floor(i / 3.) * .4, turnNo = floor(beat), s = fract(beat) * 5.;
    if (s > 1.) continue;
    vec2 from = at(-90. + 170. * rnd(vec2(turnNo, i)), 26. + 40. * rnd(vec2(i, turnNo + 5.)));
    vec2 way = vec2(-.86, .5), r = p - from - way * s * 95.;
    float along = -dot(r, way), off = abs(dot(r, way.yx * vec2(1, -1)));
    if (along > 0. && along < 26. && off < unit * .75)
      c = mix(c, along < 3. ? hex(0xffffff) : hex(0xbcd6ff), (1. - along / 26.) * sin(s * 3.14));
  }
  return c;
}`,
  },

  "last-city": {
    palette: [
      "#050810 #130f2c #261a47 #45265f #743665 #a94c62 #d86f59 #f29c5e #ffc97d #ffeab8",
      "#1d1a36 #3a3252 #655670 #978089 #c7ab9f #ead2b8 #fbecd6 #fffdf4",
      "#0f2a44 #226685 #58b8c6 #b5f1ec",
      "#331c3d #5c2d50 #8d4759 #c06d62",
    ],
    paint: `
// Banks of cloud. x is coverage and y is how much sun they catch.
vec2 bank(vec2 p, float top, float period, float drift, float seed) {
  p.x += t * drift;
  float swell = tex(vec2(p.x, seed * 31.), period * 2.6).r - .5;
  float puffs = tex(p * vec2(.8, 1.25) + seed * 47., period).b;
  float wisps = tex(p + seed * 13. + puffs * 9., period * .42).b;
  float body = p.y - top - swell * 46. + (puffs - .5) * 34. + (wisps - .5) * 11.;
  float lean = puffs - tex((p + vec2(3.4, -3.6)) * vec2(.8, 1.25) + seed * 47., period).b;
  float curl = wisps - tex(p + vec2(1.4, -1.5) + seed * 13. + puffs * 9., period * .42).b;
  return vec2(clamp(body / 3., 0., 1.), .5 + lean * 2.4 + curl * 1.1 - clamp(body / 70., 0., .5));
}
vec3 scene(vec2 p) {
  vec2 q = p - look * .5;
  float haze = tex(q * vec2(.5, 1.5) + vec2(t * .5, 0), 210.).r;
  float low = clamp((q.y - 18. + (haze - .5) * 44.) / 118., 0., 1.);
  vec3 c = ramp(hex(0x130f2c), hex(0x45265f), hex(0xa94c62), hex(0xf29c5e), low);
  float veil = smoothstep(.5, .85, tex(q * vec2(.45, 1.7) + vec2(t * .8, 40), 160.).a);
  c = mix(c, ramp(hex(0x45265f), hex(0xa94c62), hex(0xf29c5e), hex(0xffeab8), low + .12), veil * .5);
  c += stars(.4, 15., .3, 5., hex(0xffeab8), hex(0xc7ab9f)) * (1. - smoothstep(.1, .5, low)) * .8;

  const float R = 41.;
  vec2 home = at(-37., 61.), d = p - look * 1.6 - home;
  c += hex(0xf29c5e) * glow(max(0., length(d) - R), 17.) * .32;
  vec2 back = bank(p - look * 1.1, 98., 130., .9, 1.);
  c = mix(c, ramp(hex(0x45265f), hex(0x8d4759), hex(0xd86f59), hex(0xffc97d), back.y), back.x * .85);

  // The Traveler, whole above and torn open below.
  float far = length(d);
  if (far < R + 1.) {
    vec3 n = bulge(d / R);
    float lit = dot(n, vec3(-.52, -.62, .58));
    // Broad plates of many sizes, told apart by tone alone.
    vec2 g = globe(n, -.22, .35) / .32;
    vec2 plate = vec2(g.x + floor(g.y) * .37, g.y), small = plate * vec2(2, 3) + floor(plate.y) * .5;
    float tone = rnd(floor(plate) + 90.), inlay = rnd(floor(small) + 50.);
    vec2 rim = abs(fract(plate) - .5);
    float worn = tex(d + 70., 74.).r - .5, soot = tex(d * 1.2 + 20., 90.).b;
    float v = lit * .74 + .2 + (tone - .5) * .1 + (inlay > .7 ? -.07 : inlay < .16 ? .06 : 0.);
    v += smoothstep(.36, .5, max(rim.x, rim.y)) * -.05 + worn * .24 - smoothstep(.5, .8, soot) * .1;
    v += pow(1. - n.z, 2.5) * smoothstep(-.2, .5, lit) * .25;
    vec3 shell = ramp(hex(0x3a3252), hex(0x978089), hex(0xead2b8), hex(0xfffdf4), v);
    shell = mix(shell, hex(0xd86f59), smoothstep(.1, .9, n.y) * .28);
    // The wound: jagged bites around the south, deep and lit from inside.
    vec2 w = d - vec2(3, 25);
    float torn = length(w * vec2(.82, 1)) + (tex(d + 12., 58.).r - .5) * 27. + (tex(d + 40., 23.).b - .5) * 7.;
    float gap = edge(19. - torn);
    float ember = tex(d * 1.3 + vec2(0, t * .7), 40.).r;
    vec3 core = ramp(hex(0x130f2c), hex(0x226685), hex(0x58b8c6), hex(0xf4fff6), (19. - torn) / 21. + (ember - .5) * .8);
    float ribs = tex(d + 31., 34.).b;
    core = mix(core, hex(0x1d1a36), smoothstep(.55, .75, ribs) * .7);
    shell = mix(shell, hex(0xfffdf4), (1. - smoothstep(0., 4., torn - 19.)) * .5);
    c = mix(c, mix(shell, core, gap), edge(R - far));
  }
  // Pieces that never fell.
  vec2 under = d - vec2(2, 47);
  c += hex(0x58b8c6) * glow(length(under * vec2(.8, 1.2)), 17.) * .35;
  for (float i = 0.; i < 11.; i++) {
    float a = rnd(vec2(i, 3)), b = rnd(vec2(i, 9)), s = rnd(vec2(i, 14));
    vec2 spot = vec2((fract(a + i * .31) - .5) * 44., -9. + b * 24.);
    spot.y += sin(t * (.25 + s * .3) + i * 2.) * 1.3;
    vec3 box = solid(under - spot, vec3(1. + s * 3.6, .9 + b * 2.2, 1. + a * 2.), t * .05 * (s - .5) + i, .5 + i * .7);
    if (box.y > 0.) {
      vec3 stone = ramp(hex(0x3a3252), hex(0x978089), hex(0xead2b8), hex(0xfffdf4), box.x * 1.1);
      c = mix(stone, hex(0xb5f1ec), (1. - smoothstep(2., 16., length(spot))) * (1. - box.x) * .6);
    }
  }

  vec2 mid = bank(p - look * 2.6, 130., 124., 1.7, 2.);
  c = mix(c, ramp(hex(0x331c3d), hex(0xa94c62), hex(0xf29c5e), hex(0xffeab8), mid.y * .9), mid.x);
  vec2 front = bank(p - look * 4.2, 156., 170., 2.9, 3.);
  c = mix(c, ramp(hex(0x130f2c), hex(0x45265f), hex(0x8d4759), hex(0xf29c5e), front.y * .8 - .08), front.x);
  return c;
}`,
  },

  europa: {
    palette: [
      "#050810 #08182b #0e2c49 #17496b #246d8c #3f9aae #74c8cd #b9efe6",
      "#04211f #0a463f #11786a #2bb396 #7ce8c0 #dcfff0",
      "#101a33 #25365a #46597f #7486a5 #a9b8cb #dbe6ee #ffffff",
      "#2a1d2c #5a3a40 #94665a #c99b7e #ecd0ae #fff0d8",
    ],
    paint: `
vec3 scene(vec2 p) {
  vec2 q = p - look * .4;
  float haze = tex(q * vec2(.6, 1.2) + vec2(t * .4, 0), 240.).r;
  vec3 c = ramp(hex(0x060c1a), hex(0x0b2038), hex(0x17496b), hex(0x3f9aae), (q.y - 30.) / 230. + (haze - .5) * .55);
  c += stars(.4, 13., .4, 2., hex(0xffffff), hex(0x74c8cd)) * .8;

  // Curtains of aurora hang across the sky.
  for (float i = 0.; i < 2.; i++) {
    vec2 a = p - look * (.6 + i * .3);
    float bend = tex(vec2(a.x * .5 + t * (.7 - i * 1.1), a.y * .16 + i * 80.), 170.).r - .5;
    float x = a.x + bend * 92. + a.y * (.16 - i * .3);
    float fold = tex(vec2(x * .5 + i * 57., t * .5), 150.).r;
    float rays = tex(vec2(x * 1.9 - t, a.y * .12 + i * 9.), 96.).r;
    float hem = 108. + i * 22. + bend * 58., up = hem - a.y;
    float fall = smoothstep(-3., 7., up) * exp(-max(0., up) / (30. + rays * 34.));
    float v = smoothstep(.42, .7, fold) * fall * (.3 + rays * 1.1);
    c = mix(c, ramp(hex(0x0a463f), hex(0x11786a), hex(0x2bb396), hex(0xa8f2d4), v), clamp(v * 1.2, 0., .85));
  }

  // The gas giant fills the right of the sky.
  const float G = 60.;
  vec2 d = p - look * 1. - at(64., 70.);
  float far = length(d);
  c += hex(0x246d8c) * glow(max(0., far - G), 10.) * .35;
  if (far < G + 1.) {
    vec3 n = bulge(d / G);
    vec2 g = globe(n, -.24, 0.) * 40.;
    vec2 eye = (g - vec2(-23.5, -12.5)) / vec2(9.5, 5.);
    float storm = length(eye), pull = glow(storm, 1.5);
    float flow = tex(vec2(g.x * .5 + t * .5, g.y * 1.1), 90.).r - .5;
    float curls = tex(vec2(g.x * .8 + t * .9 + flow * 24., g.y * 1.8 + flow * 26.), 74.).a - .5;
    float y = g.y + flow * 9. * (1. - pull) + curls * 5. - eye.y * pull * 4.;
    float belts = tex(vec2(3., y * 1.15), 96.).r;
    float thin = tex(vec2(60. + g.x * .04, y * 2.1), 70.).a;
    float v = .5 + (belts - .5) * 1.5 + (thin - .5) * .55 + curls * .25;
    // The storm winds inward.
    float wind = sin(atan(eye.y, eye.x) * 2. + storm * 7. - t * .6 + curls * 5.);
    v = mix(v, .72 + wind * .2 - (1. - smoothstep(0., .55, storm)) * .45, (1. - smoothstep(.85, 1.15, storm)));
    v -= (1. - smoothstep(0., .28, abs(storm - 1.16))) * .28;
    float lit = clamp(dot(n, vec3(-.62, -.42, .66)) * 1.25 + .06, 0., 1.);
    vec3 gas = ramp(hex(0x5a3a40), hex(0x94665a), hex(0xd8b08e), hex(0xfff0d8), v);
    gas = mix(gas, hex(0x46597f), smoothstep(14., 40., abs(g.y + flow * 9.)) * .28);
    c = mix(c, mix(hex(0x070d1c), gas, lit) + hex(0x3f9aae) * pow(1. - n.z, 4.) * lit * .5, edge(G - far));
  }

  // The ice moon, cracked and cratered.
  const float M = 23.;
  d = p - look * 2.6 - at(-43., 57.);
  far = length(d);
  c += hex(0x246d8c) * glow(max(0., far - M), 7.) * .5;
  if (far < M + 1.) {
    vec3 n = bulge(d / M);
    vec2 g = globe(n, .3, t * .012) * 24.;
    float warp = tex(g, 60.).r - .5;
    // Ridges give the fractures. They are tones in the crust, never lines.
    float crack = smoothstep(.62, .95, tex(g * vec2(1, .8) + warp * 16., 66.).g);
    float rust = smoothstep(.4, .8, tex(g + 30. + warp * 20., 74.).a);
    float relief = tex(g + 11., 34.).r - tex(g + vec2(12.1, 12.), 34.).r;
    float v = dot(n, vec3(.55, -.56, .62)) * .8 + .16 + relief * 1.3 + warp * .25 - crack * .22;
    for (float i = 0.; i < 7.; i++) {
      vec2 k = g - (vec2(rnd(vec2(i, 1)), rnd(vec2(i, 2))) - .5) * vec2(52, 44);
      float r = 1.6 + 3.4 * rnd(vec2(i, 5)), e = length(k) / r;
      if (e < 1.5) {
        v += dot(k / r, vec2(-.5, .55)) * .55 * (1. - smoothstep(.7, 1.02, e));
        v += dot(k / r, vec2(.5, -.55)) * .4 * smoothstep(.9, 1.05, e) * (1. - smoothstep(1.1, 1.5, e));
      }
    }
    v += pow(1. - n.z, 3.) * .25;
    vec3 ice = ramp(hex(0x101a33), hex(0x46597f), hex(0xa9b8cb), hex(0xffffff), v);
    ice = mix(ice, ramp(hex(0x2a1d2c), hex(0x5a3a40), hex(0xc99b7e), hex(0xfff0d8), v), crack * .7 + rust * .22);
    c = mix(c, ice, edge(M - far));
  }

  // Snow blown past in long, soft drifts.
  vec2 s = p - look * 4.;
  s = turn(-.14) * s;
  float gust = tex(vec2(s.x * .3 - t * 6., s.y * 1.1), 130.).r;
  float powder = tex(vec2(s.x * .55 - t * 11., s.y * 1.7 + gust * 14.), 82.).a;
  float drift = smoothstep(.56, 1.05, gust * .55 + powder * .5 + smoothstep(100., 190., s.y) * .34);
  return mix(c, mix(hex(0x3f9aae), hex(0xdbe6ee), drift), drift * .6);
}`,
  },

  "dreaming-city": {
    palette: [
      "#050810 #100b2b #21154c #3b2373 #623899 #9356b8 #c57fce #eab2de #ffe3f0",
      "#06192f #0c3558 #145f85 #1f95ab #51ccc8 #a3f4e0 #f0fff8",
      "#171d48 #2c3a7c #4e66b3 #86a3dd #c6dafa",
      "#fff3cf #ffffff",
    ],
    paint: `
// A tall cut stone: x is its light and y its coverage.
vec2 shard(vec2 d, float w, float h, float lean, float spin) {
  d = turn(lean) * d;
  float tip = d.y < 0. ? h : h * .62;
  float inside = 1. - abs(d.x) / w - abs(d.y) / tip;
  if (inside < 0.) return vec2(0);
  // The ridge slides across as the stone turns.
  float ridge = sin(spin) * .55 * (1. - abs(d.y) / tip), x = d.x / w;
  float light = x < ridge ? .78 : .3;
  float second = cos(spin * 1.3) * .8 * (1. - abs(d.y) / tip);
  if (x > second) light += x < ridge ? .18 : -.14;
  light += d.y < 0. ? .08 : -.1;
  return vec2(light + (1. - smoothstep(0., .16, inside)) * .18, 1);
}
vec3 scene(vec2 p) {
  vec2 q = p - look * .5;
  float w = tex(q + vec2(t * .5, -t * .2), 250.).r;
  vec2 a = q + (w - .5) * 80.;
  float mist = tex(a * vec2(.8, 1.1) + vec2(-t * .4, t * .3), 230.).a;
  float fine = tex(a + 77. + t * .3, 88.).r;
  float fold = tex(a * vec2(.7, 1.) + 20., 260.).g;
  float v = mist * .85 + fine * .3 + fold * .2 - .42 + smoothstep(90., 185., q.y) * .2;
  vec3 c = ramp(hex(0x0a0820), hex(0x2a1a5c), hex(0x7a47a8), hex(0xe0a4d8), v);
  c += stars(.4, 11., .34, 8., hex(0xffe3f0), hex(0x86a3dd)) * (1. - v) * 1.1;
  c += stars(.8, 29., .5, 18., hex(0xffffff), hex(0xa3f4e0)) * (1. - v * .7);

  // Far stones drift behind the portal.
  for (float i = 0.; i < 6.; i++) {
    float a = rnd(vec2(i, 21)), b = rnd(vec2(i, 25)), s = rnd(vec2(i, 29));
    vec2 spot = at((i - 2.5) * 38. + a * 16., 46. + b * 84. + sin(t * .3 + i) * 2.);
    vec2 k = shard(p - look * 1.2 - spot, 1.8 + s * 1.6, 5. + s * 6., (a - .5) * .9, t * .15 + i * 2.);
    c = mix(c, ramp(hex(0x21154c), hex(0x3b2373), hex(0x4e66b3), hex(0x86a3dd), k.x), k.y * .8);
  }

  // The ley portal, a ring of light around a turning well.
  vec2 d = p - look * 1.9 - at(0., 76.);
  float far = length(d), around = atan(d.y, d.x);
  const float R = 43.;
  float ragged = (tex(d + vec2(t, 0), 90.).r - .5) * 4.;
  c += hex(0x2f7fc0) * glow(max(0., far - R - 2.), 15.) * .36;
  if (far < R + 9.) {
    float deep = far / R;
    // Arms wind inward. Two copies cross fade so the turn never stretches.
    float well = 0.;
    for (float i = 0.; i < 2.; i++) {
      float s = fract(t * .035 + i * .5);
      vec2 r = turn((1.4 - deep) * 3.6 + s * 1.6 + i * 1.7) * d;
      well += tex(r * (1.1 + s * .4) + i * 60. , 92.).r * (1. - abs(s * 2. - 1.));
    }
    float arms = sin(around * 3. + log(deep + .06) * 5.5 - t * .55 + (well - .5) * 6.);
    float u = well * .9 + arms * .17 + smoothstep(.35, 1., deep) * .34 - .3 - glow(deep, .42) * .22;
    vec3 inner = ramp(hex(0x06102a), hex(0x145f85), hex(0x51ccc8), hex(0xf0fff8), u);
    inner = mix(inner, ramp(hex(0x100b2b), hex(0x3b2373), hex(0xc57fce), hex(0xffe3f0), u * 1.1), smoothstep(.36, .74, tex(d + 33. - t * .4, 150.).a) * .8);
    c = mix(c, inner, edge(R - far + ragged * .3));
    // The rim is made of knots of light rather than one even stroke.
    float knots = tex(vec2(around * 26. - t * 1.6, far * .9), 82.).b;
    float strand = far - R + sin(around * 4. + t * .5) * .5 + ragged * .55;
    float rim = glow(strand, 2.1 + knots * 1.8) * (.55 + knots * .8);
    float halo = glow(strand + 2.5 + sin(around * 3. - t * .4) * 2., 1.1) * .7;
    c = mix(c, ramp(hex(0x145f85), hex(0x1f95ab), hex(0xa3f4e0), hex(0xffffff), rim * 1.05), clamp(rim * 1.3, 0., 1.));
    c = mix(c, hex(0xeab2de), clamp(halo * knots * 1.2, 0., .8));
  }

  // Near stones, large and clear, lit by the portal.
  for (float i = 0.; i < 7.; i++) {
    float a = rnd(vec2(i, 41)), b = rnd(vec2(i, 47)), s = rnd(vec2(i, 53));
    float side = i < 4. ? -1. : 1., n = i < 4. ? i : i - 4.;
    vec2 spot = at(side * (54. + n * 13. + a * 5.), (n < 1. ? 50. : 40. + b * 22.) + (n > 1.5 ? 96. : 0.) + sin(t * .4 + i * 1.7) * 2.2);
    vec2 k = p - look * 3.4 - spot;
    float h = 9. + s * 9.;
    c += hex(0x145f85) * glow(length(k), h) * .3;
    vec2 e = shard(k, 2.8 + s * 2.4, h, side * (.18 + a * .3) + sin(t * .2 + i) * .08, t * .22 * side + i);
    vec3 stone = ramp(hex(0x171d48), hex(0x4e66b3), hex(0x86d6e0), hex(0xf0fff8), e.x + (tex(k + i * 9., 30.).r - .5) * .3);
    c = mix(c, stone, e.y);
  }
  float low = smoothstep(.4, 1.15, tex((p - look * 4.5) * vec2(.6, 1.2) + vec2(t * 1.6, 90), 200.).b * .7 + tex(p * vec2(.7, 1.) - t, 110.).r * .4 + smoothstep(110., 190., p.y) * .4 - .12);
  return mix(c, ramp(hex(0x3b2373), hex(0x623899), hex(0xa860b8), hex(0xffd0e8), low), low * .72);
}`,
  },

  nessus: {
    palette: [
      "#050810 #061a20 #0a3036 #115052 #1c7a74 #35a693 #72cfb2 #bdefd0 #f4fff0",
      "#21080f #4a1020 #7e1d2e #b9333a #e65f4c #ff9a72 #ffd3a6",
      "#1c2b33 #3b555c #82aaa2",
      "#3c2c14 #7d5b26 #c79a45 #f3d58a",
    ],
    paint: `
vec3 scene(vec2 p) {
  vec2 q = p - look * .5;
  float w = tex(q + vec2(t * .5, 0), 260.).r;
  vec2 a = q + (w - .5) * 76.;
  float haze = tex(a * vec2(.8, 1.) + vec2(t * .3, -t * .1), 230.).a;
  float fine = tex(a + 40., 96.).r;
  float puffs = tex(a * .9 + vec2(t * .4, 70), 150.).b;
  float shaft = tex(vec2(q.x * .8 + q.y * .45 + t * .4, 11.), 150.).r;
  float v = haze * .7 + fine * .22 + puffs * .28 + (shaft - .5) * .4 - .43;
  vec3 c = ramp(hex(0x061a20), hex(0x115052), hex(0x35a693), hex(0xbdefd0), v);
  c += stars(.4, 17., .3, 4., hex(0xf4fff0), hex(0x72cfb2)) * (1. - smoothstep(.2, .5, v));

  // The red planetoid, with a broken companion.
  const float R = 22.;
  vec2 d = p - look * 1.4 - at(51., 55.);
  float far = length(d);
  c += hex(0x1c7a74) * glow(max(0., far - R), 6.) * .4;
  if (far < R + 1.) {
    vec3 n = bulge(d / R);
    vec2 g = globe(n, .3, t * .015) * 23.;
    float warp = tex(g, 70.).r - .5;
    float land = tex(g + warp * 22., 62.).a;
    float relief = tex(g * .9, 56.).b - tex(g * .9 + 1., 56.).b;
    float lit = dot(n, vec3(-.6, -.55, .58));
    float s = lit * .82 + .12 + relief * 1.5 * smoothstep(-.1, .4, lit) + (land - .5) * .4;
    vec3 rock = ramp(hex(0x21080f), hex(0x7e1d2e), hex(0xe65f4c), hex(0xffd3a6), s);
    // Vex light has pooled in the low ground and still glows at night.
    float pool = (1. - smoothstep(.24, .36, land));
    rock = mix(rock, ramp(hex(0x1c7a74), hex(0x72cfb2), hex(0xbdefd0), hex(0xf4fff0), lit + .5), pool);
    rock += hex(0x35a693) * pow(1. - n.z, 3.) * smoothstep(-.3, .3, lit) * .6;
    c = mix(c, rock, edge(R - far));
  }

  // Milk white Vex light, welling up from below in slow lobes.
  vec2 m = p - look * 2.2;
  float swell = tex(m * vec2(.6, .9) + vec2(t * .8, t * .5), 180.).r;
  float curl = tex(m + (swell - .5) * 60. + vec2(0, t * .9), 104.).a;
  float milk = (m.y - 146.) / 46. + (swell - .5) * 2.1 + (curl - .5) * 1.1;
  milk = max(milk, 1. - length((m - at(-36., 118.)) * vec2(.9, 1.)) / 24. + (curl - .5) * 1.5);
  c += hex(0x35a693) * smoothstep(-.9, .2, milk) * .22;
  float sheen = curl - tex(m + (swell - .5) * 60. + vec2(2, t * .9 + 2.5), 104.).a;
  c = mix(c, ramp(hex(0x1c7a74), hex(0x72cfb2), hex(0xd4f7dd), hex(0xf4fff0), .26 + milk * .26 + sheen * 3.2), smoothstep(0., .14, milk) * .92);

  // Cubes turn at three depths. The nearest are the sharpest.
  for (float i = 0.; i < 13.; i++) {
    float a = rnd(vec2(i, 61)), b = rnd(vec2(i, 67)), s = rnd(vec2(i, 71));
    float depth = floor(i / 5.), side = mod(i, 2.) < 1. ? -1. : 1.;
    float r = depth < 1. ? 1.3 + s * 1.4 : depth < 2. ? 2.6 + s * 1.6 : 4.2 + s * 2.6;
    vec2 spot = at(side * (24. + a * 78.), 40. + b * 104.);
    if (i > 11.) spot = at(-62., 49.);
    else if (i > 10.) spot = at(36., 104.);
    else if (i > 9.) spot = at(-33., 80.);
    spot += vec2(sin(t * .13 + i) * 2., sin(t * .21 + i * 2.) * 3.);
    vec2 k = p - look * (1. + depth * 1.6) - spot;
    vec3 e = solid(k, vec3(r), t * (.12 + s * .16) * side + i, .6 + sin(t * .1 + i) * .3);
    if (e.y > 0.) {
      vec3 metal = i > 8. || s > .55
        ? ramp(hex(0x3c2c14), hex(0x7d5b26), hex(0xc79a45), hex(0xf3d58a), e.x)
        : ramp(hex(0x1c2b33), hex(0x3b555c), hex(0x82aaa2), hex(0xbdefd0), e.x);
      // A raised rim, a sunken panel and a lit eye on every face.
      metal *= e.z > .84 ? 1.14 : e.z < .56 && e.z > .3 ? .8 : 1.;
      float eye = (1. - smoothstep(.1, .34, e.z)) * (.65 + .35 * sin(t * .8 + i * 3.));
      metal = mix(metal, i > 8. ? hex(0xff9a72) : hex(0xbdefd0), eye * step(.5, depth));
      c = mix(c, metal, .55 + depth * .225);
    }
  }
  float mist = smoothstep(.5, .95, tex((p - look * 4.) * vec2(.5, 1.1) + vec2(t * 2., 30), 190.).a + smoothstep(120., 190., p.y) * .25);
  return mix(c, hex(0x72cfb2), mist * .3);
}`,
  },

  "blue-hour": {
    palette: [
      "#050810 #07142a #0c2445 #143b63 #215a80 #3b8099 #6fa9b2 #aed0c8 #e6eed8",
      "#2a2440 #54405c #8d6470 #c98f7c #f0bf90 #ffe4b4 #fffbea",
      "#0a1730 #1b3355 #3d5f80 #7f9fb0",
    ],
    paint: `
// Long evening clouds. x is coverage and y is their light.
vec2 evening(vec2 p, float level, float thick, float drift, float seed, vec2 sun) {
  p.x += t * drift;
  float bend = tex(vec2(p.x * .35, seed * 40.), 190.).r - .5;
  float y = p.y - level - bend * 50.;
  float body = tex(vec2(p.x * .42, y * 1.25) + seed * 60., 130.).r;
  float torn = tex(vec2(p.x * .8 + body * 20., y * 1.9) + seed * 24., 84.).a;
  float cover = body * .7 + torn * .42 - abs(y) / thick;
  float above = tex(vec2(p.x * .42, (y - 3.) * 1.25) + seed * 60., 130.).r;
  float near = glow(length(p - vec2(t * drift, 0) - sun), 74.);
  return vec2(smoothstep(.18, .42, cover), .3 + (body - above) * 2.4 + (torn - .5) * .45 + near * .55);
}
vec3 scene(vec2 p) {
  vec2 q = p - look * .4;
  vec2 sun = at(32., 53.), s = p - look * 1. - sun;
  float haze = tex(q * vec2(.5, 1.3) + vec2(t * .35, 0), 230.).r;
  float v = (q.y - 10.) / 230. + (haze - .5) * .5;
  float bright = length(s);
  vec3 c = ramp(hex(0x07142a), hex(0x0f2d52), hex(0x215a80), hex(0x6fa9b2), v + glow(bright, 95.) * .28);
  c += stars(.3, 12., .34, 6., hex(0xffe4b4), hex(0xaed0c8)) * (1. - glow(bright, 70.)) * .9;

  // The corona, uneven and slowly turning.
  float around = atan(s.y, s.x);
  float rays = tex(vec2(around * 31., t * .25), 97.4).r * .6 + tex(vec2(around * 62., 40. - t * .2), 97.4).a * .4;
  float crown = exp(-bright / (7. + rays * 30.)) * (.42 + rays);
  c = mix(c, ramp(hex(0x54405c), hex(0xc98f7c), hex(0xffe4b4), hex(0xfffbea), crown * 1.5), clamp(crown * 1.5, 0., 1.));

  // Far clouds pass behind the planet.
  vec2 e = evening(p - look * .8, 62., 34., .8, 1., sun);
  c = mix(c, ramp(hex(0x0c2445), hex(0x3b8099), hex(0xf0bf90), hex(0xfffbea), e.y), e.x * .55);

  // A dark world, its edge on fire where the sun has just cleared it.
  const float R = 39.;
  vec2 d = p - look * 2. - at(60., 83.);
  float far = length(d);
  vec2 way = normalize(sun - at(60., 83.));
  float toward = dot(d / max(far, .1), way);
  c += hex(0x3b8099) * glow(max(0., far - R), 6.) * (.25 + max(0., toward) * .8);
  if (far < R + 1.) {
    vec3 n = bulge(d / R);
    vec2 g = globe(n, .5, t * .015) * 38.;
    float warp = tex(g, 110.).r - .5;
    float belts = tex(vec2(g.x * .35, g.y * 1.5) + warp * 26., 84.).a;
    float seas = tex(g + warp * 30. + 50., 78.).r;
    float lit = dot(n, normalize(vec3(way, -.62)));
    float day = smoothstep(-.04, .6, lit);
    float s2 = day * 1.1 + (belts - .5) * .5 * smoothstep(-.3, .4, lit) + (seas - .5) * .2 * smoothstep(-.6, .3, lit);
    vec3 world = ramp(hex(0x07101f), hex(0x1b3355), hex(0x7f9fb0), hex(0xffe4b4), s2 + .06);
    // Earthlight keeps the night side readable.
    world += hex(0x143b63) * smoothstep(.4, .75, belts) * .28;
    float air = pow(1. - n.z, 3.2) * smoothstep(-.35, .8, toward);
    world = mix(world, ramp(hex(0x215a80), hex(0x6fa9b2), hex(0xffe4b4), hex(0xfffbea), air * 1.3), clamp(air * 1.5, 0., 1.));
    c = mix(c, world, edge(R - far));
  }
  // The sun spills over the edge.
  c = mix(c, hex(0xfffbea), clamp(glow(bright, 4.4) * 1.7, 0., 1.));
  c += hex(0xf0bf90) * glow(bright, 17.) * .42;
  c += hex(0xffe4b4) * exp(-abs(s.y) * .8) * exp(-abs(s.x) / 30.) * .45;
  // Square ghosts of the lens, on a line through the middle.
  vec2 axis = at(-6., 92.) - sun;
  for (float i = 0.; i < 6.; i++) {
    vec2 k = abs(s - axis * (.42 + i * .33 + .06 * sin(i * 5.)));
    float r = 1.6 + mod(i * 2.7, 4.6), box = max(k.x, k.y);
    float fill = box < r ? (box > r - 1. ? .26 : .13) : 0.;
    c += mix(hex(0xf0bf90), hex(0x6fa9b2), mod(i, 2.)) * fill;
  }

  e = evening(p - look * 2.8, 116., 40., 1.5, 2., sun);
  c = mix(c, ramp(hex(0x0c2445), hex(0x215a80), hex(0x8fb4b4), hex(0xffe4b4), e.y), e.x * .85);
  e = evening(p - look * 4.4, 152., 50., 2.6, 3., sun);
  return mix(c, ramp(hex(0x07142a), hex(0x0f2d52), hex(0x3b8099), hex(0xf0bf90), e.y - .05), e.x * .95);
}`,
  },

  "red-sands": {
    palette: [
      "#050810 #170a1a #341226 #5d1b2c #8f2c30 #c04a35 #e5743f #f8a355 #ffce80 #fff0bd",
      "#24141f #4a2430 #8c4c3a",
      "#fff9e0 #ffffff",
    ],
    paint: `
// One sheet of flying sand. x is how thick it is and y its light.
vec2 sand(vec2 p, float speed, float period, float seed) {
  p.x -= t * speed;
  p.y += sin(p.x * .021 + seed * 2.) * 9.;
  float w = tex(p * vec2(.3, .8) + seed * 50., period * 1.7).r - .5;
  // Eddies: the grain curls round where the wind folds over.
  vec2 c = p + vec2(w * 70., w * 44.);
  float body = tex(c * vec2(.42, 1.25) + seed * 19., period).a;
  float grit = tex(c * vec2(.75, 1.7) + seed * 37. + body * 18., period * .5).r;
  float over = tex((c + vec2(-2.5, -3.)) * vec2(.42, 1.25) + seed * 19., period).a;
  return vec2(body * .68 + grit * .36, .46 + (body - over) * 2.2 + (grit - .5) * .36);
}
vec3 scene(vec2 p) {
  vec2 q = p - look * .5;
  vec2 sun = at(-33., 80.), d = p - look * 1. - sun;
  float far = length(d);
  float haze = tex(q * vec2(.4, 1.2) - vec2(t * .8, 0), 240.).r;
  float warm = glow(far, 100.) * .52 + (haze - .5) * .5 + (q.y - 60.) / 420.;
  vec3 c = ramp(hex(0x1c0b1c), hex(0x5d1b2c), hex(0xc04a35), hex(0xf8a355), warm);
  c += stars(.3, 16., .3, 9., hex(0xffce80), hex(0xe0b593)) * (1. - smoothstep(.12, .4, warm)) * .7;

  // Phobos and Deimos: small, lumpy worlds.
  for (float i = 0.; i < 2.; i++) {
    vec2 k = p - look * (1.6 + i * .5) - (i < 1. ? at(43., 49.) : at(74., 44.));
    k.y += sin(t * .1 + i) * 1.5;
    float r = i < 1. ? 8.5 : 4.2;
    k = turn(.5 - i) * k * vec2(.84, 1.08);
    float lump = r + (tex(vec2(atan(k.y, k.x) * 6. + i * 40., 5.), 37.7).r - .5) * r * .3, e = length(k);
    if (e < lump + 1.) {
      vec3 n = bulge(k / lump);
      float pits = tex(k * 1.1 + i * 30. + 8., 34.).b - tex(k * 1.1 + i * 30. + 9., 34.).b;
      float v = dot(n, vec3(-.85, .2, .4)) * .85 + .1 + pits * 1.3;
      vec2 pit = (k - vec2(-2.4, -1.)) / 2.9;
      if (i < 1. && dot(pit, pit) < 1.) v += dot(pit, vec2(.5, -.4)) * .8 - .12;
      c = mix(c, ramp(hex(0x24141f), hex(0x4a2430), hex(0x8c4c3a), hex(0xffce80), v), edge(lump - e));
    }
  }

  vec2 s = sand(p - look * 1., 2.6, 150., 1.);
  c = mix(c, ramp(hex(0x5d1b2c), hex(0x8f2c30), hex(0xe5743f), hex(0xffce80), s.y + warm * .4 - .2), smoothstep(.54, .78, s.x) * .55);

  // The sun, huge and low, boiling gently behind the dust.
  const float R = 45.;
  c += hex(0xc04a35) * glow(max(0., far - R), 26.) * .5;
  if (far < R + 1.) {
    vec3 n = bulge(d / R);
    vec2 g = globe(n, .2, t * .01) * 44.;
    float boil = tex(g + vec2(0, t * .5), 48.).b;
    float cells = tex(g * 1.2 + (boil - .5) * 14. - vec2(t * .4, 0), 86.).r;
    float spots = smoothstep(.64, .78, tex(g * .9 + 140., 120.).a);
    float v = n.z * .62 + .2 + (boil - .5) * .32 + (cells - .5) * .36 - spots * .38 - smoothstep(0., 1.1, n.y) * .22;
    c = mix(c, ramp(hex(0xc04a35), hex(0xf08a48), hex(0xffce80), hex(0xfffae6), v), edge(R - far));
  }

  s = sand(p - look * 2.2, 5.5, 128., 2.);
  float cover = smoothstep(.44, .66, s.x + smoothstep(80., 150., p.y) * .22 - .12);
  c = mix(c, ramp(hex(0x5d1b2c), hex(0xa83a32), hex(0xf08a48), hex(0xffe0a0), s.y + glow(far, 80.) * .28 - .1), cover * .8);
  s = sand(p - look * 3.8, 10., 150., 3.);
  cover = smoothstep(.46, .66, s.x + smoothstep(96., 176., p.y) * .32 - .13);
  return mix(c, ramp(hex(0x341226), hex(0x7a2530), hex(0xc04a35), hex(0xffb865), s.y - .02 + glow(far, 90.) * .12), cover * .92);
}`,
  },

  "city-lights": {
    palette: [
      "#050810 #0b0a22 #181244 #301a69 #562388 #8c2e9d #c945a5 #f474b4 #ffb6cd",
      "#07142c #0b2a54 #0f4f8a #1583b8 #35bfe0 #8bf0f2 #e8ffff",
      "#3d2fa0 #6f58dc #a58cf5",
      "#7a3f3a #b3643c #e79a52 #ffcf80 #fff3cc",
    ],
    paint: `
// Cyan on one side of the world, magenta on the other, violet between.
vec3 air(float x) {
  x = smoothstep(-.75, .85, x);
  return x < .5 ? mix(hex(0x35bfe0), hex(0x8f78f0), x * 2.) : mix(hex(0x8f78f0), hex(0xf474b4), x * 2. - 1.);
}
vec3 scene(vec2 p) {
  vec2 q = p - look * .4;
  float w = tex(q + vec2(t * .4, -t * .2), 260.).r;
  vec2 a = q + (w - .5) * 90.;
  float gas = tex(a * vec2(1., .7) + vec2(0, t * .5), 220.).a * .8 + tex(a + 50., 92.).r * .35;
  float vein = tex(a * vec2(1., .75) + 130., 240.).g;
  float v = gas + vein * .22 - .5;
  vec3 c = ramp(hex(0x0a0920), hex(0x241552), hex(0x7a2a96), hex(0xf474b4), v * 1.05);
  c = mix(c, ramp(hex(0x0b0a22), hex(0x0b2a54), hex(0x1583b8), hex(0x8bf0f2), v * 1.1), smoothstep(.48, .75, tex(q + 170. - t * .3, 290.).r) * .8);
  c += stars(.4, 12., .36, 7., hex(0xffb6cd), hex(0x8bf0f2)) * (1. - smoothstep(.2, .6, v));

  // The night side of a living world.
  const float R = 62.;
  vec2 d = p - look * 1.7 - at(24., 99.);
  float far = length(d);
  vec2 dir = d / max(far, .1);
  float hot = smoothstep(-1., .9, dot(dir, normalize(vec2(-.75, -.65))));
  float out1 = max(0., far - R);
  c += air(dir.x) * (glow(out1, 9.) * .55 + glow(out1, 2.6) * .4) * hot;
  if (far < R + 1.) {
    vec3 n = bulge(d / R);
    vec2 g = globe(n, .34, t * .012 + 1.) * 60.;
    float warp = tex(g, 150.).r - .5;
    float land = tex(g + warp * 40., 130.).a;
    float coast = smoothstep(.45, .53, land);
    // Towns gather along coasts and valleys, never on a grid.
    float valley = tex(g + warp * 24. + 33., 96.).g;
    float crowd = coast * smoothstep(.42, .95, valley * .75 + tex(g + 71., 118.).r * .5);
    crowd += coast * (1. - smoothstep(.5, .62, land)) * .25;
    vec2 spot = floor(g / unit / 1.1);
    float lamp = rnd(spot), hum = .75 + .25 * sin(t * (.6 + lamp * 2.) + lamp * 80.);
    float sprawl = tex(g * 1.4 + 19., 40.).b;
    float lamps = step(1. - crowd * .55, lamp) * (.55 + sprawl * .8) * hum;
    float bed = crowd * crowd * sprawl;
    float limb = n.z;
    vec3 world = mix(hex(0x070b1e), hex(0x0f1a3f), coast * .8 + (land - .5));
    float cloud = smoothstep(.52, .85, tex(g * vec2(.7, 1.2) + warp * 60. + t * .3, 140.).b);
    world = mix(world, hex(0x301a69), cloud * .55);
    float seen = smoothstep(.05, .4, limb) * (1. - cloud * .6);
    world += hex(0xe79a52) * bed * .85 * seen;
    vec3 tint = mix(hex(0xffcf80), rnd(spot + 9.) > .8 ? hex(0x8bf0f2) : hex(0xffe9b0), rnd(spot + 5.));
    world = mix(world, tint, clamp(lamps * 1.25, 0., 1.) * seen);
    // Its air glows cyan on one side and magenta on the other.
    world = mix(world, air(dir.x), clamp(pow(1. - limb, 2.4) * hot * 1.1, 0., .95));
    world = mix(world, hex(0xe8ffff), clamp(pow(1. - limb, 9.) * hot * 1.1, 0., .9));
    c = mix(c, world, edge(R - far));
  }

  // Traffic: sparks strung along leaning orbits, in front and behind.
  for (float i = 0.; i < 3.; i++) {
    vec2 k = turn(-.28 - i * .22) * d;
    float wide = R * (1.13 + i * .13), flat_ = .2 + i * .07;
    vec2 e = vec2(k.x, k.y / flat_);
    float r = length(e), off = (r - wide) * r / length(vec2(k.x, k.y / flat_ / flat_));
    if (abs(off) > unit * 1.6 || (k.y < 0. && far < R)) continue;
    float ang = atan(e.y, e.x) * wide - t * (5. + i * 2.) * (i == 1. ? -1. : 1.);
    float slot = floor(ang / 1.7);
    float busy = tex(vec2(ang * .5, i * 40.), 78.).r;
    if (rnd(vec2(slot + 700., i * 9.)) > 1.1 - busy * .8 && fract(ang / 1.7) < .5)
      c = mix(c, i == 1. ? hex(0xffb6cd) : hex(0xe8ffff), abs(off) < unit * .6 ? .95 : .3);
  }
  float low = smoothstep(.45, 1.2, tex((p - look * 4.) * vec2(.6, 1.1) + vec2(t * 1.4, 0), 190.).b * .7 + tex(p * .8 - t, 100.).r * .35 + smoothstep(120., 190., p.y) * .4 - .1);
  return mix(c, ramp(hex(0x181244), hex(0x562388), hex(0x8c2e9d), hex(0xf474b4), low), low * .7);
}`,
  },

  "low-orbit": {
    palette: [
      "#050810 #061423 #0a2740 #0f4262 #18668a #2f94ae #6cc6cd #bdf0e8 #ffffff",
      "#04201e #07413a #0c6d5a #21a67c #6fe0a2 #d4ffd0",
      "#16261f #2f4a34 #5f7a4c #a3a870 #e4dfae",
      "#4a2a1c #a8642f #f0ad58 #ffe2a0",
    ],
    paint: `
vec3 scene(vec2 p) {
  vec2 q = p - look * .3;
  float dustA = tex(q * vec2(.9, 1.1) + 20., 260.).r, dustB = tex(q + 60. + dustA * 40., 120.).a;
  float milky = glow(q.y - 40. - q.x * .22 + (dustA - .5) * 50., 24.);
  float v = milky * .5 + (dustB - .5) * .5 * milky + (dustA - .5) * .12;
  vec3 c = ramp(hex(0x050810), hex(0x0a2740), hex(0x18668a), hex(0x6cc6cd), v * .72);
  c += stars(.3, 8., .3 + milky * .3, 1., hex(0xbdf0e8), hex(0x2f94ae)) * .7;
  c += stars(.6, 21., .5, 12., hex(0xffe2a0), hex(0xffffff));

  // The planet's edge, from below the Guardian's shoulders to the bottom.
  const float R = 235.;
  vec2 d = p - look * 1.5 - at(14., 90. + R);
  float far = length(d), up = far - R;

  // Aurora stands on the edge of the air.
  float ang = atan(d.x, -d.y) * R;
  for (float i = 0.; i < 2.; i++) {
    float bend = tex(vec2(ang * .6 + t * (1. - i * 1.7), up * .3 + i * 90.), 180.).r - .5;
    float x = ang + bend * 70. + up * (.3 - i * .5);
    float fold = tex(vec2(x * .5 + i * 70., t * .35), 170.).r;
    float rays = tex(vec2(x * 2.2 + t * 1.2, i * 30.), 90.).r;
    float h = up - 3. - i * 5. - bend * 16.;
    float g = smoothstep(.36, .66, fold) * smoothstep(-3., 4., h) * exp(-max(0., h) / (12. + rays * 30.)) * (.3 + rays * 1.2);
    c = mix(c, ramp(hex(0x07413a), hex(0x0c6d5a), hex(0x21a67c), hex(0xa4f0b8), g * 1.02), clamp(g * 1.4, 0., .9));
  }

  // The day comes from the right.
  float day = smoothstep(-70., 60., d.x + (tex(p, 200.).r - .5) * 20.);
  c += mix(hex(0x0f4262), hex(0x6cc6cd), day) * (glow(max(0., up), 3.4) * .75 + glow(max(0., up), 11.) * .35);
  if (up < 1.) {
    vec3 n = bulge(d / R);
    // Seen at a slant near the edge, so detail bunches up there.
    // The poles lie far to the sides, or the ground would converge in streaks.
    vec2 g = vec2(atan(n.x, -n.y), asin(clamp(n.z, -1., 1.))) * 190. + vec2(t * .7, 0);
    float warp = tex(g, 170.).r - .5;
    float land = tex(g + warp * 50. + 70., 190.).a + (tex(g + 13., 60.).r - .5) * .25;
    float coast = smoothstep(.55, .6, land);
    float ground = tex(g * 1.2, 52.).b;
    vec3 sea = ramp(hex(0x061423), hex(0x0a2740), hex(0x18668a), hex(0x2f94ae), day * .75 + (warp + .5) * .2 + smoothstep(.45, .57, land) * .2);
    vec3 earth = ramp(hex(0x0a1a1c), hex(0x21392c), hex(0x6b7f4e), hex(0xe4dfae), day * .55 + (ground - .5) * .6 + .12);
    vec3 world = mix(sea, earth, coast);
    // Sun on the water.
    vec2 k = (p - look * 1.5 - at(39., 118.)) * vec2(1., .8);
    float ripple = tex(vec2(g.x * .8, g.y * 2.4), 46.).r;
    float glint = glow(length(k), 26.) * (1. - coast) * (.45 + ripple * 1.1);
    world = mix(world, ramp(hex(0x2f94ae), hex(0x6cc6cd), hex(0xffe2a0), hex(0xffffff), glint * 1.2), clamp(glint * 1.25, 0., 1.));
    // Weather in two sheets, with a shadow under the upper one.
    vec2 f = g + vec2(t * .5, 0) + warp * vec2(34, 46);
    float swirl = tex(f * vec2(.7, 1.1), 150.).r;
    vec2 h = f + (swirl - .5) * 40.;
    float puffs = tex(h, 92.).b, thin = tex(h * vec2(.8, 1.3) + 30., 58.).r;
    float cloud = smoothstep(.5, .8, swirl * .55 + puffs * .42 + thin * .24);
    float over = tex(h + vec2(3.2, -1.6), 92.).b;
    float shade = smoothstep(.5, .8, tex((f + vec2(4, -4)) * vec2(.7, 1.1), 150.).r * .55 + over * .42 + thin * .24);
    world *= 1. - shade * (1. - cloud) * .42 * day;
    float lit = .1 + day * .78 + (puffs - over) * 1.7 * (.25 + day) + (thin - .5) * .24;
    world = mix(world, ramp(hex(0x0a2740), hex(0x3d6a86), hex(0xa8d6da), hex(0xffffff), lit), cloud * (.55 + day * .42));
    // Cities still lit where it is night.
    float crowd = coast * (1. - day) * smoothstep(.45, .9, tex(g + 40., 88.).g * .8 + ground * .3) * (1. - cloud * .75);
    vec2 spot = floor(g / unit / 1.2);
    float lamp = rnd(spot);
    world += hex(0xa8642f) * crowd * .5;
    world = mix(world, lamp > .93 ? hex(0xffffff) : hex(0xffcf80), step(1. - crowd * .6, lamp) * (.7 + .3 * sin(t * 2. + lamp * 90.)));
    // Air thickens toward the edge.
    float air = exp(up / 13.);
    world = mix(world, mix(hex(0x0f4262), hex(0x8fdcdc), day), clamp(air * 1.05, 0., .92));
    c = mix(c, world, edge(-up));
  }

  // A small satellite crosses every half minute or so.
  float trip = fract(t / 38. + .3);
  // It is rigid, so it takes no part in the sway and sits on whole blocks.
  vec2 s = look * 3. + at(mix(-150., 200., trip), 54. - sin(trip * 3.14) * 11.);
  s = (block - .5 - round(focus + s / unit) - pushed) * unit;
  s = turn(-.25 + trip * .3) * s;
  float body = step(abs(s.x), 1.6) * step(abs(s.y), 1.7);
  float wing = step(abs(abs(s.x) - 5.4), 2.8) * step(abs(s.y), 1.35);
  float arm = step(abs(s.x), 3.) * step(abs(s.y), unit * .5);
  if (body + wing + arm > 0.) {
    c = body > 0. ? mix(hex(0xa3a870), hex(0xffffff), step(s.y, -.2)) : arm > wing ? hex(0x5f7a4c)
      : mix(hex(0x18668a), hex(0x6cc6cd), step(mod(s.x, 1.9), .9));
  }
  if (abs(s.x) < unit && abs(s.y + 2.6) < unit) c = mix(c, hex(0xf0ad58), step(.6, fract(t * .7)));
  return c;
}`,
  },
};

export const sceneShader = (theme: Theme) =>
  shared + looks[theme].paint + finish;

// Motes float in front. Each is a small sprite of whole blocks that the jelly
// carries along. Nothing about them is kept between frames.
export const moteVertex = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 size, focus, look, drift;
uniform float unit, pixel, t, cell, phone, dim;
uniform int shape;
uniform vec3 tints[3];
uniform sampler2D jelly;
flat out vec4 tint;
flat out int kind;
flat out float wide, beat;
float rnd(float n, float k) {
  vec3 a = fract(vec3(n, k, n) * vec3(.1031, .1137, .0973) + k * .017);
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
void main() {
  float n = float(gl_VertexID) + 1.;
  // Few are near. Those are bigger, quicker and move more with the view.
  float near = pow(rnd(n, 5.), 5.), pace = .45 + near * 1.5;
  vec2 p = vec2(rnd(n, 1.), rnd(n, 2.)) * (size + 16.);
  p += drift * pace * t / unit + look * (2. + near * 6.) / unit;
  p.x += sin(t * (.3 + rnd(n, 7.) * .5) + n) * (1. + near * 3.) / unit;
  p.y += cos(t * (.25 + rnd(n, 8.) * .4) + n * 2.) * (1. + near * 2.) / unit;
  p = mod(p, size + 16.) - 8.;
  vec3 j = textureLod(jelly, p / size, 0.).xyz;
  p = floor(p + j.xy * cell) + .5;
  float pulse = sin(t * (.7 + rnd(n, 3.) * 1.6) + rnd(n, 6.) * 6.3);
  vec2 px = p * pixel;
  float side = abs(px.x - focus.x * pixel) / (phone > .5 ? 190. : 300. * max(1., .2 * pixel / unit));
  float light = 1. - .42 * min(side * side, 1.) * dim;
  light *= mix(1., .55 + .45 * clamp((px.y - 110.) / 120., 0., 1.), dim);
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
