import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: [
    "#050810 #0d1030 #1b1e58 #3430a0 #5f52d6 #9586f0 #cbc0ff #ffffff",
    "#10182e #233358 #43588a #7085b8 #a3b5de #d6e2f6",
    "#3a2350 #7d4684 #cf7fb2 #ffc6da",
    "#12141f #282d3e #4a5268",
    "#5c4c70 #98789a #d6b0bc",
    "#ff9a4a #ffe2a8",
  ],
  paint: `
const float far_ = 104.;
// Broken plates. x is how near a gap this is, y the plate's own number.
vec2 plates(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  float near = 9., next = 9., id = 0.;
  for (float y = -1.; y < 2.; y++)
    for (float x = -1.; x < 2.; x++) {
      vec2 o = vec2(x, y), k = cell + o;
      vec2 d = o + .1 + .8 * vec2(rnd(k + 3.), rnd(k + 17.)) - f;
      float e = dot(d, d);
      if (e < near) next = near, near = e, id = rnd(k + 29.);
      else next = min(next, e);
    }
  return vec2(sqrt(next) - sqrt(near), id);
}
// A frozen tower with half its walls gone. x is coverage and y its light.
vec2 ruin(vec2 p, float wide, float tall, float seed) {
  if (abs(p.x) > wide * 1.6 || p.y < -3. || p.y > tall) return vec2(0);
  float storey = floor(p.y / 2.3), bay = floor(p.x / 1.7);
  float loss = rnd(vec2(storey, seed)), side = rnd(vec2(storey, seed + 5.));
  float half_ = wide * (.72 + loss * .3 + smoothstep(0., tall, p.y) * .25);
  if (abs(p.x + (side - .5) * 1.4) > half_ || p.y < rnd(vec2(bay, seed)) * 7. - 3.) return vec2(0);
  float slab = step(fract(p.y / 2.3), .34), post = step(fract(p.x / 1.7), .3);
  float wall = step(.42, rnd(vec2(bay, storey) + seed));
  if (slab + post + wall < .5) return vec2(.45, .1);
  return vec2(1, .38 + slab * .34 - p.x / wide * .16 + (rnd(vec2(bay, storey) + seed + 9.) - .5) * .3 - wall * .1);
}
// Heaped ice: sharp faces catching the low sun. x is coverage, y its light.
vec2 heap(vec2 p, vec2 r, float seed) {
  if (abs(p.x) > r.x || p.y < -r.y * 1.5) return vec2(0);
  // Tilted blocks, each with a flat broken top.
  float lot = floor(p.x * .2 + seed * .37 + p.y * .05), tip = rnd(vec2(lot, seed)) - .5;
  float rough = rnd(vec2(lot, seed + 4.)) * .8 + tex(vec2(p.x * 1.6 + seed * 31., 9.), 60.).r * .7 + (fract(p.x * .2 + seed * .37 + p.y * .05) - .5) * tip * .9;
  float x = 1. - abs(p.x) / r.x, top = -r.y * min(1., x * 1.7) * (.25 + rough * .55);
  if (p.y < top) return vec2(0);
  vec2 k = plates(vec2(p.x * .2 + p.y * .05, p.y * .17 - p.x * .05) + seed * 7.);
  float v = .3 + k.y * .5 + (tex(p * 1.3 + seed, 26.).r - .5) * .4 + (1. - smoothstep(0., 2.2, p.y - top)) * .35;
  return vec2(edge(p.y - top), v - smoothstep(0., r.y, p.y - top) * .18 - p.x / r.x * .12);
}
vec3 ice(float v) {
  return ramp(hex(0x10182e), hex(0x43588a), hex(0xa3b5de), hex(0xffffff), v);
}
vec3 scene(vec2 p) {
  vec2 sun = at(-27., 97.);
  float ground = far_ + place.y;

  // Violet dusk, brightest around a small, distant sun.
  vec2 q = p - look * .4, s = p - look * .7 - sun;
  float low = clamp(q.y / ground, 0., 1.), wide = length(s * vec2(.8, 1.));
  float drift = tex(q * vec2(.3, 1.3) + vec2(t * .5, 0), 190.).r, wisp = tex(q * vec2(.35, 2.2) + vec2(t * .8, 60), 120.).a;
  float light = low * low * .56 + glow(wide, 96.) * .36 + (drift - .5) * .3;
  vec3 c = ramp(hex(0x0a0d24), hex(0x1b1e58), hex(0x5f52d6), hex(0xcbc0ff), light);
  c += stars(.3, 13., .4, 2., hex(0xffffff), hex(0xa3b5de)) * (1. - smoothstep(.2, .55, light));

  // Jupiter, vast and pale, with the sun low at its feet.
  const float R = 45.;
  vec2 d = p - look * .9 - at(-64., 53.);
  float r = length(d);
  c += hex(0x5f52d6) * glow(max(0., r - R), 8.) * .3;
  if (r < R + 1.) {
    vec3 n = bulge(d / R);
    vec2 g = globe(n, -.3, 0.) * 40.;
    float flow = tex(vec2(g.x * .45 + t * .4, g.y * 1.2), 90.).r - .5;
    float curl = tex(vec2(g.x * .9 + t * .7 + flow * 20., g.y * 2. + flow * 22.), 66.).a - .5;
    float y = g.y + flow * 8. + curl * 4.;
    vec2 eye = (g - vec2(15., 15.)) / vec2(8.5, 4.2);
    float storm = length(eye);
    float v = .56 + (tex(vec2(3., y * 1.15), 96.).r - .5) * 2.1 + (tex(vec2(60., y * 2.4), 70.).a - .5) * .8 + curl * .35;
    v = mix(v, .3 + sin(atan(eye.y, eye.x) * 2. + storm * 7. - t * .5) * .1, 1. - smoothstep(.8, 1.1, storm));
    v += (1. - smoothstep(0., .25, abs(storm - 1.2))) * .22;
    float lit = clamp(dot(n, normalize(vec3(.62, .5, .5))) * 1.05 + .16, 0., 1.);
    vec3 gas = ramp(hex(0x5c4c70), hex(0x98789a), hex(0xd6b0bc), hex(0xffffff), v);
    c = mix(c, mix(hex(0x12143a), gas, lit), edge(R - r) * (.9 - smoothstep(60., 104., p.y - place.y) * .55));
  }
  // Long bands of cloud, rose where they near the sun.
  float band = smoothstep(.54, .82, wisp * .8 + low * .22) * smoothstep(.35, .9, low);
  c = mix(c, ramp(hex(0x3430a0), hex(0x7d4684), hex(0xcf7fb2), hex(0xffc6da), glow(length(s * vec2(.45, 1.5)), 42.) * .8 + low * .3), band * .6);

  // The Pyramid stands on the ice, too smooth and too large.
  vec2 k = p - look * 1.2 - at(31., 42.);
  float slope = k.y * .84 - abs(k.x);
  if (slope > -1. && p.y < ground + 6.) {
    float right = step(k.y * .07, k.x), row = floor(k.y / 7.5);
    float seam = rnd(vec2(row, floor((k.x + row * 5.) / 17.) + 60.)) - .5;
    float v = .3 - right * .2 + seam * .08 + (1. - right) * (glow(slope, 11.) * .2 + k.y * .002) + (tex(k * vec2(.6, 2.) + 9., 60.).r - .5) * .1;
    vec3 stone = ramp(hex(0x0d1030), hex(0x1b1e58), hex(0x3430a0), hex(0x9586f0), v);
    c = mix(c, stone, edge(slope) * (.96 - smoothstep(26., 66., k.y) * .45));
  }

  // The sun itself, with a soft cross of light.
  float ray = max(glow(s.x, 1.3 + abs(s.y) * .02) * glow(s.y, 17.), glow(s.y, 1.2) * glow(s.x, 26.));
  s = turn(.75) * s;
  ray = max(ray, max(glow(s.x, 1.) * glow(s.y, 9.), glow(s.y, 1.) * glow(s.x, 9.)) * .7);
  float bloom = glow(length(s), 13.) * .75 + glow(length(s), 4.6) + ray * .7;
  c = mix(c, hex(0xffffff), clamp(bloom, 0., 1.));

  // Clovis Bray's city, gutted and frozen, rising out of the cloud.
  for (float i = 0.; i < 9.; i++) {
    float back = step(i, 4.5), a = rnd(vec2(i, 51)), b = rnd(vec2(i, 57));
    vec2 foot = at(i < 1. ? -45. : i < 2. ? 44. : i < 3. ? 27. : i < 4. ? -88. : i < 5. ? 78. : i < 6. ? -38. : i < 7. ? 35. : i < 8. ? -70. : 62., 0.);
    float top = 78. + a * 12. + (1. - back) * 12.;
    vec2 u = p - look * (2.2 - back * .7) - vec2(foot.x, top + place.y);
    vec2 h = ruin(u, 4.4 + b * 2. + (1. - back) * 1.2, 44., i + 3.);
    if (h.x > 0.) {
      vec3 wall = ice(h.y - .08);
      vec2 lamp = floor(u / vec2(1.7, 2.3));
      if (rnd(lamp + i + 77.) > .965) wall = mix(hex(0xff9a4a), hex(0xffe2a8), .5 + .5 * sin(t * .8 + lamp.y));
      c = mix(c, wall, h.x * (.42 + (1. - back) * .36) * (1. - smoothstep(12., 34., u.y)));
    }
  }

  // The frozen sea, seen at a low angle.
  if (p.y > ground - 3.) {
    float hill = ground - 1.2 - tex(vec2(p.x * .7 - look.x, 5.), 90.).g * 3.4;
    if (p.y > hill) c = mix(c, ice(.62 + (tex(p * vec2(1., 3.), 40.).r - .5) * .7), .7);
  }
  if (p.y > ground) {
    vec2 g = p - look * 2.2;
    float deep = (p.y - ground + 2.5), z = 90. / (deep + 12.);
    vec2 e = vec2(g.x * z * .012, z * 1.5 + 7.);
    vec2 bent = vec2(tex(e * vec2(9, 6), 60.).r, tex(e * vec2(9, 6) + 30., 60.).a) - .5;
    vec2 slab = plates(e * vec2(2.3, 1.7) + bent * 1.3);
    float snow = tex(vec2(g.x * z * .1, z * 14.), 60.).r, near = smoothstep(12., 38., deep);
    slab.y = mix(.5, slab.y, near);
    float grain_ = tex(g * vec2(1., 2.6), 34.).r - .5;
    // Bare blue ice between sheets of wind packed snow.
    float cover = smoothstep(.42, .56, snow + (slab.y - .5) * .5);
    float shine = glow(p.x - sun.x + (snow - .5) * 26., 9. + deep * .34) * (.55 + grain_);
    vec3 blue = ramp(hex(0x0d1030), hex(0x3430a0), hex(0x9586f0), hex(0xffffff), .26 + grain_ * .5 + shine * .95 + (1. - near) * .3 + (slab.y - .5) * .2);
    vec3 white = ice(.56 + grain_ * .5 + (slab.y - .5) * .28 + shine * .3 - near * .12);
    vec3 sea = mix(blue, white, cover);
    float crack = .13 * smoothstep(.42, .62, tex(e * 11. + 50., 70.).r) + .02, gap = 1. - smoothstep(crack * .4, crack, slab.x);
    sea = mix(sea, hex(0x1b1e58), gap * near * .85);
    sea += (smoothstep(crack, crack + .04, slab.x) - smoothstep(crack + .05, crack + .16, slab.x)) * near * cover * .16;
    c = mix(c, sea, clamp(.45 + deep * .08, 0., 1.));
  }

  // Cloud pools around the towers and across the sea.
  float fog = tex((p - look * 2.) * vec2(.4, 1.2) + vec2(t * 1.3, 20), 140.).r, bank = p.y - place.y;
  float pool = smoothstep(.36, .8, fog + .12) * smoothstep(82., 104., bank) * (1. - smoothstep(110., 136., bank));
  c = mix(c, ramp(hex(0x43588a), hex(0x7085b8), hex(0xcbc0ff), hex(0xffffff), .35 + fog * .4 + glow(length(p - sun), 34.) * .4), pool * .8);

  // A Bray outpost dug into the snow, its lamps still burning.
  vec2 o = p - look * 2.8 - at(34., 113.);
  if (abs(o.x) < 30. && o.y > -26. && o.y < 16.) {
    vec3 b = vec3(0);
    float on = 0., snow = tex(vec2(o.x * 2., 2.), 24.).r;
    float grime = tex(o * vec2(1.4, .7) + 50., 30.).r - .5, plate = rnd(floor(o / vec2(2.6, 2.2)) + 8.) - .5;
    // Back to front: a tower, two pressure domes and the long front hall.
    vec2 k2 = o - vec2(9.5, 0);
    float w2 = 3.6 + step(-17., k2.y) * .9 + step(-7., k2.y) * 1.2;
    if (abs(k2.x) < w2 && k2.y > -21.) {
      on = 1.;
      b = ramp(hex(0x12141f), hex(0x282d3e), hex(0x4a5268), hex(0xa3b5de), .52 - k2.x * .07 + grime * .5 + plate * .2);
      if (k2.y > -15.5 && k2.y < -8.5 && abs(k2.x) < 2.4 && fract(k2.y / 2.4) > .45) b = hex(0xffe2a8) * (.75 + .25 * sin(t * .5 + floor(k2.y)));
      if (k2.y < -20. + snow * 2.4 || k2.y > -17. && k2.y < -16.6 + snow && abs(k2.x) > 3.6) b = ice(.92 - k2.x * .05);
    }
    for (float i = 0.; i < 2.; i++) {
      vec2 e = (o - vec2(i < 1. ? -12.5 : -1., -5.)) / (i < 1. ? 8.2 : 6.4);
      float in_ = 1. - length(e);
      if (in_ < 0.) continue;
      on = 1.;
      vec3 n = bulge(e);
      vec2 rib = abs(fract(globe(n, 0., 0.) * vec2(2.4, 3.2)) - .5);
      b = ramp(hex(0x12141f), hex(0x43588a), hex(0xa3b5de), hex(0xffffff), dot(n, vec3(-.62, -.35, .5)) * .8 + .2 + grime * .25 - smoothstep(.36, .5, max(rib.x, rib.y)) * .14);
      if (e.y < -.55 + snow * .5) b = ice(.86 - e.x * .16 + grime * .2);
    }
    float hall = -3.6 + step(4., abs(o.x + 5.)) * 1.2;
    if (abs(o.x + 1.) < 22. && o.y > hall) {
      on = 1.;
      b = ramp(hex(0x12141f), hex(0x282d3e), hex(0x4a5268), hex(0xa3b5de), .5 - o.x * .012 + grime * .5 + plate * .24);
      vec2 lamp = vec2(mod(o.x, 5.2) - 2.6, o.y - .9);
      if (max(abs(lamp.x) * .55, abs(lamp.y)) < .9 && rnd(vec2(floor(o.x / 5.2), 6.)) > .3) b = mix(hex(0xff9a4a), hex(0xffe2a8), glow(lamp.x, 1.4));
      if (o.y < hall + .5 + snow * 2.2) b = ice(.9 - o.x * .01);
    }
    c = mix(c, b, on * (.96 - smoothstep(1.5, 9., o.y + snow * 4.) * .96));
    c += hex(0xff9a4a) * glow(length((o + vec2(3, -2)) * vec2(.34, 1.)), 6.) * .14;
  }

  // Broken ice heaped up close to the eye.
  for (float i = 0.; i < 6.; i++) {
    vec2 spot = i < 1. ? at(44., 134.) : i < 2. ? at(-45., 131.) : i < 3. ? at(14., 143.) : i < 4. ? at(-78., 146.) : i < 5. ? at(66., 156.) : at(-26., 164.);
    vec2 size_ = i < 1. ? vec2(24, 17) : i < 2. ? vec2(17, 9) : i < 3. ? vec2(12, 6) : i < 4. ? vec2(36, 22) : i < 5. ? vec2(52, 22) : vec2(30, 11);
    vec2 u = p - look * (2.8 + i * .3) - spot;
    // Each heap casts a long shadow away from the sun.
    float drift_ = tex(vec2(u.x * 1.4 + i * 30., 4.), 60.).r * 5. - 4.;
    if (u.y > drift_) {
      c = mix(c, hex(0x233358), (1. - smoothstep(.5, 1., length(vec2((u.x - 4.) / size_.x, u.y / 5.)))) * .55);
      continue;
    }
    vec2 h = heap(u, size_, i + 2.);
    c = mix(c, ice(h.y + .04 - i * .02), h.x);
  }

  // Snow torn off the ground in long, soft sheets.
  vec2 w = turn(-.1) * (p - look * 4.);
  float gust = tex(vec2(w.x * .3 - t * 7., w.y * 1.2), 130.).r;
  float powder = tex(vec2(w.x * .55 - t * 13., w.y * 1.9 + gust * 14.), 82.).a;
  float blow = smoothstep(.56, 1.02, gust * .55 + powder * .52 + smoothstep(96., 180., bank) * .28);
  return mix(c, mix(hex(0x7085b8), hex(0xd6e2f6), blow), blow * .62 * smoothstep(50., 104., bank));
}`,
  thumb: [0.86, -36],
  scene: {
    sky: "#0a0d24 #1b1e58 #3430a0 #5f52d6 #9586f0 #ffc6da",
    seed: 151,
    grain: [0.35, 1.5],
    fold: 26,
    drift: [1.1, 0.05],
    level: 0,
    world: {
      x: -64,
      y: 53,
      r: 45,
      colors: "#1b1e58 #5c4c70 #98789a #d6b0bc #ffffff",
      sun: [0.62, 0.5],
      belts: 0.6,
      glow: 0.24,
    },
    land: {
      colors: "#233358 #43588a #7085b8 #a3b5de #ffffff",
      y: 104,
      drop: 12,
    },
    motes: {
      colors: "#ffffff #d6e2f6 #a3b5de",
      shape: "flake",
      count: 115,
      drift: [6.5, 3.4],
    },
  },
};
export default look;
