import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#0a0920 #181244 #301a69 #562388 #8c2e9d #f474b4",
    seed: 471,
    grain: [0.9, 0.55],
    fold: 72,
    drift: [1.1, -0.5],
    level: -0.08,
    world: {
      x: 24,
      y: 99,
      r: 62,
      colors: "#070b1e #0b2a54 #0f4f8a #35bfe0 #8bf0f2",
      sun: [-0.9, -0.4],
      belts: 0.5,
      glow: 0.3,
    },
    motes: {
      colors: "#7ff3ff #ffcf7d #ff9ed2",
      shape: "spark",
      count: 105,
      drift: [-0.3, 2.6],
    },
  },
};
export default look;
