import type { Look } from "../pixel-scenes";

const look: Look = {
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
  // It is rigid, so it sits on whole blocks.
  vec2 s = look * 3. + at(mix(-150., 200., trip), 54. - sin(trip * 3.14) * 11.);
  s = (block - .5 - round(focus + s / unit)) * unit;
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
  thumb: [0.86, -44],
  scene: {
    sky: "#050810 #0a2740 #07413a #0c6d5a #21a67c #a4f0b8",
    seed: 498,
    grain: [1.4, 0.4],
    fold: 58,
    drift: [1.2, 0.2],
    level: -0.12,
    world: {
      x: 14,
      y: 325,
      r: 235,
      colors: "#061423 #0a2740 #0f4262 #18668a #6cc6cd",
      sun: [0.5, -0.8],
      belts: 0.32,
      glow: 0.3,
    },
    motes: {
      colors: "#e8fff6 #a5f3d6 #ffe9b8",
      shape: "star",
      count: 120,
      drift: [-0.6, 0.1],
    },
  },
};
export default look;
