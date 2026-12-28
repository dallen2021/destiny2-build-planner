import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#061a20 #0a3036 #115052 #1c7a74 #35a693 #bdefd0",
    seed: 288,
    grain: [0.7, 0.9],
    fold: 66,
    drift: [0.9, 0.3],
    level: -0.05,
    world: {
      x: 51,
      y: 55,
      r: 22,
      colors: "#21080f #7e1d2e #b9333a #e65f4c #ffd3a6",
      sun: [-0.55, -0.6],
      belts: 0.34,
      glow: 0.22,
    },
    motes: {
      colors: "#ff6a55 #d63a43 #ffb58a",
      shape: "petal",
      count: 95,
      drift: [-2.2, 1.7],
    },
  },
};
export default look;
