import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: [
    "#050810 #0a2326 #12433f #1f6b5c #37967a #63bd9b #97dcbd #c8f2da #f2fff2",
    "#21080f #4a0f1c #7e1727 #b02633 #dc4a3a #f78a5c",
    "#14171a #2b2f2d #4a4d45 #6f7062 #98967f #c3bc9f #ebe4ca",
    "#1a3a36 #4f8f7c #86bfa8",
    "#3a2a26 #6f5a4c",
    "#5a2a1c #c96a2c #f3b069",
  ],
  paint: `
const vec3 mist = vec3(.6, .87, .75);
// A squared stone block seen from a little above. x is the face it shows:
// 1 the front, 2 the top, 3 the side. y is the way down from its top edge.
vec2 hunk(vec2 p, vec2 corner, float wide, vec2 back) {
  vec2 d = p - corner;
  float up = -d.y / back.y, x = d.x - back.x * up;
  if (up >= 0. && up < 1. && x >= 0. && x < wide) return vec2(2, up);
  if (d.y >= 0. && d.x >= 0. && d.x < wide) return vec2(1, d.y);
  float side = back.x > 0. ? (d.x - wide) / back.x : d.x / back.x;
  if (side >= 0. && side < 1. && d.y >= -side * back.y) return vec2(3, d.y + side * back.y);
  return vec2(0);
}
// How far inside a tapering branch this is.
float limb(vec2 p, vec2 a, vec2 b, float wide, float thin) {
  vec2 d = p - a, e = b - a;
  float h = clamp(dot(d, e) / dot(e, e), 0., 1.);
  return mix(wide, thin, h) - length(d - e * h);
}
vec3 turf(vec2 p, float light) {
  float tuft = tex(p * vec2(1.1, 2.3), 26.).b, patch_ = tex(p * vec2(.5, 1.9) + 40., 74.).r;
  float v = light + (tuft - .5) * 1.1 + (patch_ - .5) * 1.1 - .06;
  // Pale rock shows where the growth is thin.
  float bare = smoothstep(.62, .7, tex(p * vec2(.6, 1.9) + 90., 66.).a);
  return mix(ramp(hex(0x4a0f1c), hex(0x7e1727), hex(0xb02633), hex(0xf78a5c), v), ramp(hex(0x2b2f2d), hex(0x6f7062), hex(0x98967f), hex(0xebe4ca), v), bare);
}
vec3 stone(vec2 p, float face, float down, float seed, vec2 grain) {
  float worn = tex(p * grain + seed * 17., 58.).r - .5, chip = tex(p * grain * 1.3 + seed * 31., 24.).b - .5;
  // Slabs of uneven size, told apart by tone.
  vec2 slab = vec2(p.x / 13. + floor(p.y / 9.) * .4, p.y / 9.);
  float tone = rnd(floor(slab) + seed) - .5;
  float lip = 1. - smoothstep(0., .1, fract(slab.y));
  float v = (face > 2.5 ? .34 : .66) + worn * .55 + chip * .3 + tone * .16 - lip * .1 - clamp(down / 90., 0., .3);
  // Wet moss runs down from every top edge.
  float run = tex(vec2(p.x * 1.5 + seed * 9., p.y * .1), 46.).a;
  v -= (1. - smoothstep(0., 26. * run, down)) * (.2 + run * .35);
  return ramp(hex(0x14171a), hex(0x4a4d45), hex(0x98967f), hex(0xebe4ca), v);
}
// Milk falling from a ledge.
float fall(vec2 d, float wide, float drop) {
  if (abs(d.x) > wide + 3. || d.y < 0. || d.y > drop + 4.) return 0.;
  float strand = tex(vec2(d.x * 2.4 + wide * 9., d.y * .22 - t * 4.), 44.).r;
  float body = 1. - smoothstep(wide * .55, wide * (1. + d.y / drop * .35), abs(d.x) + (strand - .5) * wide);
  return clamp(body * (.55 + strand * .9), 0., 1.);
}
// The crown of one tree: flat layers of leaves. x is coverage, y its light.
vec2 crown(vec2 p, vec2 r, float seed) {
  if (abs(p.x) > r.x * 1.35 || abs(p.y) > r.y * 1.7) return vec2(0);
  float leaf = tex(p * vec2(1., 1.5) + seed * 23., 30.).b, big = tex(p + seed * 41., 52.).r - .5;
  vec2 e = p / r;
  e.y *= e.y > 0. ? 1.7 : 1.;
  float body = 1. - length(e) + big * .75 + (leaf - .55) * 1.05;
  float under = tex((p + vec2(1.1, 1.6)) * vec2(1., 1.5) + seed * 23., 30.).b;
  return vec2(edge(body * r.y), .46 - e.y * .3 + (leaf - under) * 1.3 - e.x * .1);
}
vec3 leaves(float v) {
  return ramp(hex(0x4a0f1c), hex(0x8f1c2b), hex(0xdc4a3a), hex(0xf78a5c), v);
}
// Everything beyond the nearest slabs.
vec3 beyond(vec2 p) {
  // A pale green sky, brightest where it meets the land.
  vec2 q = p - look * .4;
  float low = clamp((q.y - 4.) / 92., 0., 1.);
  vec2 air_ = q * vec2(.62, 1.25) + vec2(t * .6, 0);
  float roll = tex(air_ * vec2(.6, .8), 210.).r;
  float puff = tex(air_ + vec2(30, roll * 14.), 150.).b, wisp = tex(air_ * 1.4 + 90., 74.).b;
  float lean = puff - tex(air_ + vec2(32.5, roll * 14. - 3.), 150.).b;
  vec3 c = ramp(hex(0x0a2326), hex(0x1f6b5c), hex(0x63bd9b), hex(0xb4ead0), low * .95 + (roll - .5) * .16);
  float cloud = smoothstep(.5, .78, roll * .75 + puff * .3 + (wisp - .5) * .24 + low * .06);
  c = mix(c, ramp(hex(0x1f6b5c), hex(0x63bd9b), hex(0xc8f2da), hex(0xf2fff2), low * .55 + .1 + lean * 1.5 + (wisp - .5) * .3 + cloud * .2), cloud * .8);

  // Slab towers so far off that they are only shadows in the haze.
  vec2 a = p - look * .9;
  for (float i = 0.; i < 6.; i++) {
    float x = at(vec2(-22., 0).x + i * 14. + rnd(vec2(i, 3)) * 7., 0.).x, top = at(0., 58. + rnd(vec2(i, 9)) * 20.).y;
    float w = 1.7 + rnd(vec2(i, 5)) * 1.9;
    vec2 d = a - vec2(x, top);
    float cap = step(abs(d.y - 1.), 1.) * .8;
    float steam = tex(vec2(d.x + i * 40., d.y + t * 1.2), 90.).b;
    float plume = smoothstep(.3, .9, steam) * (1. - smoothstep(1., 9., abs(d.x + d.y * .16))) * smoothstep(-26., -2., d.y) * step(d.y, 0.);
    c = mix(c, hex(0xf2fff2), plume * .4);
    if (d.y > 0. && abs(d.x) < w + cap) c = mix(c, d.x < -w * .2 ? hex(0x97dcbd) : hex(0x63bd9b), .62 - smoothstep(20., 50., d.y) * .4);
  }

  // Square mesas, row behind row, sinking into the mist.
  for (float i = 0.; i < 3. && p.y - place.y < 138.; i++) {
    vec2 m = p - look * (1.1 + i * .5);
    float gap = 25. + i * 10., lot = floor(m.x / gap + i * .37);
    for (float k = 1.; k >= -1.; k--) {
      float n = lot + k, h = rnd(vec2(n, 20. + i));
      vec2 corner = vec2((n - i * .37 + rnd(vec2(n, 30. + i)) * .4) * gap, 100. + i * 8. - h * h * (34. - i * 4.) + place.y);
      float wide = gap * (.55 + rnd(vec2(n, 40. + i)) * .45);
      float toward = corner.x + wide * .5 > 0. ? -1. : 1.;
      vec2 f = hunk(m, corner, wide, vec2(toward * (3. + i * 2.), 2.6 + i * 1.2));
      if (f.x < .5) continue;
      vec3 s = f.x > 1.5 && f.x < 2.5 ? turf(m, .5) : stone(m, f.x, f.y, n + i * 7., vec2(1));
      if (f.x != 2. && f.y < 1.1 + tex(vec2(m.x * 2., n * 9.), 30.).b * 2.6) s = turf(m, .3);
      float air = .74 - i * .22 + smoothstep(2., 40., f.y) * .5;
      if (f.x == 1. && h > .5) {
        float milk = fall(m - corner - vec2(wide * .4, 0), 1.3 + i * .5, 40.);
        s = mix(s, hex(0xf2fff2), milk);
        air *= 1. - milk * .4;
      }
      c = mix(s, mix(c, mist, .8), clamp(air, 0., .93));
      break;
    }
  }

  // A standing Vex spire: weathered plates and columns of lit rings.
  vec2 v = p - look * 1.7 - at(-34., 47.);
  float half_ = v.y < 4. ? 7.4 : v.y < 6. ? 6. : 5.2 + step(.7, rnd(vec2(floor(v.y / 2.4), 2.))) * .8;
  c += mist * glow(max(0., abs(v.x) - 5.), 7.) * smoothstep(-6., 20., v.y) * (1. - smoothstep(60., 80., v.y)) * .12;
  if (v.y > step(3.5, abs(v.x)) * 1.2 && abs(v.x) < half_) {
    float plate = rnd(floor(vec2(v.x / 1.7, v.y / 1.3)) + 5.), run = tex(v * vec2(1.4, .4) + 60., 40.).r - .5;
    float lit = .5 - v.x * .045 + (plate - .5) * .22 + run * .5 - step(4., v.y) * step(v.y, 6.) * .3;
    vec3 s = ramp(hex(0x14171a), hex(0x4a4d45), hex(0x98967f), hex(0xc3bc9f), lit);
    vec2 cell = vec2(v.x + 1.4, mod(v.y - 8., 8.2) - 4.1);
    float row = floor((v.y - 8.) / 8.2);
    if (v.y > 8. && row < 7. && abs(cell.x) < 2.7 && abs(cell.y) < 3.2) {
      float r = length(cell), on = .7 + .3 * sin(t * .7 + row * 2.1);
      s = mix(hex(0x5a2a1c), hex(0xc96a2c), .55 + run + (1. - row / 9.) * .35);
      if (rnd(vec2(row, 8)) < .25) s = hex(0x4a4d45);
      s = mix(s, r < 1. ? hex(0x14171a) : hex(0xf2fff2), step(r, 2.1) * (r < 1. ? 1. : on));
    }
    c = mix(s, mist, .2 + smoothstep(18., 72., v.y) * .62);
  }

  // Low ground mist, moving slowly between the layers.
  float fog = tex((p - look * 2.) * vec2(.4, 1.1) + vec2(t * 1.1, 60), 150.).r;
  float floor_ = p.y - place.y;
  c = mix(c, mix(mist, hex(0xf2fff2), fog - .2), smoothstep(94., 124., floor_ + (fog - .5) * 40.) * .72);

  // The near cliff on the right carries a Vex gate and a waterfall.
  vec2 m = p - look * 2.4;
  vec2 corner = at(21., 98.);
  vec2 f = hunk(m, corner, 150., vec2(-7, 6));
  if (f.x > .5) {
    vec3 s = f.x == 2. ? turf(m, .55) : stone(m, f.x, f.y, 3., vec2(1));
    if (f.x != 2. && f.y < .8 + tex(vec2(m.x * 1.8, 7.), 34.).b * 5.) s = turf(m, .42 - f.y * .05);
    if (f.x == 1.) s = mix(s, mix(hex(0xc8f2da), hex(0xf2fff2), tex(vec2(m.x * 3., m.y * .3 - t * 4.), 40.).r), fall(m - corner - vec2(9.5, 0), 2.8, 34.));
    c = mix(s, mist, .1 + smoothstep(8., 42., f.y) * .35);
  }
  // Vex plates, piled up and knocked out of line, around a ring of light.
  vec2 g = m - corner - vec2(12.5, -17.);
  float ring = length(g);
  c += hex(0x97dcbd) * glow(max(0., ring - 6.), 10.) * (.3 + .05 * sin(t * .9));
  if (abs(g.x) < 19. && g.y > -26. && g.y < 14.5) {
    vec2 b = vec2(floor(g.x / 2.2), floor(g.y / 1.5)), s2 = floor(g / vec2(1.1, .8));
    float row = rnd(vec2(b.y, g.x > 0. ? 3. : 4.)), post = rnd(vec2(b.x, 6.));
    float reach = 9.4 + row * row * 6. + smoothstep(6., 14., g.y) * 3.;
    float top = -9.5 - post * post * 13. * step(abs(g.x), 9.);
    if (abs(g.x) < reach && g.y > top && ring > 6.4) {
      float lit = .4 - g.x * .013 - g.y * .008 + (rnd(b + 9.) - .5) * .42 + (rnd(s2 + 33.) - .5) * .2;
      lit += step(ring, 8.2) * .22 - step(fract(g.y / 1.5), .28) * .16;
      c = ramp(hex(0x14171a), hex(0x3a2a26), hex(0x6f5a4c), hex(0xc3bc9f), lit);
      if (rnd(s2 + 71.) > .985) c = mix(c, hex(0xf3b069), .6 + .4 * sin(t + b.x));
    }
    float light = tex(g * 1.4 + vec2(t * .6, -t), 40.).r;
    if (ring < 6.4) c = mix(hex(0x37967a), hex(0xf2fff2), clamp(.95 - smoothstep(0., 4.5, 6. - ring) * .55 + (light - .5) * .9 + glow(ring, 2.) * .7, 0., 1.));
  }

  // The nearest ground: stepped slabs either side of a radiolarian pool.
  m = p - look * 3.6;
  float shore = tex(vec2(m.x * .8, 3.), 60.).r - .5;
  float pool = m.y - at(0., 134.).y - shore * 5. - tex(m, 40.).b * 1.5;
  if (pool > 0.) {
    vec2 w = vec2(m.x * .5, m.y * 1.7);
    float swirl = tex(w + vec2(t * .7, 0), 90.).r;
    float curd = tex(w * 1.2 + (swirl - .5) * 40. - vec2(t * .5, t * .2), 70.).a;
    float cells = tex(w * 2.2 + vec2(-t * .4, t * .3), 40.).b;
    float bright = .68 + (curd - .5) * 1.3 + (cells - .5) * .3 - pool / 70. + (1. - smoothstep(0., 3., pool)) * .3;
    c = ramp(hex(0x37967a), hex(0x63bd9b), hex(0xc8f2da), hex(0xf2fff2), bright);
  }
  return c;
}
vec3 scene(vec2 p) {
  vec3 c = vec3(-1);
  vec2 m = p - look * 3.6;
  for (float i = 4.; i >= 0.; i--) {
    bool left = i < 2.;
    vec2 away = i == 4. ? vec2(0, 9) : vec2(left ? 9. : -9., 8. + i);
    vec2 k = left ? at(-27., 131.) : at(25., 129. + (i - 2.) * 15.);
    if (i == 1.) k = at(-37., 146.);
    if (i == 3.) k = at(36., 147.);
    if (i == 4.) k = at(-200., 167.);
    float wide = i == 4. ? 500. : 170.;
    if (left) k.x -= wide;
    vec2 f = hunk(m, k, wide, away);
    // Blades stand up along the far edge of the turf.
    float lift = tex(vec2(m.x * 2.6, i * 11.), 28.).b * 4. - 1.;
    vec2 back = hunk(m + vec2(0, lift), k, wide, away);
    if (f.x < .5 && back.x != 2.) continue;
    vec3 s = f.x == 1. || f.x == 3. ? stone(m, f.x, f.y, i + 11., vec2(.8)) : turf(m, f.x < .5 ? .7 : .62 - f.y * .2);
    if ((f.x == 1. || f.x == 3.) && f.y < 1. + tex(vec2(m.x * 1.5, i * 7.), 30.).b * 7.) s = turf(m, .5 - f.y * .06);
    if (f.x == 1.) s *= 1. - smoothstep(4., 36., f.y) * .55;
    c = s;
    break;
  }

  if (c.x < 0.) c = beyond(p);

  // Tall trees with thin pale trunks and flat red crowns, no two alike.
  for (float i = 0.; i < 5.; i++) {
    vec3 spot = i < 1. ? vec3(68, 124, 1.1) : i < 2. ? vec3(-47, 127, .6) : i < 3. ? vec3(95, 121, .8) : i < 4. ? vec3(-80, 127, 1.05) : vec3(40, 131, .5);
    vec2 d = (p - look * 3.6 - at(spot.x, spot.y)) / spot.z;
    if (mod(i, 2.) > .5) d.x = -d.x;
    if (abs(d.x + 5.) > 40. || d.y > 6. || d.y < -78.) continue;
    vec2 u = vec2(rnd(vec2(i, 81)), rnd(vec2(i, 82))) - .5, w = vec2(rnd(vec2(i, 83)), rnd(vec2(i, 84))) - .5;
    vec2 fork = vec2(-3. + u.x * 5., -25. + u.y * 9.), head = vec2(-9. + w.x * 9., -53. + w.y * 9.);
    vec2 right = vec2(10. + w.y * 9., -40. + u.x * 13.), out_ = vec2(-22. + u.y * 9., -41. + w.x * 13.), knee = mix(fork, head, .45);
    float wood = max(limb(d, vec2(0, 5), fork, 2., 1.2), limb(d, fork, head, 1.2, .7));
    wood = max(wood, max(limb(d, fork + vec2(.6, 3), right, 1.1, .6), limb(d, knee, out_, .9, .55)));
    if (wood > 0.) c = mix(hex(0x21080f), hex(0x98967f), clamp(.42 - d.x * .02 + (tex(d * vec2(3., .6), 30.).r - .5) * 1.4 + (wood < .5 ? .15 : 0.), 0., 1.));
    vec2 b = crown(d - right - vec2(1, -3), vec2(10. + u.y * 5., 4.5), i + 1.);
    c = mix(c, leaves(b.y - .08), b.x);
    b = crown(d - out_ - vec2(0, -2), vec2(10. - u.x * 6., 4.2), i + 4.);
    c = mix(c, leaves(b.y - .04), b.x);
    b = crown(d - head - vec2(2, -3), vec2(18. + w.x * 5., 7.), i + 7.);
    c = mix(c, leaves(b.y + .1), b.x);
  }
  return c;
}`,
  thumb: [0.86, -40],
  scene: {
    sky: "#12433f #1f6b5c #37967a #63bd9b #97dcbd #c8f2da",
    seed: 288,
    grain: [0.5, 1.3],
    fold: 22,
    drift: [0.8, 0.1],
    level: 0.14,
    world: {
      x: 31,
      y: 90,
      r: 7,
      colors: "#1f6b5c #63bd9b #97dcbd #c8f2da #f2fff2",
      sun: [-0.2, -0.3],
      belts: 0.3,
      glow: 0.3,
    },
    land: {
      colors: "#2b2f2d #6f7062 #98967f #c3bc9f #b02633 #dc4a3a",
      y: 104,
      drop: 26,
    },
    motes: {
      colors: "#ff6a55 #d63a43 #ffb58a",
      shape: "petal",
      count: 80,
      drift: [-2.2, 1.7],
    },
  },
};
export default look;
