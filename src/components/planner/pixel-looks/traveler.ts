import type { Look } from "../pixel-scenes";
import { portalColors, portalPaint, portalPalette } from "./portal";

const look: Look = {
  palette: [
    "#02040a #060b18 #0b1630 #12264c #1d3d70 #3466a0 #6ea2cf #b8dcf0",
    "#0a0e18 #1b2233 #333e55 #56637c #8090a8 #abb8c8 #d0d8e0 #ebeff2 #ffffff",
    "#120e18 #2b2530 #4b4149 #75675f #a8978a #d8c9b8",
    "#141030 #2a2154 #4b3c82",
    ...portalPalette,
  ],
  paint: `${portalPaint}
// A broken piece of shell: x is its light and y its coverage.
vec2 shard(vec2 d, float r, float seed, float spin) {
  if (dot(d, d) > r * r * 2.6) return vec2(0);
  d = turn(spin) * d * vec2(1., 1.2 + rnd(vec2(seed, 5)) * .9);
  // A pale face and, just under it, the dark thickness of the plate.
  float face = 9., back = 9.;
  for (float i = 0.; i < 5.; i++) {
    float a = (i + rnd(vec2(seed, i + 11.)) * .8) * 1.257;
    vec2 n = vec2(cos(a), sin(a));
    float reach = r * (.4 + rnd(vec2(seed, i + 31.)) * .5);
    face = min(face, reach - dot(d, n));
    back = min(back, reach - dot(d - vec2(.12, .34) * r, n));
  }
  float bite = (tex(d + seed * 17., 20.).b - .45) * 1.6;
  if (edge(face - bite) > .5) return vec2(.6 + (rnd(vec2(seed, 3)) - .5) * .5 + (tex(d * 2. + seed, 40.).r - .5) * .4, 1);
  return vec2(.12 + .12 * step(face, -.1 * r), edge(back - bite));
}
vec3 scene(vec2 p) {
  const float R = 59.;
  vec2 d = p - look * 1.5 - at(-9., 84.);
  float far = length(d);
  vec3 c = vec3(0);
  if (far > R - 1.) {
  // Deep space: a dust band crossing behind everything, thick with small stars.
  vec2 q = p - look * .4;
  vec2 s = turn(.42) * (q - vec2(20, 70));
  float warp = tex(q + vec2(t * .12, 0), 260.).r - .5;
  float band = glow(s.y + warp * 60., 46.);
  float dust = tex(s * vec2(.7, 1.2) + warp * 50., 190.).a, rift = tex(s * vec2(.8, 1.5) + 70., 120.).g;
  float gas = band * (dust * 1.1 - .12) - rift * band * .32;
  c = ramp(hex(0x02040a), hex(0x081226), hex(0x173058), hex(0x4b6ca4), gas * .92 + .1);
  c = mix(c, hex(0x2a2154), smoothstep(.45, .8, tex(s + 160., 230.).r) * band * .55);
  c += stars(.15, 5., .1 + band * .3, 3., hex(0xb8dcf0), hex(0x3466a0)) * .55;
  c += stars(.3, 11., .34, 1., hex(0xffffff), hex(0x6ea2cf)) * .85;
  c += stars(.6, 37., .5, 12., hex(0xffffff), hex(0xb8dcf0));
  // Light spills past the lit rim only.
  c += hex(0x3466a0) * glow(max(0., far - R), 7.) * max(0., .22 - dot(d / far, vec2(.44, .7)) * .36);
  // The portal's light hangs behind the other rim.
  c += hex(0x8c3c78) * glow(max(0., far - R), 26.) * smoothstep(-.1, 1., dot(d / far, vec2(.93, -.37))) * (.3 + tex(q + vec2(t * .2, 0), 90.).r * .5);
  }
  vec3 sun = normalize(vec3(-.5, -.74, .32));
  if (far < R + .6) {
    vec3 n = bulge(d / R);
    float lit = dot(n, sun), day = smoothstep(-.34, 1.02, lit);
    // The underside is turned a little toward the viewer.
    vec3 m = vec3(n.x, n.y * .93 + n.z * .36, n.z * .93 - n.y * .36);
    m.xy = turn(.2) * m.xy;
    float pole = acos(clamp(m.y, -1., 1.)), lon = atan(m.x, m.z);

    // Smooth white shell, with faint swept clouding, long worn arcs and pits.
    float veil = tex(vec2(lon * 38., pole * 52.) + 9., 150.).r - .5;
    float sweep = tex(vec2(lon * 12. + pole * 16., pole * 90. - lon * 14.) + 40., 120.).a - .5;
    float grit = tex(d * 1.6 + 60., 70.).b - .4;
    float v = .14 + day * .8 + veil * .34 * (.25 + day) + sweep * .24 * (.25 + day) + grit * .1;
    // Two old seams where the great plates meet.
    float seam = abs(pole - 1.62 + sin(lon * 1.3 + .6) * .24 + veil * .06);
    float seam2 = abs(lon * .8 + pole * .9 - 1.5 + veil * .1);
    v -= (glow(seam, .016) + glow(seam2, .013)) * .13 * smoothstep(.35, .7, tex(vec2(lon, pole) * 44., 130.).r + .12);
    float pits = tex(vec2(lon * 60., pole * 60.) + 30., 58.).b * smoothstep(.45, .75, tex(d + 95., 110.).r);
    v -= smoothstep(.6, .72, pits) * .2;
    vec3 shell = ramp(hex(0x0a0e18), hex(0x56637c), hex(0xd0d8e0), hex(0xffffff), v);

    // The wound: the skin is gone around the south pole, torn upward in strips.
    float big = floor(lon * 7.), mid = floor(lon * 19.), fine = floor(lon * 47.);
    float strips = pow(rnd(vec2(big, 4)), 3.) * .1 + pow(rnd(vec2(mid, 8)), 4.) * .22 + pow(rnd(vec2(fine, 15)), 4.) * .2;
    float reach = .68 + (tex(vec2(lon * 14., 7), 88.).r - .5) * .85 + strips;
    reach += (tex(d * 1.4 + 11., 34.).b - .45) * .16;
    float open = (reach - pole) * R;
    // Islands of skin still cling inside, and flakes are missing outside.
    float cling = tex(vec2(lon * 26., pole * 30.) + 5., 70.).r;
    float bare = max(edge(open) * (1. - smoothstep(.57, .59, cling) * smoothstep(.34, .42, pole)), step(.66, tex(vec2(lon * 52., pole * 22.) + 70., 62.).r) * smoothstep(-15., -1., open));
    if (bare > 0.) {
      // Ribs circle the pole in tiers, cut into bays by deep shafts.
      float tier = pole * 21. + tex(vec2(lon * 20., 40.), 80.).r * 1.2;
      float rib = fract(tier), ring = floor(tier);
      float bay = lon * (2. + ring * 1.4) + rnd(vec2(ring, 2)) * 7.;
      float room = rnd(vec2(floor(bay), ring));
      float w = .06 + smoothstep(.55, .9, rib) * .2 * (.4 + day) + room * room * .18 * (.3 + day) + (rib < .2 ? -.08 : 0.);
      w += (tex(d * 2. + 8., 40.).b - .4) * .1;
      vec3 hull = ramp(hex(0x0a0e18), hex(0x2b2530), hex(0x4b4149), hex(0xa8978a), w * 1.9);
      // A few last lights deep inside.
      float spark = step(.955, rnd(vec2(floor(bay * 2.), ring + 60.))) * step(.3, rib) * step(rib, .8);
      hull = mix(hull, hex(0x6ea2cf), spark * (.4 + .3 * sin(t * .8 + bay)) * smoothstep(0., 6., open));
      shell = mix(shell, hull, bare);
    }
    // Torn lips catch the sun.
    shell = mix(shell, hex(0xffffff), glow(open + 1., .9) * .5 * day);
    shell = pierced(shell, d - vec2(11, 20), vec2(68, 64));
    // Blue light from below fills the night side, brightest at the rim.
    float rim = pow(1. - n.z, 3.);
    shell += hex(0x3466a0) * rim * smoothstep(-.1, .9, n.y * .8 + n.x * .5) * .75;
    shell += hex(0x1d3d70) * (1. - day) * .22;
    c = mix(c, shell, edge(R - far));
  }

  // Pieces of the shell, held in place ever since.
  if (far > R * .9 && far < R * 1.5 && d.y > -20.) for (float i = 0.; i < 17.; i++) {
    float a = rnd(vec2(i, 3)), b = rnd(vec2(i, 9)), k = rnd(vec2(i, 14));
    float around = 1.57 + ((i + a) / 17. - .5) * 3.4, out_ = R * (1.06 + b * b * .3);
    vec2 spot = vec2(cos(around), sin(around)) * out_ + vec2(0, sin(t * (.18 + k * .2) + i * 2.) * .9);
    vec2 e = shard(d - spot, 1.4 + k * k * 6.4, i, a * 6.3 + sin(t * .07 + i) * .3);
    if (e.y > 0.) c = mix(c, ramp(hex(0x0a0e18), hex(0x333e55), hex(0xabb8c8), hex(0xffffff), e.x), e.y);
  }
  // Fine grains trail around them and lift away over the top.
  vec2 g = d - vec2(sin(t * .1) * .6, -t * .25), cell = floor(g / 3.2);
  float odds = rnd(cell + 300.);
  if (odds < .4) {
  float cloud = glow(abs(length(d - vec2(0, 14)) - R * .98), 7.) * smoothstep(20., 60., d.y) + glow(length((d - vec2(20, -70)) * vec2(1., .55)), 12.) * .8;
  if (odds < cloud * .4) {
    vec2 o = abs(g - (cell + .25 + .5 * vec2(rnd(cell + 7.), rnd(cell + 17.))) * 3.2);
    float r = .22 + odds * 1.6;
    c = mix(c, mix(hex(0x56637c), hex(0xebeff2), rnd(cell + 27.)), edge(r - max(o.x, o.y * 1.4)) * .9);
  }
  }
  return c;
}`,
  thumb: [0.86, -44],
  scene: {
    sky: "#02040a #060b18 #0b1630 #12264c #1d3d70 #3466a0",
    seed: 33,
    grain: [0.7, 0.9],
    fold: 60,
    drift: [0.4, 0.1],
    level: -0.16,
    world: {
      x: -9,
      y: 84,
      r: 59,
      colors: "#1b2233 #56637c #abb8c8 #ebeff2 #ffffff",
      sun: [-0.44, -0.7],
      belts: 0.04,
      glow: 0.16,
      portal: { x: 11, y: 20, w: 68, h: 64, colors: portalColors },
    },
    motes: {
      colors: "#d0d8e0 #8090a8 #6ea2cf",
      shape: "flake",
      count: 26,
      drift: [-0.2, -0.35],
    },
  },
};
export default look;
