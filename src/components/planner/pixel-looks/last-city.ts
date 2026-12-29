import type { Look } from "../pixel-scenes";
import { portalColors, portalPaint, portalPalette } from "./portal";

const look: Look = {
  palette: [
    "#0c0e1c #1b2040 #34376a #5c5388 #916f9a #cf8f8e #f2b57e #ffd89a #fff3d2",
    "#23253a #3f425f #666a88 #9297b0 #c0c2d2 #efecec",
    "#070912 #121728 #232a42 #3a425e",
    "#33252f #644746 #9f715c #dda878",
    "#3a0f18 #7a1c22 #b8352e #e2604a",
    "#2f7f92 #a8ecea",
    ...portalPalette,
  ],
  paint: `${portalPaint}
const vec2 SUN = vec2(39., 103.);
// Cumulus: x is coverage and y is how much sun it catches.
vec2 puffs(vec2 p, float period, float cut, float seed) {
  vec2 q = p * vec2(.62, 1.15) + vec2(seed * 31., seed * 17.);
  float mass = tex(q * .5, period).r, curl = tex(q, period * .8).b, fine = tex(q + curl * 6., period * .3).b;
  float body = mass * 1.1 + curl * .34 + fine * .16;
  vec2 to = normalize(SUN - p) * 2.6;
  float next = tex((q + to) * .5, period).r * 1.1 + tex(q + to, period * .8).b * .34;
  float lip = tex(q + to * .4 + curl * 6., period * .3).b;
  return vec2(smoothstep(cut, cut + .09, body), clamp(.46 + (mass * 1.1 + curl * .34 - next) * 2.1 + (fine - lip) * 1.1, 0., 1.));
}
// A mountain range: x is its light and y its coverage, z the snow.
vec3 range(vec2 p, float top, float tall, float period, float seed) {
  if (p.y < top - tall * 1.3) return vec3(0);
  float h = tex(vec2(p.x, seed * 37.), period).r, near = tex(vec2(p.x, seed * 37. + 5.), period * .42).g;
  float crest = top - tall * (smoothstep(.2, .85, h) + near * .42 - .2), down = p.y - crest;
  if (down < -1.) return vec3(0);
  // Spurs fall away from the crest and fold the light.
  vec2 q = vec2(p.x + (tex(p + seed * 9., 60.).r - .5) * 14., p.y * .42);
  float a = tex(q + seed * 20., period * .36).g, b = tex(q + vec2(1.1, 0) + seed * 20., period * .36).g;
  float light = .42 + (b - a) * 2.6 + (tex(p + 30., 30.).r - .5) * .3;
  return vec3(clamp(light, 0., 1.), edge(down), smoothstep(.46, .56, .8 - down / tall * 1.1 + (a - .4) * .7));
}
vec3 scene(vec2 p) {
  p.y -= place.y;
  // Sunset: slate overhead, rose lower down, gold where the sun goes under.
  vec2 q = p - look * .4;
  float off = length((q - SUN) * vec2(.55, 1.));
  float low = clamp((q.y - 6.) / 106., 0., 1.);
  float warm = clamp(low * .56 + glow(off, 50.) * .52 - .02, 0., 1.);
  vec3 sky = ramp(hex(0x1b2040), hex(0x5c5388), hex(0xcf8f8e), hex(0xffd89a), warm);
  sky = mix(sky, hex(0xfff3d2), glow(off, 17.) * .9);
  vec3 c = sky + stars(.3, 13., .3, 5., hex(0xfff3d2), hex(0x9297b0)) * (1. - smoothstep(.05, .34, warm)) * .7;
  // What stands in front hides much of the sky, so that part is not drawn.
  vec2 w = p - look * 1.6;
  float bank = floor((w.x + 400.) / 19.), tall = 98. - rnd(vec2(bank, 6)) * 1.6 - w.x * .02;
  float deep = w.y - tall;
  const float R = 40.;
  vec2 d = p - look * 1.1 - vec2(-45. * place.x, 57.);
  float far = length(d);
  if (deep < 1. && far > R - 1.) {
    vec2 k = puffs(q + vec2(t * .35, 0), 210., .92 - low * .06, 1.);
    c = mix(c, ramp(hex(0x34376a), hex(0x916f9a), hex(0xf2b57e), hex(0xfff3d2), k.y * .8 + warm * .4 - .22), k.x * .85);
  }

  // The Traveler, hanging low over the City with the sun behind its shoulder.
  if (far < R + .6 && deep < 1.) {
    vec3 n = bulge(d / R);
    float lit = dot(n, normalize(vec3(.8, .34, .36)));
    vec3 m = vec3(n.x, n.y * .9 + n.z * .44, n.z * .9 - n.y * .44);
    m.xy = turn(-.14) * m.xy;
    float pole = acos(clamp(m.y, -1., 1.)), lon = atan(m.x, m.z);
    float veil = tex(vec2(lon * 30., pole * 40.) + 9., 120.).r - .5;
    float day = smoothstep(.12, .72, lit);
    float v = .54 - n.y * .12 + veil * .34 + day * .2;
    v -= glow(abs(pole - 1.62 + sin(lon * 1.3 + .6) * .2), .02) * .09;
    v -= smoothstep(.62, .74, tex(vec2(lon, pole) * 52. + 30., 58.).b * smoothstep(.45, .75, tex(d + 95., 90.).r)) * .14;
    vec3 shell = ramp(hex(0x23253a), hex(0x666a88), hex(0xc0c2d2), hex(0xefecec), v);
    shell = mix(shell, ramp(hex(0xcf8f8e), hex(0xffd89a), hex(0xfff3d2), hex(0xefecec), day * 1.15 + veil * .5), day * .92);
    // The broken underside: skin torn upward in strips, tiers of dark hull behind.
    float strips = pow(rnd(vec2(floor(lon * 14.), 8)), 3.) * .2 + pow(rnd(vec2(floor(lon * 33.), 15)), 4.) * .22;
    float reach = .56 + (tex(vec2(lon * 14., 7), 88.).r - .5) * .9 + strips + (tex(d * 1.7 + 11., 34.).b - .45) * .16;
    float open = (reach - pole) * R;
    float cling = tex(vec2(lon * 22., pole * 26.) + 5., 60.).r;
    float bare = edge(open) * (1. - smoothstep(.57, .6, cling) * smoothstep(.34, .42, pole));
    if (bare > 0.) {
      float tier = pole * 17. + tex(vec2(lon * 16., 40.), 70.).r, rib = fract(tier);
      float room = rnd(vec2(floor(lon * (3. + floor(tier) * 1.2)), floor(tier)));
      float w = .08 + smoothstep(.5, .9, rib) * .2 + room * .24 + day * .1;
      vec3 hull = ramp(hex(0x121728), hex(0x23253a), hex(0x3f425f), hex(0x644746), w);
      hull = mix(hull, hex(0x9f715c), day * step(.6, rib) * room);
      shell = mix(shell, hull, bare);
    }
    shell = pierced(shell, d - vec2(19, 13), vec2(29, 34));
    // City glow from below, then haze.
    shell = mix(shell, hex(0xcf8f8e), smoothstep(.35, 1., n.y) * .34 + .06);
    c = mix(c, shell, edge(R - far));
  }
  // Loose pieces ride along under it.
  if (far > R * .8 && far < R * 1.4 && d.y > 0.) for (float i = 0.; i < 12.; i++) {
    float a = rnd(vec2(i, 3)), k = rnd(vec2(i, 14));
    float around = 1.57 + ((i + a) / 12. - .5) * 2.4;
    vec2 o = d - vec2(cos(around), sin(around)) * R * (1.05 + rnd(vec2(i, 9)) * .13) - vec2(0, sin(t * .3 + i * 2.) * .5);
    vec3 box = solid(o, vec3(.6 + k * k * 2.4, .5 + a * .9, .6 + k), i * 1.7, i + t * .03);
    if (box.y > 0.) c = mix(hex(0x3f425f), hex(0xf2b57e), step(.45, box.x) * .8);
  }
  // A thin bank of cloud passes in front of it.
  if (deep < 1. && p.y > 46.) {
    vec2 b = p - look * 1.7 + vec2(t * .7, 0);
    float streak = tex(b * vec2(.3, 1.6) + vec2(12, 70), 130.).r + (tex(b * vec2(.7, 1.4), 50.).b - .4) * .22;
    float at_ = glow(p.y - 64., 5.) * .2 + glow(p.y - 99., 8.) * .2 - .1;
    float veil = smoothstep(.56, .84, streak + at_);
    c = mix(c, ramp(hex(0x5c5388), hex(0x916f9a), hex(0xcf8f8e), hex(0xffd89a), .3 + warm * .75 + (streak - .6) * .7), veil * .7 * smoothstep(46., 60., p.y));
  }

  // Snow peaks ring the valley.
  vec3 back = deep > 1. ? vec3(0) : range(p - look * 1.3, 101., 38., 230., 2.);
  vec3 tone = ramp(hex(0x5c5388), hex(0x916f9a), hex(0xcf8f8e), hex(0xffd89a), back.x * .8 + warm * .2);
  c = mix(c, mix(mix(ramp(hex(0x34376a), hex(0x5c5388), hex(0x916f9a), hex(0xcf8f8e), back.x), tone, back.z), sky, .24 + smoothstep(84., 112., p.y) * .4), back.y);
  // The Wall: one pale rampart, ribbed with great leaning buttresses.
  if (deep > -.5 && p.y < 115.) {
    float lean = (w.x - deep * .3) / 4.7, rib = fract(lean), slab = rnd(vec2(floor(lean), 3));
    float foot = 4. + slab * 2.;
    float light = .56 + slab * .1 - smoothstep(0., 16., deep) * .26;
    // Bare panels above, buttresses below.
    if (deep > foot) light += rib > .5 ? .24 : rib < .3 ? -.36 : -.06;
    else light += (rnd(vec2(floor(w.x / 1.3), floor(deep / 2.1))) - .5) * .2 - (deep > foot - .9 ? .2 : 0.);
    light += deep < .9 ? .22 : 0.;
    light += (tex(w * 1.5, 40.).r - .5) * .35;
    vec3 stone = ramp(hex(0x5c5388), hex(0x916f9a), hex(0xcf8f8e), hex(0xffd89a), light + glow(w.x - SUN.x, 60.) * .16 - .12);
    c = mix(c, mix(stone, sky, .06 + smoothstep(6., 16., deep) * .3), edge(deep));
  }

  // The City: street after street, from the foot of the Wall to the Tower.
  for (float i = 10.; i >= 0.; i--) {
    float k = i / 10., wide = 2. + pow(k, 1.6) * 7.5, ground = 111. + pow(k, 1.3) * 70.;
    vec2 u = p - look * (1.7 + k * 1.9);
    if (u.y > ground + 1. || u.y < ground - 7. - k * 34.) continue;
    float x = u.x + 500. + i * 7.3, seed = i * 41.;
    if (rnd(vec2(floor(x / wide / 2.), seed + 77.)) > .58) wide *= 2.;
    float lot = floor(x / wide) + wide * 90.;
    float kind = rnd(vec2(lot, seed)), luck = rnd(vec2(lot, seed + 5.));
    // Now and then two lots share one broad block.
    float f = fract(x / wide), row = 2.2 + k * 8.6;
    // A few districts rise above the rest.
    float high = (row * (1.05 + kind * .5) + pow(luck, 4.) * (4. + 17. * k) * (.5 + glow(floor(x / wide) * wide - 470. - rnd(vec2(i, 1)) * 110., 40.))) / wide;
    float tier = kind > .55 && f > .3 && f < .74 ? wide * (.16 + luck * .24) : 0.;
    float hut = floor(f * 6.);
    tier += rnd(vec2(lot * 6. + hut, seed + 9.)) > .7 ? wide * .07 : 0.;
    float dome = kind < .1 ? wide * .42 * sqrt(max(0., 1. - pow(f * 2.2 - 1.05, 2.))) : 0.;
    float down = u.y - (ground - (dome > 0. ? .5 + dome / wide : high) * wide - tier);
    // Alleys are full of low roofs.
    bool alley = f < .05 + luck * .1 || down < -.4;
    if (alley) {
      float hutch = floor(x / (.9 + k * 1.6));
      down = u.y - ground + row * (.62 + rnd(vec2(hutch, seed + 23.)) * .5);
      if (down < -.4) continue;
      kind = rnd(vec2(hutch, seed + 29.));
      dome = 0.;
      f = kind;
    }
    float in_ = edge(down);
    // Shaded fronts look at us. Narrow sides look at the sun.
    float turnAt = .56 + rnd(vec2(lot, seed + 3.)) * .22;
    bool side = f > turnAt;
    // Sun reaches some districts, and cloud shadow lies on the others.
    float sunny = smoothstep(.4, .66, tex(vec2(x - lot, ground * 2.4) + 30., 170.).r + glow(u.x - SUN.x, 60.) * .16 - k * .1);
    float light = side ? .3 + sunny * .4 : .2 + kind * .12 + sunny * .08;
    if (dome > 0.) light = .25 + f * .5;
    // Pale concrete, floor by floor, with balconies in shadow.
    vec2 cell = max(vec2(wide * .085, wide * .13), max(vec2(.8, 1.2), unit * 2.));
    vec2 room = floor(vec2(x, down) / cell), in2 = fract(vec2(x, down) / cell);
    float band = in2.y < .45 ? -.12 : .04;
    if (down > cell.y * .7 && dome == 0.) light += side ? band * .8 : band;
    light += down < wide * .045 + .3 ? .2 : 0.;
    light += (tex(u * 1.4 + i * 9., 44.).r - .5) * .3;
    vec3 wall = side ? ramp(hex(0x33252f), hex(0x644746), hex(0x9f715c), hex(0xffd89a), light)
                     : ramp(hex(0x070912), hex(0x121728), hex(0x232a42), hex(0x666a88), light + .1);
    // Windows, whole floors dark and others wide awake.
    float awake = rnd(vec2(room.y + lot * 7., seed + 13.)), who = rnd(room + seed + lot);
    if (dome == 0. && down > cell.y && in2.y < .5 && in2.x < .72 && who < .1 + awake * awake * .5) {
      vec3 lamp = who * 41. - floor(who * 41.) > .9 ? hex(0xa8ecea) : mix(hex(0xf2b57e), hex(0xfff3d2), fract(who * 17.));
      float on = .55 + .45 * step(-.9, sin(t * .25 + who * 400.));
      wall = mix(wall, lamp, on * (side ? .55 : .82));
    }
    // Lights in the streets below, and evening mist between the rows.
    float foot = smoothstep(ground - wide * .95, ground, u.y);
    wall = mix(wall, hex(0x9f715c), foot * (.36 - k * .12));
    float smoke = tex(u * vec2(.6, 1.2) + vec2(t * .5 + i * 20., 0), 90.).r;
    vec3 hazy = mix(hex(0x916f9a), sky, .45 - k * .3);
    float fog = smoothstep(.5, .8, tex(vec2(u.x * .5 + t * .6, ground * 1.7), 150.).a + smoke * .3 - .1);
    wall = mix(wall, hazy, min(.85, (1. - k) * .5 * (.5 + smoke * .9) + foot * smoke * .3 + fog * (.5 - k * .2)));
    c = mix(c, wall, in_);
    break;
  }

  // The Tower's near deck, with its red sails and the Vanguard's banners.
  vec2 e = p - look * 4. - vec2(phone > .5 ? 86. : 0., 0);
  if (e.x < -34. && e.y > 116.) {
    float roof = 0., shade = 0., cover = 0.;
    for (float i = 0.; i < 2.; i++) {
      vec2 s = e - (i < 1. ? vec2(-90., 130.) : vec2(-66., 139.));
      float span = i < 1. ? 30. : 19., a = abs(s.x) / span;
      if (a > 1.) continue;
      float top = (1. - exp(-a * 3.2)) * span * .5, hem = span * (.49 + a * .05 - .1 * sin(a * 3.14));
      float on = edge(s.y - top) * edge(hem - s.y);
      if (on > cover) {
        cover = on;
        float fold = sin((s.x / (s.y + 5.)) * 9.) * .1;
        shade = .42 + (s.x > 0. ? .26 : -.06) + fold - smoothstep(top, hem, s.y) * .2 + (tex(s * 2., 40.).r - .5) * .3;
      }
      // Posts, thick enough to read as posts.
      if (s.y > hem - .5) {
        // The deck under it lies in shade, with a few lamps on.
        vec2 stall = floor(s / vec2(3.2, 2.6));
        float post = step(abs(abs(s.x) - span * .74), .7), lamp = step(.8, rnd(stall + 90.)) * edge(.8 - length((fract(s / vec2(3.2, 2.6)) - .5) * vec2(3.2, 2.6)));
        c = mix(c, mix(mix(hex(0x121728), hex(0x33252f), post), hex(0xffd89a), lamp), a < .8 ? 1. : 0.);
      }
    }
    c = mix(c, ramp(hex(0x3a0f18), hex(0x7a1c22), hex(0xb8352e), hex(0xe2604a), shade), cover);
    // Rampart of poured concrete.
    float lip = 153. + max(0., e.x + 52.) * 1.6, under = e.y - lip;
    if (under > -.5) {
      vec2 slab = floor(vec2(e.x / 9., under / 6.));
      float light = .34 + (rnd(slab) - .5) * .1 + (tex(e * 1.3, 60.).r - .5) * .4 + (under < 1.4 ? .3 : under < 2.4 ? -.2 : 0.) + (e.x > -52. ? .28 : 0.);
      vec3 stone = ramp(hex(0x070912), hex(0x23253a), hex(0x644746), hex(0x9f715c), light);
      vec2 b = vec2(abs(e.x + 72.) - 5., under - 2.5);
      if (b.x < 0. && b.y > 0.) {
        stone = ramp(hex(0x3a0f18), hex(0x7a1c22), hex(0xb8352e), hex(0xe2604a), .5 + sin(e.x * 1.3 + sin(t * .7 + e.y * .1) * .7) * .16);
        float ring = abs(length(vec2(e.x + 72., b.y - 8.)) - 3.1);
        if (ring < .5) stone = hex(0xefecec);
      }
      c = mix(c, stone, edge(under));
    }
  }

  // Jumpships on their way home.
  for (float i = 0.; i < 3.; i++) {
    float pace = 2.2 + i * 1.1, lane = mod(t * pace + i * 130., 380.) - 150., way = i == 1. ? -1. : 1.;
    vec2 s = p - look * (2. + i * .4) - vec2(lane * way + 20., 82. - i * 17. + sin(t * .2 + i) * 2.);
    s.x *= way;
    if (abs(s.x) > 9. || abs(s.y) > 3.) continue;
    float hull = max(edge(1.7 - abs(s.x) * .45 - abs(s.y) * 2.2), edge(.62 - abs(s.y - .5)) * step(abs(s.x + .9), 1.5));
    c = mix(c, s.y < 0. ? hex(0x916f9a) : hex(0x121728), hull);
    c += hex(0xa8ecea) * glow(length((s + vec2(3.3, 0)) * vec2(.6, 1.4)), 1.) * .9;
  }
  return c;
}`,
  thumb: [0.6, -48],
  scene: {
    sky: "#1b2040 #34376a #5c5388 #916f9a #cf8f8e #f2b57e",
    seed: 77,
    grain: [0.4, 1.4],
    fold: 40,
    drift: [0.6, 0.05],
    level: -0.08,
    world: {
      x: -45,
      y: 57,
      r: 40,
      colors: "#3f425f #9297b0 #c0c2d2 #efecec #ffd89a",
      sun: [0.8, 0.2],
      belts: 0.05,
      glow: 0.3,
      portal: { x: 19, y: 13, w: 29, h: 34, colors: portalColors },
    },
    land: {
      colors: "#070912 #121728 #232a42 #644746 #9f715c",
      y: 104,
      drop: 24,
      towers: true,
    },
    motes: {
      colors: "#ffd89a #f2b57e #fff3d2",
      shape: "spark",
      count: 24,
      drift: [0.5, -0.8],
    },
  },
};
export default look;
