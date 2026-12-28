import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#060c1a #0e2c49 #17496b #11786a #2bb396 #b9efe6",
    seed: 151,
    grain: [1.5, 0.35],
    fold: 52,
    drift: [1.5, 0.1],
    level: -0.05,
    world: {
      x: -43,
      y: 57,
      r: 23,
      colors: "#101a33 #46597f #7486a5 #a9b8cb #ffffff",
      sun: [0.6, -0.55],
      belts: 0.42,
      glow: 0.26,
    },
    motes: {
      colors: "#ffffff #c9f2ff #8fd6ef",
      shape: "flake",
      count: 130,
      drift: [-1.6, 3.2],
    },
  },
};
export default look;
