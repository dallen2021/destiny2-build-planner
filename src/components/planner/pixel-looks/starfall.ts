import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#060a18 #131c4a #232c78 #3a3d9c #5b50bd #bf9cf0",
    seed: 0,
    grain: [0.8, 1.1],
    fold: 60,
    drift: [1.1, 0.4],
    level: -0.04,
    world: {
      x: 49,
      y: 53,
      r: 25,
      colors: "#071326 #174a86 #58aee0 #a0dcf5 #e8fbff",
      sun: [-0.62, -0.6],
      belts: 0.22,
      glow: 0.34,
      ring: "#4b4166 #bfa9b3 #ecd9c6",
    },
    motes: {
      colors: "#cfe4ff #ffe3b0 #b9a6ff",
      shape: "star",
      count: 120,
      drift: [-0.5, 0.12],
    },
  },
};
export default look;
