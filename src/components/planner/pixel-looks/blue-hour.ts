import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#07142a #0c2445 #143b63 #215a80 #6fa9b2 #ffe4b4",
    seed: 345,
    grain: [0.4, 1.3],
    fold: 38,
    drift: [0.9, 0.1],
    level: -0.1,
    world: {
      x: 60,
      y: 83,
      r: 39,
      colors: "#07101f #1b3355 #3d5f80 #ffe4b4 #fffbea",
      sun: [-0.68, -0.72],
      belts: 0.16,
      glow: 0.24,
    },
    motes: {
      colors: "#ffe9a8 #fff6d8 #a9d8e6",
      shape: "spark",
      count: 75,
      drift: [0.4, -0.5],
    },
  },
};
export default look;
