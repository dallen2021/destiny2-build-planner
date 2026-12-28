import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#1c0b1c #341226 #5d1b2c #8f2c30 #c04a35 #f8a355",
    seed: 420,
    grain: [0.35, 1.7],
    fold: 46,
    drift: [2.1, 0.1],
    level: -0.05,
    world: {
      x: -33,
      y: 80,
      r: 45,
      colors: "#c04a35 #e5743f #f8a355 #ffce80 #fff0bd",
      sun: [0, -0.4],
      belts: 0.12,
      glow: 0.44,
    },
    motes: {
      colors: "#ffc27a #ff935a #ffe5b0",
      shape: "petal",
      count: 95,
      drift: [4.2, 0.5],
    },
  },
};
export default look;
