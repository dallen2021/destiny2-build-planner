import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: [
    "#0d0a10 #2a1512 #5a2a18 #96481f #c97530 #e8a548 #f7cf7e #fff0c4",
    "#240c10 #571a16 #8f2c1c #c04a28 #e2764a #f7b48c",
    "#1c1a20 #3a353c #6a5f60 #a8927e #dcc4a0",
    "#2c4a4c #5c8a88 #a2c6bc #e4f2ea",
    "#28465e #4f83a4",
    "#ff5136 #ffd2a0",
  ],
  paint: `
const vec3 dust = vec3(.93, .67, .36);
float limb(vec2 p, vec2 a, vec2 b, float wide, float thin) {
  vec2 d = p - a, e = b - a;
  float h = clamp(dot(d, e) / dot(e, e), 0., 1.);
  return mix(wide, thin, h) - length(d - e * h);
}
vec3 red(float v) {
  return ramp(hex(0x240c10), hex(0x8f2c1c), hex(0xe2764a), hex(0xf7b48c), v);
}
vec3 pale(float v) {
  return ramp(hex(0x3a353c), hex(0x8a7466), hex(0xdcc4a0), hex(0xfff0c4), v);
}
vec3 frost(float v) {
  return ramp(hex(0x2c4a4c), hex(0x5c8a88), hex(0xe4f2ea), hex(0xffffff), v);
}
// Broken faces. The number belongs to the nearest one.
float facet(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  float near = 9., id = 0.;
  for (float y = -1.; y < 2.; y++)
    for (float x = -1.; x < 2.; x++) {
      vec2 o = vec2(x, y), k = cell + o, d = o + .1 + .8 * vec2(rnd(k + 3.), rnd(k + 17.)) - f;
      if (dot(d, d) < near) near = dot(d, d), id = rnd(k + 29.);
    }
  return id;
}
// Mesas in terraces. x is coverage, y the light, z how much ice lies on top.
vec3 cliff(vec2 p, float top, float seed) {
  vec3 made = vec3(0);
  for (float i = 0.; i < 3.; i++) {
    float rise = tex(vec2(p.x * .42 + i * 47., seed * 13. + i * 5.), 130.).r;
    // Flat tops: the height moves in steps and breaks sharply between them.
    float level = floor(rise * 9. + tex(vec2(p.x * 1.4, seed + i), 50.).r * .8) * 5.4 - 27.;
    float down = p.y - top - i * 6.5 - level - (tex(vec2(p.x * 2.2, seed + i * 3.), 34.).r - .5) * 2.6;
    if (down < 0.) continue;
    // Beds run level across the face. Gullies cut down through it.
    float bed = tex(vec2(p.x * .12 + i * 20., p.y * 2.6 + rise * 14.), 46.).r - .5;
    float cut_ = tex(vec2(p.x * 1.1, p.y * .5 + i * 9.), 52.).b, east = tex(vec2((p.x + 1.2) * 1.1, p.y * .5 + .5 + i * 9.), 52.).b;
    float v = .42 + bed * 1.35 + (cut_ - east) * 1.5 + (cut_ - .45) * .45 + (tex(p * 1.6 + i * 9., 30.).r - .5) * .3;
    v += (1. - smoothstep(.4, 1.8, down)) * .38 - smoothstep(1.8, 3.4, down) * (1. - smoothstep(3.4, 9., down)) * .12 - smoothstep(6., 30., down) * .14;
    made = vec3(1, v, (1. - smoothstep(.8, 2.2 + cut_ * 2., down)) * smoothstep(.46, .56, tex(vec2(p.x * .5 + i * 30., seed * 3.), 80.).a));
  }
  return made;
}
// A boulder lit from the upper left. x is coverage, y its light.
vec2 rock(vec2 d, vec2 r, float seed) {
  vec2 e = d / r;
  if (dot(e, e) > 1.9 || d.y > r.y * .5) return vec2(0);
  float in_ = 1. - length(vec2(pow(abs(e.x), 1.6), e.y)) + (tex(d * .8 + seed * 23., 40.).b - .5) * .45;
  if (in_ < -.2) return vec2(0);
  float side = facet(vec2(d.x * .2 + d.y * .06, d.y * .3 - d.x * .05) + seed * 7.) - .5;
  float bed = tex(vec2(d.x * .3 + seed * 11., d.y * 2.6 + d.x * .3), 36.).r - .5;
  return vec2(edge(in_ * r.y), .56 - e.y * .34 - e.x * .16 + side * .42 + bed * .5);
}
// Everything beyond the dunes.
vec3 beyond(vec2 p) {
  float base = 100. + place.y;
  vec2 q = p - look * .4;
  float low = clamp(q.y / base, 0., 1.);

  // Amber air, thick near the ground and thin enough for stars overhead.
  float haze = tex(q * vec2(.35, 1.3) + vec2(t * .7, 0), 190.).r - .5;
  float streak = tex(q * vec2(.3, 2.2) + vec2(t * 1.1, 50), 130.).a;
  float light = low * .86 + haze * .22 + glow(length((q - at(-60., 84.)) * vec2(.6, 1.)), 60.) * .16;
  vec3 c = ramp(hex(0x2a1512), hex(0x96481f), hex(0xe8a548), hex(0xfff0c4), light);
  c = mix(c, hex(0xf7cf7e), smoothstep(.54, .78, streak) * low * low * .5);
  // The Milky Way shows where the dust thins.
  vec2 k = turn(.5) * (q - at(2., 10.));
  float cloud = tex(k * vec2(1.2, .7) + 30., 110.).b - .5, knot = tex(k + 80., 90.).r - .5;
  float river = glow(k.x + knot * 18., 17.) * (1. - smoothstep(20., 70., q.y - place.y));
  float bright = river * (.62 + cloud * .5 + knot * .7);
  c = mix(c, hex(0xf7cf7e), clamp(bright, 0., 1.) * .3);
  c += stars(.4, 6., .6, 8., hex(0xfff0c4), hex(0xe4f2ea)) * river * .75;
  c += stars(.4, 12., .5, 6., hex(0xfff0c4), hex(0xe4f2ea)) * (1. - smoothstep(.3, .62, low)) * (.7 + river);

  // The Warmind's pyramid, cut by one deep channel.
  vec2 d = p - look * .9 - at(-37., 49.);
  float slope = (d.y + 1.5) * .92 - abs(d.x), notch = 1.7 + d.y * .035;
  if (slope > 0. && d.y < 60. && !(d.y < 2.6 && abs(d.x) < notch)) {
    float tier = floor(d.y / 4.6), run = rnd(vec2(tier, floor((d.x + tier * 3.) / 11.)));
    float v = (d.x < 0. ? .58 : .4) + (run - .5) * .1 - step(fract(d.y / 4.6), .16) * .07 + (tex(d * vec2(1., .4), 50.).r - .5) * .2;
    if (abs(d.x) < notch) v = d.x < 0. ? .16 : .3;
    if (abs(abs(d.x) - notch - .8) < .8) v += .12;
    vec3 s = ramp(hex(0x2a1512), hex(0x7a3a1c), hex(0xb87a42), hex(0xf7cf7e), v);
    c = mix(s, c, .08 + smoothstep(18., 60., d.y) * .5);
  }

  // Dunes and a wrecked gantry far across the basin.
  float crest = base - 3. - tex(vec2(p.x * .5 - look.x, 7.), 110.).r * 11.;
  if (p.y > crest) c = mix(c, mix(hex(0xc97530), hex(0xf7cf7e), .3 + haze + tex(p * vec2(.7, 2.), 60.).r * .5), .62);
  d = turn(-.62) * (p - look * 1.1 - at(108., 78.));
  if (abs(d.x) < 5. && abs(d.y) < 34.) {
    vec2 cell = fract(d / vec2(5., 5.)) - .5;
    if (abs(d.x) > 3.4 || abs(abs(cell.x) - abs(cell.y)) < .16 || abs(cell.y) > .4) c = mix(hex(0x5a2a18), hex(0xc97530), .4);
  }

  // Clovis Bray's old complex along the cliff top.
  d = p - look * 1.5 - at(27.5, 98.);
  vec3 shell = vec3(0);
  float on = 0.;
  float grit = tex(d * vec2(1.6, .5) + 20., 44.).r - .5, chip = tex(d * 1.3 + 60., 30.).b - .5;
  if (abs(d.x) < 40. && d.y > -52. && d.y < 12.) {
    float v = .7 + grit * .4 + chip * .16;
    // The relay mast: stacked dishes and drums.
    vec2 m = d - vec2(7.5, -36.);
    float mast = m.y < -8. ? .9 : m.y < -5.6 ? 2.6 : m.y < -3.6 ? 1.2 : 3.8 - step(fract(m.y / 1.6), .4) * .9;
    if (m.y > -13. && m.y < 0. && abs(m.x) < mast) on = 1., v = .42 - m.x * .07;
    if (length(m + vec2(0, 13)) < 1.3) on = 1., v = .9, shell = hex(0xff5136) * (.75 + .25 * sin(t * 1.6));
    // The main tower steps out as it goes down.
    float w = d.y < -33. ? 7. : d.y < -18. ? 9.2 : 11.6;
    vec2 e = d - vec2(7.5, 0);
    if (d.y > -36. && abs(e.x) < w) {
      on = 1.;
      v = .74 - e.x / w * .22 + grit * .42 + chip * .16;
      if (d.y < -35. || abs(d.y + 32.4) < .5 || abs(d.y + 17.4) < .5) v += .22;
      if (abs(d.y + 28.5) < 1.6 && fract(e.x / 4.7 + .5) > .24) v = .1 + step(.86, rnd(vec2(floor(e.x / 4.7 + .5), 3.))) * .8;
      if (abs(d.y + 23.) < 1. && abs(e.x) < 6.6) v = .16;
      if (d.y > -14. && d.y < -3. && fract(e.x / 5.8) < .3) v -= .3;
      if (abs(d.y + 11.) < .8 && fract(e.x / 5.8) > .42) v = .12;
    }
    // A hangar with a rounded back, and a drum tower beside it.
    vec2 h = d - vec2(-13., 0.);
    float arch = 1. - length(vec2(h.x / 13.5, min(0., h.y + 7.) / 14.));
    if (arch > 0. && d.y < 12. && h.x < 9.5) {
      on = 1.;
      v = .62 - h.x * .012 - h.y * .012 + arch * .22 + grit * .4 - step(fract(h.x / 4.5), .12) * .14;
      float r = length((h - vec2(-3.5, -9.5)) * vec2(1., 1.1));
      if (abs(r - 3.1) < .8 && !(h.x > -2.6 && abs(h.y + 9.5) < 1.1)) v = .16;
      if (h.y > -4. && abs(h.x + 3.5) < 5.4) v = .1 + step(-3.2, h.y) * step(fract(h.y / 1.6), .4) * .12;
    }
    vec2 g = d - vec2(27., -4.);
    float drum = g.y < -14. ? 7.4 : g.y < -11.5 ? 6.2 : 4.4;
    if (g.y > -20. && g.y < 14. && abs(g.x) < drum) {
      on = 1.;
      v = .66 - g.x / drum * .34 + grit * .35;
      if (abs(g.y + 16.4) < 1.1 && fract(g.x / 1.9) > .3) v = .12;
    }
    if (shell == vec3(0)) shell = pale(v - .12);
    // Ice still clings to the ledges.
    if (on > 0. && abs(e.x) < w && abs(d.y + 17.) < tex(vec2(d.x * 2., 9.), 26.).r * 2.4) shell = frost(.8 - e.x * .02);
    c = mix(c, mix(shell, dust, .2 + smoothstep(-26., 6., d.y) * .3), on);
  }
  // A squat control tower under the pyramid.
  d = p - look * 1.5 - at(-45., 82.);
  float wide = d.y < 1. ? 4. : d.y < 6.5 ? 8. - max(0., d.y - 4.) * 1.1 : 4.6;
  if (d.y > -2.4 && d.y < 24. && abs(d.x) < wide) {
    float v = .6 - d.x / wide * .3 + (tex(d * vec2(1.4, .6), 40.).r - .5) * .4;
    if (d.y > 1.8 && d.y < 4. && fract(d.x / 1.8) > .28) v = .1;
    if (d.y > 8. && fract(d.y / 3.4) < .3) v -= .2;
    c = mix(pale(v - .12), dust, .3 + smoothstep(4., 20., d.y) * .3);
  }

  // Red mesas in two rows.
  vec3 s = cliff(p - look * 1.7, 101. + place.y, 3.);
  if (s.x > 0.) c = mix(mix(red(s.y), frost(.4 + s.y * .6), s.z), dust, .3 + smoothstep(102., 122., p.y - place.y) * .3);
  float fog = tex((p - look * 1.9) * vec2(.4, 1.2) - vec2(t * 2., 0), 140.).r;
  c = mix(c, dust, smoothstep(.4, .8, fog) * smoothstep(92., 112., p.y - place.y) * .6);

  // A freight line crosses on heavy piers. The train takes its time.
  vec2 b = p - look * 2.2;
  float deck = b.y - at(0., 117.).y;
  for (float i = 0.; i < 5.; i++) {
    vec2 u = b - at(-79. + i * 41.5, 113.);
    float half_ = 3.1 + max(0., u.y) * .085 + step(u.y, 1.6) * 1.1;
    if (u.y < -1.6 || u.y > 32. || abs(u.x) > half_) continue;
    float v = .6 - u.x / half_ * .28 + (tex(u * vec2(1.4, .7) + i * 30., 40.).r - .5) * .55;
    vec3 wall = ramp(hex(0x1c1a20), hex(0x6a5f60), hex(0xa8927e), hex(0xdcc4a0), v);
    if (u.y > 7. && u.y < 17. && abs(u.x) < 2.2) wall = mix(hex(0x28465e), hex(0x4f83a4), v);
    if (u.y > 3. && u.y < 4.2) wall *= .6;
    c = mix(wall, dust, .1 + smoothstep(12., 32., u.y) * .5);
  }
  if (deck > -7. && deck < 0.) {
    float ride = b.x + t * 2.2, car = floor(ride / 17.), x = fract(ride / 17.) * 17. - 8.5, kind = rnd(vec2(mod(car, 23.) * 7.3, 41.));
    float tall = kind < .3 ? 0. : kind < .55 ? 4.6 : kind < .75 ? 5.8 : 3.;
    if (abs(x) < 7.4 && deck > -tall && deck < -.9) {
      float v = .62 - x * .018 + (tex(vec2(x * 2. + car * 30., deck * 2.), 40.).r - .5) * .4 - step(fract(x / 2.4), .16) * .16;
      vec3 paint_ = kind < .55 ? pale(v) : kind < .75 ? mix(hex(0x28465e), hex(0x6d9fb8), v) : red(v * .85);
      if (deck < -tall + .9) paint_ = pale(v + .2);
      if (kind > .55 && kind < .75 && abs(deck + 3.2) < .7 && abs(x) < 5.5) paint_ = pale(.8);
      c = mix(paint_, dust, .16);
    } else if (tall > 0. && abs(x) < 8. && deck > -1.) c = hex(0x1c1a20);
  }
  if (deck >= 0. && deck < 4.6) {
    float v = deck < .9 ? .78 : .34 + (tex(b * vec2(1., .7), 40.).r - .5) * .4 - step(fract(b.x / 7.), .1) * .14 - step(3.6, deck) * .16;
    c = ramp(hex(0x1c1a20), hex(0x3a353c), hex(0x6a5f60), hex(0xdcc4a0), v);
  }
  return c;
}
vec3 scene(vec2 p) {
  vec3 c = vec3(-1);
  // Near ground: red dunes, their steep sides in shade.
  for (float i = 2.; i >= 0.; i--) {
    vec2 u = p - look * (2.6 + i * .7);
    float swell = tex(vec2(u.x * .55 + i * 70., i * 17.), 120.).r, next = tex(vec2((u.x + 2.5) * .55 + i * 70., i * 17.), 120.).r;
    float down = u.y - place.y - 122. - i * 15. + (swell - .5) * (34. - i * 5.);
    if (down < 0.) continue;
    float side = clamp((next - swell) * 13., -1., 1.) * (1. - smoothstep(4., 20., down));
    float roll = tex(u * vec2(.6, 1.5) + i * 33., 80.).r - tex(u * vec2(.6, 1.5) + i * 33. + vec2(1.5, 2.5), 80.).r;
    // Wind ripples, broken up so that none runs for long.
    float bend = tex(u * vec2(.7, 1.2) + i * 40., 70.).r, wave = sin((down * (2.1 - i * .3) + bend * 34. - u.x * .12));
    float grain_ = tex(u * vec2(1., 1.7), 30.).b - .5, patch_ = tex(u * vec2(.5, 1.6) + 60. + i * 20., 90.).a;
    float v = .5 + side * .2 + roll * 1.2 + wave * .08 * smoothstep(1., 8., down) + grain_ * .28 + (1. - smoothstep(0., 1.8, down)) * .2 - smoothstep(4., 36., down) * .12 - i * .03;
    vec3 sand = red(v);
    // Old ice shows where the sand has blown away.
    float ice_ = smoothstep(.66, .7, patch_ + grain_ * .04) * smoothstep(3., 6., down);
    sand = mix(sand, frost(.62 + roll * 2. + grain_ * .3 + (1. - smoothstep(.67, .72, patch_)) * .3), ice_);
    sand = mix(sand, red(.2), smoothstep(.62, .65, patch_) * (1. - smoothstep(.65, .68, patch_)) * smoothstep(3., 6., down) * .6);
    c = mix(sand, dust, .26 - i * .12);
    break;
  }

  if (c.x < 0.) c = beyond(p);

  // Freight boxes from the old site, half swallowed by the sand.
  for (float i = 0.; i < 5.; i++) {
    vec4 k = i < 1. ? vec4(-31., 137., .7, .3) : i < 2. ? vec4(42., 141., -.6, -.25) : i < 3. ? vec4(7., 156., .4, .1) : i < 4. ? vec4(-74., 148., -.8, .2) : vec4(86., 150., .6, -.2);
    vec2 u = p - look * 3.3 - at(k.x, k.y);
    if (dot(u, u) > 150.) continue;
    float sink = 3. - tex(vec2(u.x * 1.4 + i * 50., 3.), 50.).r * 4.;
    vec3 box = solid(turn(k.w) * u, i == 2. ? vec3(9, 2.6, 5) : vec3(7.5, 3.8, 4.2), k.z, .5);
    if (box.y < .5 || u.y > sink + .6) continue;
    float worn = tex(u * 1.4 + i * 30., 34.).r - .5;
    vec3 wall = i == 1. || i == 3. ? mix(hex(0x28465e), hex(0x7fb0c4), box.x + worn * .6) : pale(box.x * .9 + .12 + worn * .5);
    if (box.z > .86) wall = mix(wall, pale(.3 + box.x), .7);
    c = mix(wall, red(.42), smoothstep(sink - 3., sink + .6, u.y + worn * 3.));
  }
  // Wind carved boulders, pale on red.
  for (float i = 0.; i < 8.; i++) {
    vec2 spot = i < 1. ? at(-44., 148.) : i < 2. ? at(27., 133.) : i < 3. ? at(56., 136.) : i < 4. ? at(-15., 145.) : i < 5. ? at(-62., 137.) : i < 6. ? at(48., 163.) : i < 7. ? at(-34., 168.) : at(104., 142.);
    float k = rnd(vec2(i, 44));
    vec2 u = p - look * (3. + i * .12) - spot, r = vec2(6. + k * 6., 3.6 + k * 3.) * (i > 4. ? 1.6 : 1.);
    if (u.y > r.y * .3 && u.y < r.y * .3 + 3.) c = mix(c, red(.08), (1. - smoothstep(.6, 1., abs(u.x - 2.) / r.x)) * .6);
    vec2 h = rock(u, r, i + 3.);
    if (h.x > 0.) c = mix(c, i == 1. || i == 4. || i == 6. ? red(h.y + .06) : mod(i, 3.) < 1. ? frost(h.y * .9) : pale(h.y), h.x);
  }
  // Dead trees, bleached and twisted by the wind.
  for (float i = 0.; i < 3.; i++) {
    vec2 u = p - look * 3.6 - (i < 1. ? at(-42., 141.) : i < 2. ? at(38., 151.) : at(72., 143.));
    if (i == 1.) u.x = -u.x;
    u /= i < 1. ? 1. : i < 2. ? .8 : 1.1;
    if (abs(u.x) > 14. || u.y > 5. || u.y < -32.) continue;
    u.x += (tex(vec2(u.y * 1.6, i * 9.), 40.).r - .5) * 5.;
    float wood = max(limb(u, vec2(1, 4), vec2(-1, -9), 2.8, 1.8), limb(u, vec2(-1, -9), vec2(3, -20), 1.8, .8));
    wood = max(wood, max(limb(u, vec2(3, -19), vec2(1, -27), .9, .5), limb(u, vec2(-1, -9), vec2(-7, -17), 1.3, .5)));
    wood = max(wood, max(limb(u, vec2(2, -16), vec2(9, -21), .9, .5), limb(u, vec2(0, 2), vec2(-6, 4), 1.4, .6)));
    if (wood > 0.) c = pale(.62 - u.x * .05 + (tex(u * vec2(3.4, .7) + i * 20., 34.).r - .5) * 1.6 - step(wood, .45) * .22);
  }

  // Sand on the wind, thickest along the ground.
  vec2 w = p - look * 4.2;
  w.x += t * 9.;
  float gust = tex(w * vec2(.3, .9), 150.).r, sheet = tex(vec2(w.x * .5 + gust * 40., w.y * 1.5 + gust * 22.), 110.).a;
  float cover = smoothstep(.56, .9, sheet * .7 + gust * .42 + smoothstep(90., 176., p.y - place.y) * .1 - .06) * smoothstep(60., 116., p.y - place.y);
  return mix(c, mix(hex(0xc97530), hex(0xf7cf7e), sheet), cover * .5);
}`,
  thumb: [0.86, -40],
  scene: {
    sky: "#2a1512 #5a2a18 #96481f #c97530 #e8a548 #f7cf7e",
    seed: 420,
    grain: [0.35, 1.5],
    fold: 26,
    drift: [2.1, 0.1],
    level: 0.12,
    world: {
      x: -58,
      y: 74,
      r: 11,
      colors: "#c97530 #e8a548 #f7cf7e #fff0c4 #fff0c4",
      sun: [0, -0.3],
      belts: 0.12,
      glow: 0.5,
    },
    land: {
      colors: "#240c10 #571a16 #8f2c1c #c04a28 #f7b48c",
      y: 98,
      drop: 26,
    },
    motes: {
      colors: "#ffc27a #ff935a #ffe5b0",
      shape: "petal",
      count: 95,
      drift: [-4.6, 0.5],
    },
  },
};
export default look;
