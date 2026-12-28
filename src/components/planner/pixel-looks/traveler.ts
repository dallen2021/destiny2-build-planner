import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: [
    "#03050b #070c1a #0c1730 #152a4d #22456e #3d6f98 #74a9c6",
    "#0c1220 #232c40 #46526a #78869c #aab5c4 #d3dae1 #f1f3f2 #ffffff",
    "#0f3a4e #2486a0 #7fdcea #e9ffff",
    "#1d1626 #3f2d3f #7a5a5c #b99a86",
  ],
  paint: `
vec3 scene(vec2 p) {
  vec2 q = p - look * .4;
  float w = tex(q + vec2(t * .25, 0), 280.).r;
  float gas = tex(q + (w - .5) * 80., 210.).a * .7 + tex(q + 60., 90.).r * .3;
  float lane = glow(q.y - 74. + q.x * .3 + (w - .5) * 50., 52.);
  vec3 c = ramp(hex(0x03050b), hex(0x0a1428), hex(0x1b3a60), hex(0x74a9c6), gas * .5 + lane * .3 - .16);
  float open = 1. - lane * .4;
  c += stars(.2, 8., .34, 1., hex(0xd3dae1), hex(0x3d6f98)) * .7 * open;
  c += stars(.5, 21., .5, 12., hex(0xffffff), hex(0x7fdcea));

  // The Traveler: a white sphere, whole above and broken away below.
  const float R = 50.;
  vec2 d = p - look * 1.6 - at(0., 74.);
  float far = length(d);
  c += hex(0x3d6f98) * glow(max(0., far - R), 13.) * .4;
  if (far < R + 1.) {
    vec3 n = bulge(d / R);
    float lit = dot(n, vec3(-.56, -.5, .58));
    vec2 g = globe(n, -.2, .3) / .26;
    vec2 plate = vec2(g.x + floor(g.y) * .37, g.y), small = plate * vec2(2, 3) + floor(plate.y) * .5;
    float tone = rnd(floor(plate) + 90.), inlay = rnd(floor(small) + 50.);
    float worn = tex(d + 70., 74.).r - .5;
    float v = lit * .92 + .08 + (tone - .5) * .07 + (inlay > .74 ? -.05 : 0.) + worn * .18;
    vec3 shell = ramp(hex(0x0c1220), hex(0x46526a), hex(0xd3dae1), hex(0xffffff), v);
    vec2 k = d - vec2(8, 34);
    float torn = length(k * vec2(.72, 1.1)) + (tex(d + 12., 60.).r - .5) * 30. + (tex(d + 40., 22.).b - .5) * 8.;
    float ember = tex(d * 1.3 + vec2(0, t * .6), 40.).r;
    vec3 core = ramp(hex(0x0c1220), hex(0x0f3a4e), hex(0x2486a0), hex(0xe9ffff), (18. - torn) / 26. + (ember - .5) * .7);
    shell = mix(shell, hex(0xffffff), (1. - smoothstep(0., 2.5, torn - 18.)) * .4 * smoothstep(-.2, .4, lit));
    c = mix(c, mix(shell, core, edge(18. - torn)), edge(R - far));
  }
  // Pieces of the shell hang below the wound.
  for (float i = 0.; i < 14.; i++) {
    float a = rnd(vec2(i, 3)), b = rnd(vec2(i, 9)), s = rnd(vec2(i, 14));
    vec2 spot = vec2(10. + (a - .5) * 60., 45. + b * 30. + sin(t * (.2 + s * .2) + i * 2.));
    vec3 box = solid(d - spot, vec3(.8 + s * s * 4., .7 + b * 2., .8 + a * 2.), t * .05 * (s - .5) + i, .5 + i * .7);
    if (box.y > 0.) c = ramp(hex(0x0c1220), hex(0x46526a), hex(0xd3dae1), hex(0xffffff), box.x);
  }
  return c;
}`,
  thumb: [0.86, -26],
  scene: {
    sky: "#03050b #070c1a #0c1730 #152a4d #22456e #74a9c6",
    seed: 33,
    grain: [0.7, 0.9],
    fold: 60,
    drift: [0.6, 0.2],
    level: -0.14,
    world: {
      x: 0,
      y: 74,
      r: 50,
      colors: "#0c1220 #46526a #aab5c4 #f1f3f2 #ffffff",
      sun: [-0.58, -0.52],
      belts: 0.08,
      glow: 0.24,
    },
    motes: {
      colors: "#ffffff #cfe9f5 #7fdcea",
      shape: "star",
      count: 80,
      drift: [-0.3, -0.2],
    },
  },
};
export default look;
