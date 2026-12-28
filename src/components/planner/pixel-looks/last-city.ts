import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#130f2c #45265f #743665 #a94c62 #f29c5e #ffc97d",
    seed: 77,
    grain: [0.45, 1.5],
    fold: 40,
    drift: [1.3, 0.1],
    level: -0.06,
    world: {
      x: -37,
      y: 61,
      r: 41,
      colors: "#3a3252 #978089 #c7ab9f #ead2b8 #fffdf4",
      sun: [-0.5, -0.7],
      belts: 0.1,
      glow: 0.42,
    },
    motes: {
      colors: "#ffd48a #ffb06a #fff0cf",
      shape: "spark",
      count: 85,
      drift: [0.7, -1.3],
    },
  },
};
export default look;
