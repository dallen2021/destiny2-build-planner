import type { Look } from "../pixel-scenes";

const look: Look = {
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
  scene: {
    sky: "#0a0820 #21154c #3b2373 #623899 #9356b8 #eab2de",
    seed: 219,
    grain: [0.8, 0.9],
    fold: 78,
    drift: [0.7, -0.6],
    level: -0.05,
    world: {
      x: 0,
      y: 76,
      r: 45,
      colors: "#145f85 #1f95ab #51ccc8 #a3f4e0 #ffffff",
      sun: [-0.4, -0.7],
      belts: 0.3,
      glow: 0.3,
      hollow: true,
    },
    motes: {
      colors: "#a5fff0 #f7c9ff #ffffff",
      shape: "star",
      count: 95,
      drift: [0.3, -0.9],
    },
  },
};
export default look;
