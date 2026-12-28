import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: [
    "#050810 #0c0a22 #1a1440 #33225f #553a86 #7f5cb0 #b18fd6 #e6cdf4",
    "#1c0a16 #46142a #7d1f35 #bd3340 #ee6a4e #ffb27c #ffe9c4",
    "#5a1c5c #a92f8c #ea5cb8 #ff9fdc #ffe0f6",
    "#07202e #0d4a5a #178a92 #45cfc4 #b2fbe6",
    "#1c2c74 #3b5be0 #8fb4ff",
  ],
  paint: `
// Rounded signs in bright, playful shapes. One cell holds one stroke.
vec3 panel(vec2 p, vec2 r, float seed, vec3 field, vec3 mark, vec3 other) {
  vec2 g = p / 4.1 + seed * 3.37;
  g.y += floor(t * .11 + seed * .3) * 2.;
  vec2 cell = floor(g), f = fract(g) - .5;
  float kind = rnd(cell + seed), way = rnd(cell + seed + 40.) > .5 ? 1. : -1.;
  // Most cells carry two bends, so strokes run on from cell to cell.
  float arc = min(length(f - vec2(.5 * way, .5)), length(f + vec2(.5 * way, .5)));
  float stroke = kind < .74 ? .19 - abs(arc - .5) : kind < .86 ? .36 - length(f) : .19 - min(abs(f.x), abs(f.y));
  vec3 c = mix(field, rnd(cell + seed + 9.) > .72 ? other : mark, step(0., stroke));
  // Uneven light from behind, and a brighter rim.
  float rim = 1. - smoothstep(0., 1.2, min(r.x - abs(p.x), r.y - abs(p.y)));
  return c * (.86 + .2 * tex(p + seed * 20. + t * .5, 40.).r) + rim * .08;
}
float slabs(vec2 p, vec2 r, float round_) {
  vec2 d = abs(p) - r + round_;
  return round_ - length(max(d, 0.)) - min(max(d.x, d.y), 0.);
}
// A row of towers in haze. air is the color they sink into.
vec4 skyline(vec2 p, float wide, float top, float rise, float seed) {
  float lot = floor(p.x / wide), a = rnd(vec2(lot, seed)), b = rnd(vec2(lot, seed + 3.));
  float x = p.x - (lot + .5) * wide - (b - .5) * wide * .2, half_ = wide * (.3 + b * .17);
  float y = p.y - top - (1. - a) * rise;
  // Crowns: stepped, sloped or carrying a core.
  half_ *= y < 3. ? (b < .4 ? .55 : .8) : 1.;
  if (b > .7) y -= abs(x) * .35;
  if (y < 0. || abs(x) > half_) return vec4(0);
  vec2 pane = vec2(floor(x / 1.05), floor(y / 1.6));
  float lit = rnd(pane + lot * 7. + seed), floor_ = rnd(vec2(pane.y, lot + seed));
  float glass = step(fract(x / 1.05), .62) * step(fract(y / 1.6), .55);
  float on = glass * step(.78 - floor_ * .3, lit) * step(3., y);
  // One long strip of light up some of the faces.
  float strip = step(.5, a) * step(abs(x - half_ * (b > .5 ? .55 : -.5)), .7) * step(4., y) * step(y, 34. * a);
  return vec4(1, .5 - x / half_ * .24, on * (.6 + .4 * lit), strip * (b > .5 ? 1. : -1.));
}
vec3 scene(vec2 p) {
  vec2 q = p - look * .4;
  float base = 116. + place.y, low = clamp(q.y / base, 0., 1.);

  // Storm cloud over Neptune, torn open where the moonlight gets in.
  vec2 w = q * vec2(.5, 1.25) + vec2(t * .8, 0);
  float roll = tex(w * .8, 200.).r, fold = tex(w + roll * 30. + 50., 150.).b, thin_ = tex(w * 1.6 + fold * 16., 80.).a;
  float edge_ = fold - tex(w + roll * 30. + vec2(52, 3), 150.).b;
  float gap = glow(length((q - at(16., 20.)) * vec2(.6, 1.)) + (roll - .5) * 60., 26.);
  float air = .1 + low * low * .52 + (roll - .5) * .3 + (thin_ - .5) * .22 + edge_ * 1.1 + gap * .38;
  vec3 c = ramp(hex(0x0c0a22), hex(0x33225f), hex(0x7f5cb0), hex(0xe6cdf4), air);
  c = mix(c, ramp(hex(0x46142a), hex(0xa92f8c), hex(0xee6a4e), hex(0xffb27c), low * .7 + (thin_ - .5) * .5), smoothstep(.45, 1., low) * smoothstep(.35, .7, thin_ * .6 + roll * .5) * .5);
  // City light on the underside of the cloud.
  c += hex(0x178a92) * glow(length((q - at(-52., 78.)) * vec2(.8, 1.)), 34.) * .12;

  // Far towers, half lost in violet haze.
  vec3 haze = mix(hex(0x7f5cb0), hex(0xea5cb8), .25 + .3 * tex(vec2(p.x * .3, 8.), 90.).r);
  vec4 s = skyline(p - look * .9, 6.2, 66. + place.y, 34., 3.);
  if (s.x > 0.) c = mix(mix(hex(0x1a1440), hex(0x553a86), s.y) + s.z * hex(0xb18fd6) * .45, haze, .34 + smoothstep(66., 112., p.y - place.y) * .5);
  s = skyline(p - look * 1.3, 9.4, 58. + place.y, 40., 11.);
  if (s.x > 0.) {
    vec3 wall = mix(hex(0x0c0a22), hex(0x553a86), s.y) + s.z * mix(hex(0xb18fd6), hex(0xffb27c), rnd(floor(p / 9.4)));
    wall = mix(wall, s.w > 0. ? hex(0x45cfc4) : hex(0xea5cb8), abs(s.w) * .85);
    c = mix(wall, haze, .16 + smoothstep(64., 118., p.y - place.y) * .62);
  }

  // The arena, a glowing bowl, with a column of light standing in it.
  vec2 a = p - look * 1.7 - at(-34., 112.);
  float pulse = .85 + .15 * sin(t * .7), rays = tex(vec2(a.x * 3., a.y * .16 + t * 2.), 60.).r;
  if (a.y < 0.) c += hex(0xb18fd6) * (glow(a.x, 1.7) * .95 + glow(a.x, 6.5) * .34 * (.6 + rays)) * pulse * smoothstep(-128., -30., a.y);
  c += hex(0xee6a4e) * glow(length(a * vec2(.62, 1.2)), 19.) * .62;
  vec2 e = a / vec2(18.5, 5.);
  float bowl = length(e);
  if (abs(a.x) < 18.5 && a.y > -.3 && a.y < 8.5 + sqrt(max(0., 1. - e.x * e.x)) * 4.) {
    vec2 cell = vec2(floor(asin(clamp(e.x, -1., 1.)) * 14.), floor(a.y / 1.6));
    float v = .5 + (1. - abs(e.x)) * .4 - a.y * .035 + (rnd(cell) - .5) * .3;
    c = ramp(hex(0x46142a), hex(0xbd3340), hex(0xee6a4e), hex(0xffe9c4), v);
  }
  if (bowl < 1.) c = mix(ramp(hex(0xee6a4e), hex(0xffb27c), hex(0xffe9c4), hex(0xffe0f6), 1.2 - bowl + (rays - .5) * .4), hex(0xbd3340), smoothstep(.86, .98, bowl) * .6);
  float core = 5.4 - length(a * vec2(1., .85) + vec2(0, 1.));
  if (core > 0. && a.y < 1.5) {
    float rib = fract(asin(clamp(a.x / 5.6, -1., 1.)) * 2.2);
    c = mix(hex(0x1a1440), hex(0x7f5cb0), clamp(.3 - a.x * .07 + step(rib, .3) * .4 - core * .02, 0., 1.));
    if (abs(a.x) < 1.2) c = mix(hex(0xb18fd6), hex(0xffffff), pulse);
  }

  // Closer blocks shoulder in from both sides, dark red and teal.
  for (float i = 0.; i < 6.; i++) {
    vec3 lot = i < 1. ? vec3(-70., 78., 12.) : i < 2. ? vec3(-57., 90., 8.) : i < 3. ? vec3(60., 48., 15.) : i < 4. ? vec3(24., 104., 8.5) : i < 5. ? vec3(100., 60., 18.) : vec3(-98., 62., 13.);
    vec2 u = p - look * (2. + i * .1) - at(lot.x, lot.y);
    float wide = lot.z, crown = i == 2. || i == 4. ? 7. : 4.;
    if (abs(u.x) > wide + 3. || u.y < -9.) continue;
    // Plant and tanks on the roof.
    float kit = rnd(vec2(floor(u.x / 3.4), i + 60.));
    bool roof = u.y < 0. && u.y > -kit * 6. + 1.5 && abs(u.x) < wide - 2.;
    if (abs(u.x) < wide - (u.y < crown && u.y >= 0. ? 0. : 1.) && u.y >= 0. || roof) {
      vec2 bay = floor(u / vec2(5.2, 4.2));
      vec2 f = fract(u / vec2(5.2, 4.2));
      float worn = tex(u * vec2(1.2, .5) + i * 30., 46.).r - .5, storey = rnd(vec2(bay.y, i + 5.));
      float v = .4 - u.x / wide * .2 + worn * .5 - step(f.y, .16) * .16 - step(f.x, .08) * .1 + (u.y < 1. ? .3 : 0.);
      vec3 wall = i == 1. || i == 4. ? ramp(hex(0x07202e), hex(0x0d4a5a), hex(0x178a92), hex(0x45cfc4), v * .8) : ramp(hex(0x1c0a16), hex(0x46142a), hex(0x7d1f35), hex(0xee6a4e), v * .9);
      if (roof) wall = mix(hex(0x0c0a22), hex(0x553a86), .3 + kit * .4 - u.x * .01);
      // Rows of blinds, most of them lit from inside.
      bool pane = !roof && u.y > crown && f.y > .34 && f.y < .86 && f.x > .12 && f.x < .92 && storey > .35;
      if (pane) {
        float lamp = rnd(bay + i * 13.);
        wall = lamp > .5 ? mix(hex(0xffb27c), hex(0xffe9c4), rnd(vec2(floor(u.x * 1.4), bay.y))) * (.72 + lamp * .28) : hex(0x1a1440);
        if (fract(u.y / 1.05) < .4) wall *= .62;
      }
      c = mix(wall, haze, smoothstep(24., 70., u.y) * .5 + .05);
    }
  }

  // The big sign on the right, hung on a red housing.
  vec2 b = p - look * 2.5 - at(33., 86.);
  vec2 board = vec2(12., 10.5);
  c += hex(0xea5cb8) * glow(max(0., -slabs(b, board, 3.)), 9.) * .4;
  if (abs(b.x - 1.) < 17. && b.y > -14. && b.y < 21. + step(b.x, 6.) * 4.) {
    float worn = tex(b * 1.1 + 70., 40.).r - .5, seam = step(fract(b.x / 5.6 + .3), .1) + step(fract(b.y / 7. + .1), .09);
    c = ramp(hex(0x1c0a16), hex(0x7d1f35), hex(0xbd3340), hex(0xee6a4e), .52 - b.x * .012 - b.y * .012 + worn * .4 - seam * .14 + (b.y < -13. ? .4 : 0.));
    float in_ = slabs(b, board, 2.6);
    if (in_ > -1.5) c = hex(0x1c0a16);
    if (in_ > 0.) c = panel(b, board, 2., hex(0xf07cc8), hex(0xffe0f6), hex(0x45cfc4));
    vec2 vent = vec2(mod(b.x, 6.8) - 3.4, b.y - 15.5);
    if (abs(vent.x) < 2.6 && abs(vent.y) < 1.8) c = fract(b.y / 1.2) < .5 ? hex(0x46142a) : hex(0xffb27c);
  }
  // Hoops of white light beside it.
  for (float i = 0.; i < 2.; i++) {
    vec2 h = p - look * 2.5 - at(54.5, 79. + i * 14.);
    float r = length(h);
    c += hex(0x3b5be0) * glow(r - 3.6, 2.6) * .55;
    if (abs(r - 3.6) < .7) c = hex(0xe6cdf4);
  }

  // Air traffic keeps to two slow lanes.
  for (float i = 0.; i < 12.; i++) {
    float lane = mod(i, 2.), way = lane < 1. ? 1. : -1., k = rnd(vec2(i, 91));
    vec2 car = vec2(mod(k * 320. + t * way * (3.5 + lane * 2.), 320.) - 120., (lane < 1. ? 57. : 71.) + k * 5. + place.y);
    vec2 u = p - look * 1.5 - car;
    if (abs(u.y) < .5 && abs(u.x) < 1.3) c = u.x * way > .4 ? hex(0xffe9c4) : u.x * way < -.6 ? hex(0xee6a4e) : hex(0x1a1440);
  }

  // Haze settles in the streets, colored by whatever burns below.
  float mist = tex((p - look * 2.6) * vec2(.45, 1.) + vec2(t * 1.2, 0), 130.).r;
  float deep = smoothstep(100., 136., p.y - place.y + (mist - .5) * 36.);
  c = mix(c, ramp(hex(0x33225f), hex(0xa92f8c), hex(0xea5cb8), hex(0xffb27c), .2 + mist * .6 - abs(p.x + 10.) * .003), deep * .62);

  // Rooftops underfoot.
  for (float i = 0.; i < 6.; i++) {
    vec3 lot = i < 1. ? vec3(-38., 137., 15.) : i < 2. ? vec3(33., 131., 17.) : i < 3. ? vec3(-2., 151., 25.) : i < 4. ? vec3(-85., 143., 27.) : i < 5. ? vec3(92., 146., 38.) : vec3(168., 141., 32.);
    vec2 u = p - look * 3.8 - at(lot.x, lot.y);
    float wide = lot.z, back = 6. + i * .5;
    // A flat roof seen from above, then the wall below it.
    float up = clamp(-u.y / back, 0., 1.), half_ = wide - up * 3.5;
    if (abs(u.x) > half_ || u.y < -back - 5.) continue;
    float worn = tex(u * vec2(1.1, 1.6) + i * 40., 44.).r - .5;
    float unit_ = rnd(vec2(floor(u.x / 5.), i + 31.));
    if (u.y < -back) {
      if (unit_ < .55 || u.y < -back - unit_ * 4.6 || fract(u.x / 5.) > .8) continue;
      c = mix(hex(0x0c0a22), hex(0x553a86), .35 + worn - step(.5, fract(u.y)) * .2);
      if (unit_ > .9 && u.y < -back - 3.4) c = mix(hex(0x7d1f35), hex(0xee6a4e), .5 + .5 * sin(t * 1.4 + i));
      continue;
    }
    if (u.y < 0.) {
      vec2 tile = floor(vec2(u.x / (1. - up * .1) / 4.6, u.y / 2.4));
      float rim = min(half_ - abs(u.x), min(-u.y, u.y + back));
      c = ramp(hex(0x0c0a22), hex(0x1c0a16), hex(0x46142a), hex(0x7d1f35), .42 + worn * .9 + (rnd(tile + i) - .5) * .4);
      if (rim < .9) c = mix(hex(0x7d1f35), hex(0xee6a4e), .3 + worn + (u.x < 0. ? .3 : 0.));
      if (rnd(tile + i * 3. + 20.) > .9 && rim > 1.) c = mix(c, hex(0xffb27c), step(fract(u.x * .6), .5) * .7);
    } else {
      vec2 bay = floor(vec2(u.x / 6., u.y / 5.)), f = fract(vec2(u.x / 6., u.y / 5.));
      float v = .5 - u.x / wide * .16 - u.y * .012 + worn * .5 - step(f.y, .12) * .16;
      c = ramp(hex(0x0c0a22), hex(0x1c0a16), hex(0x7d1f35), hex(0xee6a4e), v);
      if (rnd(bay + i * 5.) > .45 && abs(f.x - .5) < .36 && f.y > .36 && f.y < .8) c = fract(u.y / 1.25) < .45 ? hex(0x7d1f35) : mix(hex(0xee6a4e), hex(0xffe9c4), rnd(bay + 2.));
      vec2 k = u - vec2(i < 1. ? 1. : i < 2. ? -3. : i < 3. ? 9. : i < 4. ? 4. : -14., 10.);
      vec2 z = i == 2. ? vec2(6., 7.) : vec2(8.5, 6.5);
      float in_ = slabs(k, z, i == 2. ? 5. : 2.2);
      c += (i == 1. || i == 2. ? hex(0x45cfc4) : hex(0xea5cb8)) * glow(max(0., -in_), 4.) * .35;
      if (in_ > -1.) c = hex(0x0c0a22);
      if (in_ > 0.) c = i == 1. ? panel(k, z, 5., hex(0x178a92), hex(0xb2fbe6), hex(0xea5cb8)) : i == 2. ? panel(k, z, 9., hex(0x1c2c74), hex(0x45cfc4), hex(0x8fb4ff)) : panel(k, z, 7. + i, hex(0xc946a4), hex(0xffb0e2), hex(0xffe9c4));
    }
  }
  return c;
}`,
  thumb: [0.86, -40],
  scene: {
    sky: "#0c0a22 #1a1440 #33225f #553a86 #a92f8c #ee6a4e",
    seed: 471,
    grain: [0.45, 1.2],
    fold: 34,
    drift: [1.1, 0],
    level: 0.02,
    world: {
      x: -34,
      y: 108,
      r: 17,
      colors: "#46142a #bd3340 #ee6a4e #ffb27c #ffe9c4",
      sun: [0, -0.5],
      belts: 0.2,
      glow: 0.4,
    },
    land: {
      colors: "#0c0a22 #1a1440 #33225f #7d1f35 #ffb27c",
      y: 72,
      drop: 46,
      towers: true,
    },
    motes: {
      colors: "#8ff5e4 #ffcf9a #ff9fdc",
      shape: "spark",
      count: 80,
      drift: [-0.3, 2.6],
    },
  },
};
export default look;
