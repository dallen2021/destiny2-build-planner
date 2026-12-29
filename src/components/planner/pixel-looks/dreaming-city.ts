import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: [
    "#070a1c #12153a #252660 #453f8c #7062b0 #a58fd0 #d9bfe6",
    "#0c2b3c #1c5566 #3d8c94 #7cc3bf #bfeadd #f2fff6",
    "#1f2f57 #3f5a8a #6d8fb4 #a3c3d6 #dbeaf0",
    "#14121f #2e2934 #564a4c #857066 #b59d84 #dcc9a8",
    "#4f2a18 #8f5220 #cf8a2c #f3c860",
    "#0b1d5c #1a3fa8 #3f7fe0 #9cc8ff",
  ],
  paint: `
// Laid over each other from far to near, so every part returns light and coverage.
// Cliffs: tall columns of rock with worn, mossy heads.
vec3 cliff(vec2 p, float top, float seed) {
  if (p.y < top - 26.) return vec3(0);
  float slab = floor(p.x / 5.3 + (tex(p + seed, 80.).r - .5) * 1.4);
  float crest = top - (tex(vec2(p.x * .8, seed * 31.), 120.).r - .5) * 26. - rnd(vec2(slab, seed)) * 5. - tex(vec2(p.x, seed * 9.), 24.).b * 2.4;
  float down = p.y - crest;
  if (down < -.5) return vec3(0);
  // Broken into blocks: each has a lit face, a shaded face and a dark crack.
  vec2 bent = p + (tex(p * .8 + seed, 60.).ra - .5) * 6.;
  float col = bent.x / 3.1, line = bent.y / (6. + 5. * rnd(vec2(floor(col), seed))) + rnd(vec2(floor(col), seed + 8.));
  float luck = rnd(vec2(floor(col), floor(line)) + seed), f = fract(col);
  vec2 q = vec2(p.x, p.y * .5) + seed * 13.;
  float a = tex(q, 38.).g, b = tex(q + vec2(.8, .5), 38.).g, grit = tex(p * vec2(1.3, 1.) + seed, 34.).b;
  float light = .4 + (b - a) * 1.2 + (grit - .45) * .5 + (luck - .5) * .22 + (f < .3 + luck * .3 ? .13 : -.08) - (f > .86 ? .14 : 0.);
  light += (fract(line) < .1 ? .12 : 0.) - (fract(line) > .92 ? .16 : 0.) - smoothstep(2., 46., down) * .2;
  float moss = smoothstep(.1, .5, 1.1 - down * .22 + (grit - .5) * 2.2);
  return vec3(clamp(light + moss * .16, 0., 1.), edge(down), moss);
}
vec3 rock(vec3 k) {
  vec3 bare = ramp(hex(0x14121f), hex(0x564a4c), hex(0xb59d84), hex(0xdcc9a8), k.x);
  return mix(bare, ramp(hex(0x2e2934), hex(0x4f2a18), hex(0x8f5220), hex(0xcf8a2c), k.x * 1.1), k.z * .8);
}
// A wind bent tree under flat pads of golden leaves.
vec3 tree(vec3 c, vec2 d, float s, float seed) {
  if (abs(d.x) > s * 1.5 || d.y > .6 || d.y < -s * 2.1) return c;
  float up = -d.y / s, lean = rnd(vec2(seed, 1)) - .5;
  float bend = lean * up * up * .5 + sin(up * 4. + seed) * .09;
  float trunk = abs(d.x / s - bend) - .12 + up * .045;
  if (up < 1.4) c = mix(c, d.x / s < bend ? hex(0xb59d84) : hex(0x564a4c), edge(-trunk * s));
  float breeze = sin(t * .5 + seed) * .012;
  float best = 0., shade = 0.;
  for (float i = 0.; i < 6.; i++) {
    float a = rnd(vec2(seed, i + 11.)), b = rnd(vec2(seed, i + 21.));
    float h = .82 + i * .19;
    vec2 e = vec2(d.x / s - lean * h * h * .5 - (a - .5) * (1.7 - i * .2) - breeze * h, up - h) / vec2(.62 - i * .05, .17 + b * .06);
    float leaf = tex(d * 2.4 + seed * 7. + i * 5., 22.).b;
    float in_ = 1. - dot(e, e) + (leaf - .45) * 1.5;
    if (in_ > 0.) {
      best = 1.;
      shade = .46 + e.y * .3 - e.x * .16 + (leaf - .45) * .9 + (a - .5) * .12;
    }
  }
  return mix(c, ramp(hex(0x4f2a18), hex(0x8f5220), hex(0xcf8a2c), hex(0xf3c860), shade), best);
}
// Sapphire of the Reef: a six sided column with a cut point.
vec3 crystal(vec3 c, vec2 d, float w, float h, float lean, float seed) {
  d = turn(lean) * d;
  float up = -d.y, x = d.x / w;
  if (abs(x) > 1. || up > h || up < -3.) return c;
  float split = -.3 + rnd(vec2(seed, 1)) * .3, split2 = split + .75;
  float tip = up - (h - w * (x < split ? .2 + (split - x) * 1.9 : .2 + (x - split) * 1.1));
  if (tip > 0.) return c;
  float light = x < split ? .74 : x < split2 ? .42 : .2;
  // The cut faces near the point catch more sky.
  if (up > h - w * (1.5 + abs(x - split) * 1.6)) light += x < split ? .24 : .2;
  float vein = tex(d * vec2(1.3, .55) + seed * 11., 46.).g, cloud = tex(d * vec2(1., .6) + seed * 5., 60.).r;
  light += (cloud - .5) * .75 + smoothstep(.62, .8, vein) * .3 - (1. - smoothstep(0., h * .6, up)) * .24;
  light += (1. - smoothstep(0., .9, min(abs(x - split), abs(x - split2)) * w)) * .2;
  vec3 gem = ramp(hex(0x0b1d5c), hex(0x1a3fa8), hex(0x3f7fe0), hex(0x9cc8ff), light);
  gem = mix(gem, hex(0x453f8c), smoothstep(.5, .75, tex(d + seed * 3., 50.).a) * .5);
  float star = rnd(floor(d / .8) + seed);
  if (star > .985) gem = mix(gem, hex(0xf2fff6), .5 + .5 * sin(t * (1. + star) + star * 9e3));
  return gem;
}
vec3 mist(vec3 c, vec2 p, float top, float seed, float much) {
  if (p.y < top - 14.) return c;
  vec2 q = p * vec2(.5, 1.25) + vec2(t * (.35 + seed * .12) + seed * 50., seed * 30.);
  float puff = tex(q, 130.).b * .62 + tex(q * 1.1 + 9., 60.).r * .5;
  float lift = puff - tex(q + vec2(1.2, -2.2), 130.).b * .62 - tex(q * 1.1 + 9. + vec2(.8, -1.4), 60.).r * .5;
  float on = smoothstep(.0, 1., (p.y - top) / 16. + (puff - .58) * 2.4);
  return mix(c, ramp(hex(0x1f2f57), hex(0x3f5a8a), hex(0x8fc4cc), hex(0xdbeaf0), .42 + lift * 1.3 + puff * .3 - seed * .1), on * much);
}
vec3 scene(vec2 p) {
  p.y -= place.y;
  // The near ground first. What it hides is never drawn.
  vec2 k = p - look * 2.5, n = p - look * 3.6;
  float swing = smoothstep(26., 62., abs(k.x + 4.));
  float rise = smoothstep(14., 44., n.x) * 21. * (1. - smoothstep(50., 74., n.x)) + (1. - smoothstep(-70., -34., n.x)) * 12. + smoothstep(84., 130., n.x) * 14.;
  vec3 e = cliff(n + vec2(9, 0), 164. - rise + (tex(vec2((n.x + 9.) * .8, 62.), 120.).r - .5) * 18., 2.);
  vec3 m = e.y < 1. ? cliff(k, 146. - swing * 34. + (k.x > 0. ? 6. : 0.), 1.) : vec3(0);
  bool open = max(e.y, m.y) < 1.;
  // Night overhead, violet further down, pale teal where the mists begin.
  vec2 q = p - look * .4;
  float low = clamp((q.y - 4.) / 112., 0., 1.);
  vec3 sky = low < .55 ? ramp(hex(0x070a1c), hex(0x12153a), hex(0x252660), hex(0x453f8c), low / .55)
                       : ramp(hex(0x453f8c), hex(0x3f5a8a), hex(0x6d8fb4), hex(0xa3c3d6), (low - .55) / .45);
  vec3 c = sky;
  if (open && p.y < 116.) {
    float shy = (1. - smoothstep(.1, .62, low));
    c += stars(.3, 7., .3, 3., hex(0xf2fff6), hex(0x7062b0)) * shy * .7;
    c += stars(.6, 31., .5, 9., hex(0xf2fff6), hex(0xbfeadd)) * shy;
    // Green light smoulders behind violet cloud torn along the wind.
    float wind = tex(q * vec2(.3, .5) + vec2(t * .3, 0), 200.).r - .5;
    float ember = tex(q * vec2(.5, .9) + wind * 60. + vec2(0, 40. - t * .2), 230.).a, fine = tex(q * vec2(.6, 1.2) + wind * 50., 90.).g;
    float aurora = smoothstep(.36, .84, ember + fine * .16) * (.3 + .7 * glow(q.y - 34. - wind * 40., 34.));
    c = mix(c, ramp(hex(0x12153a), hex(0x0c2b3c), hex(0x1c5566), hex(0x3d8c94), aurora * 1.25), min(1., aurora * 1.3));
    float torn = tex(q * vec2(.34, 1.3) + vec2(t * .5, 60) + wind * 30., 170.).r + (tex(q * vec2(.8, 1.7) + vec2(t * .5, 0), 70.).b - .4) * .3;
    float cloud = smoothstep(.54, .78, torn);
    c = mix(c, ramp(hex(0x252660), hex(0x453f8c), hex(0x7062b0), hex(0xd9bfe6), (torn - .5) * 1.9 + low * .36), cloud * .75);
  }

  // Farthest: a wall of cliffs with water falling into the mist.
  vec2 w = p - look * .9;
  if (open && p.y > 60. && p.y < 130.) {
    vec3 far = cliff(w * 1.4 + vec2(40, 0), 128., 4.);
    if (far.y > 0.) {
      vec3 tone = ramp(hex(0x252660), hex(0x453f8c), hex(0x3f5a8a), hex(0x6d8fb4), far.x);
      float gully = floor(w.x / 17.), fall = step(.6, rnd(vec2(gully, 3))) * edge(1.3 - abs(fract(w.x / 17.) * 17. - 8.) + (tex(w, 20.).r - .5) * 2.);
      tone = mix(tone, hex(0xdbeaf0), fall * (.2 + .7 * tex(vec2(w.x * 3., w.y * .7 - t * 7.), 40.).b));
      c = mix(c, mix(tone, sky, .42), far.y);
    }
  }
  // Needles of the Awoken, each a slim blade.
  if (open && p.y > 40. && p.y < 125.) for (float i = 0.; i < 5.; i++) {
    vec2 s = p - look * 1.2 - vec2((i < 2. ? -67. + i * 13. : 56. + (i - 2.) * 17.) * place.x, 70. - rnd(vec2(i, 5)) * 16.);
    float wide = min(s.y * .09, 1.7) + smoothstep(30., 48., s.y) * 1.6;
    if (s.y > 0. && abs(s.x) < wide + .4)
      c = mix(c, mix(s.x < -wide * .1 ? hex(0xa3c3d6) : hex(0x3f5a8a), sky, .25 + s.y * .008), edge(wide - abs(s.x)) * (1. - smoothstep(106., 118., p.y)));
  }

  // The twin horned gate, with the light of its great dial.
  vec2 g = p - look * 1.35 - vec2(37. * place.x, 116.);
  float high = -g.y / 62.;
  if (open && abs(g.x) < 15. && high > 0. && high < 1.) {
    float out_ = 13. * (1. - .62 * high * high), gap = max(0., high - .5) * 11.;
    float in_ = min(out_ - abs(g.x), abs(g.x) - gap);
    vec2 o = g + vec2(0, 20);
    float eye = length(o * vec2(1., .86));
    if (in_ > -.3) {
      float side = g.x < 0. ? .68 : .34;
      float x = abs(g.x) / out_;
      side += (g.x < 0. ? 1. : -1.) * (x - .5) * .34 + (tex(g * 1.2, 50.).r - .5) * .2;
      side -= glow(in_ - 1.8, .5) * .16;
      in_ = min(in_, (high - .06 - (tex(p, 40.).b - .4) * .16) * 30.);
      vec3 bone = ramp(hex(0x252660), hex(0x7062b0), hex(0xbfeadd), hex(0xf2fff6), side);
      if (eye < 8.4) {
        // Rings of script turn inside the dial.
        float a = atan(o.y, o.x) + (eye > 5. ? t * .05 : -t * .08), band = floor(eye / 1.35);
        float glyph = step(.45, rnd(vec2(floor(a * (2. + band * 1.6)), band))) * step(.3, fract(eye / 1.35));
        bone = eye > 7.5 ? hex(0xf2fff6) : mix(hex(0x0c2b3c), hex(0x7cc3bf), glyph * .8 + glow(eye, 3.) * .5);
      } else if (abs(g.x) < 4.2 && high < .12 + .05 * sqrt(max(0., 1. - g.x * g.x / 17.6))) bone = hex(0x12153a);
      c = mix(c, mix(bone, sky, .2 + (1. - smoothstep(0., .45, high)) * .3), edge(in_));
    }
  }
  if (open) c = mist(c, p - look * 1.5, 108., 0., .8);

  // The great spire: a split blade around a dark throat, crowned with an open ring.
  vec2 s = p - look * 1.8 - vec2(-37. * place.x, 39.);
  float drop = s.y / 80.;
  if (open && drop > -.02 && drop < 1. && abs(s.x) < 19.) {
    float wide = 2.1 + 6.1 * pow(max(drop, 0.), .42) + 8.4 * drop * drop;
    float ring = length(s - vec2(0, 13.5));
    float throat = max(drop < .17 ? 1.05 : 0., step(ring, 3.6) * 4.);
    float in_ = min(wide - abs(s.x), max(abs(s.x) - throat, 0.) + (throat > 0. ? 0. : 9.));
    if (throat > 0. && abs(s.x) < 1.05 && drop < .17) in_ = -1.;
    if (ring < 3.6) in_ = ring - 3.6;
    if (in_ > -.3) {
      float x = s.x / wide;
      // Long folded plates, bright toward the light and deep teal away from it.
      float fold = x * 5.5, pleat = fract(fold), plate = floor(fold);
      float light = x < 0. ? .86 - (x + .5) * (x + .5) * .5 : .36 - x * .12;
      light += (pleat < .16 ? -.2 : pleat > .8 ? .12 : 0.) + (rnd(vec2(plate, 7)) - .5) * .12;
      light += (tex(vec2(s.x * 2., s.y * .4) + 9., 50.).r - .5) * .34;
      vec3 bone = ramp(hex(0x0c2b3c), hex(0x3d8c94), hex(0xbfeadd), hex(0xf2fff6), light);
      // The throat runs down the middle, and holds a slow light.
      float slot = 1.9 - abs(s.x);
      if (slot > 0. && drop > .2 && drop < .78) {
        float pulse = glow(fract(s.y / 52. - t * .035) - .5, .12);
        bone = mix(hex(0x12153a), hex(0x1c5566), step(.55, fract(s.y / 3.1)) * .8);
        bone = mix(bone, hex(0xbfeadd), pulse * step(abs(s.x), .9) * .9);
        if (slot < .5) bone = s.x < 0. ? hex(0x3d8c94) : hex(0xbfeadd);
      }
      if (ring < 5.) bone = s.x - s.y + 13.5 < 0. ? hex(0x7cc3bf) : hex(0xf2fff6);
      // Nested arches at the foot.
      vec2 a = vec2(s.x, s.y - 74.);
      float arch = length(a * vec2(1., a.y < 0. ? .62 : 0.));
      if (arch < 8.) bone = arch > 7. ? hex(0xf2fff6) : arch > 5.2 ? hex(0x7cc3bf) : arch > 4.4 ? hex(0xbfeadd) : mix(hex(0x0c2b3c), hex(0x3d8c94), glow(a.y, 6.));
      c = mix(c, mix(bone, sky, smoothstep(.2, 1., drop) * .34), edge(in_) * smoothstep(0., .1, 1. - drop - tex(p + t * .4, 50.).b * .08));
    }
  }
  if (open) c = mist(c, p - look * 2., 112., 1., .86);

  // Cliffs to either side, bright with autumn.
  if (m.y > 0.) c = mix(c, mix(rock(vec3(m.x * .92, m.yz)), hex(0x3f5a8a), .22 + smoothstep(112., 150., k.y) * .36), m.y);
  for (float i = 0.; i < 7.; i++) {
    float a = rnd(vec2(i, 3)), way = i < 4. ? -1. : 1.;
    float x = way * (i < 4. ? 47. + i * 17. : 51. + (i - 4.) * 21.) + a * 7.;
    float root = 146. - smoothstep(26., 62., abs(x + 4.)) * 34. + (x > 0. ? 6. : 0.) - (tex(vec2(x * .8, 31.), 120.).r - .5) * 26. - 2.;
    c = tree(c, k - vec2(x, root), 6. + a * 3.4, i);
  }
  if (e.y < 1.) c = mist(c, p - look * 2.9, 139., 2., .84);

  // A garden terrace: the old colonnade on its own island.
  vec2 r = p - look * 3.1 - vec2(phone > .5 ? 34. : 36., 141.);
  if (abs(r.x) < 16. && r.y > -30. && r.y < 6.) {
    for (float i = 0.; i < 9.; i++) {
      float a = i < 4. ? 3.6 + i * .69 : (i - 4.) * .72 + .13;
      vec2 o = r - vec2(cos(a) * 11.6, sin(a) * 2.6);
      if (o.y > 0. || o.y < -19.) continue;
      float wide = .78 + (1. - smoothstep(-19., -12., o.y)) * 2.3 * (1. - smoothstep(-19., -12., o.y)) + smoothstep(-1.4, 0., o.y) * .5;
      vec3 bone = o.x < -wide * .25 ? hex(0xdcc9a8) : o.x < wide * .3 ? hex(0x857066) : hex(0x2e2934);
      c = mix(c, i < 4. ? mix(bone, hex(0x453f8c), .55) : bone, edge(wide - abs(o.x)));
    }
    vec2 o = r + vec2(0, 20.5);
    float ring = length(vec2(o.x, max(abs(o.y) - 1.3, 0.) * 4.2)), hole = length(vec2(o.x, (o.y + 1.3) * 4.6));
    if (ring < 13.4) {
      float light = o.y < 0. ? .74 - o.x * .02 : .4 - o.x * .02;
      light += o.y > .2 && o.y < .8 ? .24 : 0.;
      vec3 bone = ramp(hex(0x14121f), hex(0x564a4c), hex(0xb59d84), hex(0xdcc9a8), light);
      if (hole < 10.6) bone = o.y > -1.3 ? hex(0x564a4c) : mix(hex(0x2e2934), hex(0x453f8c), .5);
      c = mix(c, bone, edge((13.4 - ring) * .6));
    }
  }

  // The near ledge, dark rock and dry gold grass.
  if (e.y > 0.) c = mix(c, rock(vec3(e.x * .66, e.yz)), e.y);
  if (p.y > 118.) for (float i = 0.; i < 4.; i++) {
    vec3 at_ = i < 1. ? vec3(22, 154, 10) : i < 2. ? vec3(54, 147, 9) : i < 3. ? vec3(-79, 154, 13) : vec3(108, 158, 13);
    c = tree(c, n - at_.xy, at_.z, 21. + i * 2.);
  }

  // Sapphire stands up out of the ledge.
  vec2 b = p - look * 4.;
  if (p.y > 118.) for (float i = 0.; i < 3.; i++) {
    vec2 o = b - (i < 1. ? vec2(-41. , 166.) : i < 2. ? vec2(76., 172.) : vec2(-102., 174.));
    if (abs(o.x) > 24.) continue;
    float flip = i == 1. ? -1. : 1.;
    for (float j = 0.; j < 5.; j++) {
      // Each stone is its offset, half width and height, back row first.
      vec4 s = j < 1. ? vec4(9, 2, 2.3, 17) : j < 2. ? vec4(-8, 2, 2.8, 24) : j < 3. ? vec4(0, 0, 4.1, 36) : j < 4. ? vec4(5, 3, 2.9, 20) : vec4(-4.4, 3, 2.2, 13);
      c = crystal(c, o - vec2(s.x * flip, s.y), s.z, s.w, -(s.x * .037 + .02) * flip, i + j * 3. + 1.);
    }
  }
  return mist(c, p - look * 4.6, 171., 3., .7);
}`,
  thumb: [0.7, -44],
  scene: {
    sky: "#070a1c #12153a #252660 #453f8c #3d8c94 #bfeadd",
    seed: 219,
    grain: [0.5, 1.2],
    fold: 60,
    drift: [0.5, 0.05],
    level: -0.05,
    world: {
      x: 36,
      y: 84,
      r: 15,
      colors: "#1c5566 #3d8c94 #7cc3bf #bfeadd #f2fff6",
      sun: [-0.4, -0.7],
      belts: 0.3,
      glow: 0.3,
      hollow: true,
    },
    land: {
      colors: "#14121f #2e2934 #564a4c #8f5220 #cf8a2c",
      y: 106,
      drop: 44,
    },
    motes: {
      colors: "#f3c860 #cf8a2c #bfeadd",
      shape: "petal",
      count: 46,
      drift: [1.5, 0.9],
    },
  },
};
export default look;
