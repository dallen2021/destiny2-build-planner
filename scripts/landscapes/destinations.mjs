// Original destination studies. Painted back to front, with light and
// silhouettes kept on the two flanks of the Guardian's resting pose.
import {
  W,
  H,
  mid,
  pixels,
  int,
  random,
  blend,
  color,
  dot,
  rect,
  line,
  polygon,
  oval,
  gradient,
  stars,
  moon,
  clouds,
  ridge,
  lineProfile,
  glow,
  beacon,
  noise,
  field,
  cloudBank,
  rockShelf,
} from "./raster.mjs";

// Shading comes from the surface normal of the sphere. The Traveler's
// weathering and Jupiter's belts are evaluated in spherical coordinates.
function sphere(cx, cy, r, surface) {
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      const u = i / r,
        v = j / r;
      if (u * u + v * v > 1) continue;
      const z = Math.sqrt(Math.max(0, 1 - u * u - v * v));
      const light = Math.min(1, Math.max(0, 0.21 - 0.51 * u - 0.64 * v + 0.39 * z));
      dot(cx + i, cy + j, surface(u, v, z, Math.round(light * 16) / 16));
    }
}

function traveler(x, y) {
  glow(x, y, 56, 56, 0xffead3, 0.42);
  sphere(x, y, 21, (u, v, z, l) => {
    const patina = field(u * 8, v * 8);
    const t = l * 0.85 + 0.15 * patina;
    const panel = Math.abs(noise(u * 6 + z, v * 7) - 0.5) < 0.021;
    let paint = blend(color(0x70748a), color(0xfff9e3), t);
    if (panel && l < 0.8) paint = blend(paint, color(0x545a72), 0.24);
    if (v > 0.44 && patina > 0.5)
      paint = blend(paint, color(0x4b5467), Math.min(0.88, (patina - 0.5) * 4));
    if (z < 0.31) paint = blend(paint, color(0xffebc7), 0.53);
    return paint;
  });
  // Hairline fractures and the broken shell on its shaded side.
  for (const [dx, dy, w, h] of [
    [-11, 13, 3, 2],
    [0, 18, 4, 2],
    [4, 15, 2, 3],
    [11, 11, 2, 2],
    [-6, 17, 1, 2],
  ]) {
    rect(x + dx, y + dy, w, h, 0x4e5367, 0.82);
    line(x + dx, y + dy, x + dx - 2, y + dy - 4, 0x787787, 0.8);
  }
  for (let i = 0; i < 14; i++) dot(x + int(-9, 10), y + int(20, 25), 0x846e75, 0.73);
}

function watchtower(x, y) {
  rect(x - 6, y, 13, 187 - y, 0x1f2636);
  rect(x - 5, y, 3, 187 - y, 0x80605b);
  rect(x - 8, y, 17, 8, 0x293143);
  rect(x - 11, y - 2, 23, 2, 0x392f3b);
  rect(x - 11, y - 3, 23, 1, 0xffc588);
  rect(x - 3, y - 9, 9, 6, 0x303144);
  line(x + 1, y - 24, x + 1, y - 8, 0x342c3d);
  line(x + 4, y - 16, x + 4, y - 7, 0x342c3d);
  beacon(x + 1, y - 24, 0xff9359, 3);
  for (let i = -6; i <= 6; i += 3) rect(x + i, y + 2, 2, 1, 0xffc084);
  for (const k of [-1, 1]) {
    const a = x + k * 7;
    polygon(
      [
        [a - 2, y + 8],
        [a + 2, y + 8],
        [a + 2, y + 26],
        [a, y + 31],
        [a - 2, y + 26],
      ],
      0x983d39,
    );
    line(a - 2, y + 9, a - 2, y + 24, 0xff9f55);
    rect(a - 1, y + 15, 2, 2, 0xeab777);
  }
}
export function lastCity() {
  gradient([
    [0, 0x0c1830],
    [47, 0x455573],
    [89, 0xf4a776],
    [122, 0xffd099],
    [H, 0x9a5e56],
  ]);
  stars(80, 51);
  cloudBank(59, 21, 0x65516c, 0xffae87, 0.55, 3);
  glow(274, 109, 174, 76, 0xffc884, 0.65);
  traveler(204, 45);
  cloudBank(86, 16, 0xb76864, 0xffedbd, 0.79, 11);
  clouds(45, 65, 105, 0xffecbe);
  for (let i = 0; i < 3; i++) {
    const mountain = Array.from({ length: W }, (_, x) =>
      Math.round(136 + i * 6 - 10 * Math.abs((x - mid) / 90) - field(x / 29, 27 + i * 2) * 47),
    );
    ridge(mountain, [0xab7876, 0x845d68, 0x55445b][i]);
    mountain.forEach((y, x) => {
      const ledge = mountain[x - 2] - mountain[x + 2];
      if (ledge > 0) line(x, y, x - 3, y + ledge, 0xffc490, 0.53 - i * 0.15);
    });
  }
  glow(254, 127, 162, 46, 0xffbd78, 0.55);
  // A basin of illuminated roofs behind the City's encircling wall.
  for (let row = 0; row < 5; row++) {
    for (let x = 0; x < W;) {
      const w = int(3, 8);
      const y = 130 + row * 8 - int(0, 17) - Math.floor(Math.abs(x - mid) * 0.07);
      const ink = [0x865966, 0x644960, 0x503d53, 0x343248, 0x242c40][row];
      rect(x, y, w, 28, ink);
      rect(x, y, w, 1, 0xffc088, 0.7);
      rect(x, y, 1, 16, 0xffb178, 0.4);
      if (random() < 0.24) line(x + 2, y, x + 2, y - 6, ink);
      for (let j = 2; j <= 13; j += 3)
        if (random() < 0.61) rect(x + 1, y + j, int(1, w - 1), 1, 0xffce81, random() * 0.72);
      x += w;
    }
  }
  for (let x = 0; x < W; x++) {
    const y = 161 - Math.round(22 * ((x - mid) / 119) ** 2);
    rect(x, y, 1, H - y, 0x383242);
    rect(x, y, 1, 2, 0xe79865);
    if (x % 16 < 3) rect(x, y - 2, 1, 26, 0x211f2f);
    if (x % 16 === 5) dot(x, y + 4, 0xffdda5);
  }
  // Slack service lines run between the wall and the nearer watchtower.
  for (const shift of [0, 5])
    for (let x = 309; x < 396; x++) {
      const t = (x - 309) / 87;
      dot(x, 112 + shift + 33 * t * (1 - t) - 27 * t, 0x282235);
    }
  watchtower(309, 116);
  watchtower(157, 104);
  watchtower(396, 86);
  for (const [x, y] of [
    [297, 68],
    [308, 63],
    [322, 71],
  ]) {
    line(x - 3, y, x + 2, y, 0x5c4453);
    line(x - 1, y - 1, x + 2, y + 1, 0x483e4e);
    dot(x - 4, y, 0xffc580);
  }
  ridge(
    lineProfile(
      [
        [0, 155],
        [171, 163],
        [218, 181],
        [278, 185],
        [342, 169],
        [W, 156],
      ],
      1,
    ),
    0x141827,
    0x5a4151,
  );
  rockShelf(188, 0x0c101b, 0x4d343b);
}

function jupiter() {
  glow(318, 44, 111, 104, 0x989ae7, 0.28);
  sphere(325, 22, 57, (u, v, z, l) => {
    const latitude = 0.28 * u + 0.96 * v + 0.07 * z;
    const t = latitude * 17 + 0.23 * Math.sin(u * 9 + v * 4) + field(9 * u, 13 * v) * 0.82;
    const band = Math.sin(t * 2) + 0.55 * Math.sin(t * 4.3) + 0.23 * Math.cos(t * 12);
    const ochre = blend(color(0x926681), color(0xf2c69d), 0.5 + band * 0.27);
    let paint = blend(color(0x293352), ochre, 0.1 + l * 0.69);
    if (z < 0.21) paint = blend(paint, color(0xb4d7f5), 0.45);
    return paint;
  });
  // Thin blue ice haze over the planet's lower edge.
  glow(302, 80, 112, 64, 0x678dd4, 0.53);
}
function iceberg(x, y, w, h) {
  polygon(
    [
      [x, y],
      [x + w * 0.25, y - h * 0.88],
      [x + w * 0.68, y - h],
      [x + w, y],
    ],
    0x5d99c9,
  );
  polygon(
    [
      [x, y],
      [x + w * 0.25, y - h * 0.88],
      [x + w * 0.47, y - h * 0.48],
      [x + w * 0.3, y],
    ],
    0xa6d8e6,
  );
  polygon(
    [
      [x + w * 0.47, y - h * 0.48],
      [x + w * 0.68, y - h],
      [x + w, y],
      [x + w * 0.32, y],
    ],
    0x325c99,
  );
  // Fractured blue glass below the windward lip.
  polygon(
    [
      [x + w * 0.25, y - h * 0.88],
      [x + w * 0.44, y - h * 0.93],
      [x + w * 0.36, y - h * 0.6],
    ],
    0xe3f6ff,
    0.47,
  );
  polygon(
    [
      [x + w * 0.47, y - h * 0.48],
      [x + w * 0.68, y - h],
      [x + w * 0.56, y - h * 0.36],
      [x + w * 0.49, y - h * 0.29],
    ],
    0x25457f,
    0.56,
  );
  line(x + w * 0.25, y - h * 0.88, x + w * 0.68, y - h, 0xe2f5ed);
  for (let i = 0; i < 6; i++) {
    const dx = int(1, Math.floor(w * 0.24));
    line(x + w * 0.68 + dx, y - 2, x + w * 0.68 + dx * 0.5, y - h * random() * 0.66, 0xa6d8ec, 0.36);
  }
}
export function europa() {
  gradient([
    [0, 0x0a122b],
    [62, 0x253e77],
    [106, 0x8abfe9],
    [137, 0xf4dfdd],
    [H, 0x243d74],
  ]);
  stars(240, 95);
  jupiter();
  moon(194, 21, 3, 0xcad4fc);
  cloudBank(90, 19, 0x47599c, 0xbed2f0, 0.48, 2);
  clouds(39, 82, 127, 0xcbf8ff);
  const snow = Array.from({ length: W }, (_, x) => Math.round(143 - field(x / 26, 1.17) * 51));
  ridge(snow, 0x678ac0);
  snow.forEach((y, x) => {
    if (snow[x + 1] > y) line(x, y, x + 7, y + int(4, 15), 0xb2d4ee, 0.81);
  });
  // The black pyramid hangs clear of the ice.
  polygon(
    [
      [173, 55],
      [204, 33],
      [227, 58],
      [211, 63],
    ],
    0x1b2546,
  );
  polygon(
    [
      [204, 33],
      [211, 63],
      [227, 58],
    ],
    0x384165,
  );
  polygon(
    [
      [173, 55],
      [211, 63],
      [227, 58],
      [215, 68],
    ],
    0x121b35,
  );
  line(173, 55, 204, 33, 0x8799c4);
  for (let i = 0; i < 5; i++) line(184 + i * 4, 55 + i, 202 + i * 0.4, 39 + i, 0x445477, 0.39);
  for (let i = 0; i < 8; i++) dot(int(197, 218), int(68, 73), 0x435578);
  for (let i = 0; i < 44; i++) iceberg(int(0, W), 154, int(12, 43), int(18, 46));
  iceberg(286, 155, 41, 62);
  iceberg(158, 159, 56, 57);
  ridge(
    lineProfile(
      [
        [0, 138],
        [178, 142],
        [219, 153],
        [288, 147],
        [345, 135],
        [W, 136],
      ],
      0.84,
    ),
    0x78add5,
    0xd5f4ff,
  );
  for (let i = 0; i < 720; i++) {
    const x = int(0, W),
      y = int(151, 185);
    line(x, y, x + int(3, 17), y - 1, random() > 0.4 ? 0xdaf4ff : 0x233d7b, 0.26);
  }
  // Relay mast, red cladding and snow-covered service buildings.
  for (let x = 171; x < 212; x += 12) {
    const y = int(133, 145);
    rect(x, y, 12, 152 - y, 0x283560);
    rect(x, y, 8, 6, 0x9e4654);
    rect(x, y, 12, 1, 0xd6effb);
    rect(x + 2, y + 3, 5, 1, 0xffba75);
  }
  line(200, 139, 200, 111, 0x203560);
  line(196, 139, 200, 121, 0x23335d);
  line(207, 138, 200, 118, 0x264675);
  rect(197, 119, 7, 1, 0x812c43);
  beacon(200, 111, 0xff6657);
  for (let x = 172; x < 216; x += 6) {
    rect(x, 148, 4, 2, 0x172549);
    dot(x, 148, 0xffc391, 0.72);
  }
  for (let i = 0; i < 2; i++) {
    const top = lineProfile(
      [
        [0, 135],
        [140, 142],
        [204, 162 + i * 12],
        [264, 179 + i * 6],
        [326, 152 + i * 12],
        [392, 148],
        [W, 124],
      ],
      1.7,
    );
    ridge(top, i ? 0x142743 : 0x315380, i ? 0x648bb7 : 0x8cbbd9);
    top.forEach((y, x) => {
      if (random() > 0.32) line(x, y + 1, x - 3, y + int(3, 15), 0x163562, 0.38);
    });
  }
  rockShelf(188, 0x0c172e, 0x375d82);
}
// Tapered stone ribs curve away from a spindle, leaving the openings hollow.
function spire(x, base, h, light, shade) {
  const w = Math.ceil(h / 10),
    y = base - h;
  for (const s of [-1, 1]) {
    const lit = s < 0 ? light : shade;
    for (let j = 0; j < h; j++) {
      const t = j / h;
      const a = w * (0.18 + 0.65 * t + 0.39 * Math.sin(t * 6.5));
      const b = a * (0.23 + 0.78 * t ** 1.5);
      line(x + s * a, y + j, x + s * (a - b), y + j, lit);
      if (t > 0.42) dot(x + s * a, y + j, 0xf2c6d6, 0.62);
    }
    const end = x + s * Math.round(w * 1.14);
    line(x, y + Math.floor(h * 0.49), end, y + Math.floor(h * 0.32), lit);
    line(end, y + Math.floor(h * 0.32), end, y + Math.floor(h * 0.2), lit);
  }
  line(x, y + 3, x, y + h * 0.15, shade);
  beacon(x, y + Math.round(h * 0.26), 0x8effeb, Math.floor(w * 0.8));
  line(x - w * 0.8, base - 4, x + w * 0.8, base - 4, shade);
}
function crystal(x, y, w, h) {
  polygon(
    [
      [x - w, y],
      [x + w, y - 4],
      [x + w * 0.54, y + h * 0.46],
      [x - 1, y + h],
      [x - w * 0.87, y + h * 0.17],
    ],
    0x413562,
  );
  polygon(
    [
      [x - w, y],
      [x - w * 0.3, y + 1],
      [x - 1, y + h],
      [x - w * 0.87, y + h * 0.17],
    ],
    0x8477a7,
  );
  line(x - w, y - 1, x + w, y - 5, 0xe6b6dc);
}
export function dreamingCity() {
  gradient([
    [0, 0x151231],
    [46, 0x483369],
    [86, 0x986eb1],
    [130, 0xe9acd0],
    [H, 0x305388],
  ]);
  // A sloping belt of dust and concentric trails above the ridge.
  for (let x = 0; x < W; x++)
    for (let y = 0; y < 105; y++) {
      const t = field(x / 45, y / 24) - 0.44 - Math.abs(y - 46 + (x - mid) * 0.33) * 0.004;
      if (t > 0) dot(x, y, 0xe09fea, Math.min(0.48, t * 1.18));
    }
  stars(260, 95);
  for (const radius of [108, 112, 119]) {
    for (let x = -radius; x <= radius; x++) {
      const y = 133 - Math.sqrt(radius * radius - x * x);
      dot(x + 227, y, 0xffccf3, radius === 112 ? 0.58 : 0.2);
    }
  }
  glow(314, 57, 58, 62, 0x8cf0ff, 0.59);
  // Mist around a distant Awoken gateway.
  for (let y = -31; y <= 31; y++)
    for (let x = -31; x <= 31; x++) {
      const r = Math.hypot(x, y);
      const d = 18 - r + (noise(x / 6, y / 6) - 0.5) * 2;
      if (d > 0) dot(310 + x, 61 + y, 0x373877, Math.min(0.84, d * 0.16));
      if (Math.abs(d) < 4) dot(310 + x, 61 + y, 0x9efffb, 0.86 * (1 - Math.abs(d) * 0.25));
      if (Math.abs(r - 23) < 0.44) dot(310 + x, 61 + y, 0xe6f9ff, 0.59);
    }
  cloudBank(93, 28, 0x8768ad, 0xffc4f5, 0.86, 5);
  for (const [x, y, w, h] of [
    [153, 60, 6, 12],
    [167, 53, 3, 11],
    [293, 88, 4, 9],
    [316, 61, 6, 12],
    [336, 55, 3, 10],
    [329, 74, 2, 6],
    [186, 88, 5, 16],
  ])
    crystal(x, y, w, h);
  for (let i = 0; i < 2; i++) {
    const layer = Array.from({ length: W }, (_, x) =>
      Math.round(148 + i * 26 - field(x / 30, 3 + i * 9) * 65),
    );
    ridge(layer, [0x997aae, 0x655a94][i]);
  }
  for (const x of [119, 161, 173, 190, 217, 236, 283, 328, 360, 382])
    spire(x, 144, int(32, 64), 0xd699cc, 0x706296);
  glow(255, 131, 148, 37, 0xe0d0fb, 0.57);
  // An arched viaduct carries the upper gardens over the pool.
  for (let x = 0; x < W; x++) {
    const span = ((x + 5) % 54) - 27;
    const road = 125 + Math.round(5 * Math.cos((x - mid) / 54));
    const h = Math.floor(34 - Math.sqrt(27 ** 2 - span ** 2));
    rect(x, road, 1, h, 0x4c4e83);
    dot(x, road, 0xe7c6df);
    dot(x, road + h, 0x90ebed);
    if (x % 7 === 0) rect(x, road - 3, 1, 3, 0xf1cee8);
  }
  spire(201, 135, 93, 0xf1d5e5, 0x8271a6);
  spire(188, 140, 65, 0xb2a5da, 0x4e5180);
  spire(212, 144, 53, 0xcac9ed, 0x655886);
  spire(321, 156, 65, 0xd8b5ed, 0x5a4787);
  spire(306, 153, 48, 0xe3c6ee, 0x71619b);
  for (let x = 0; x < W; x++) {
    for (let y = 155; y < 188; y++) {
      const t = (y - 155) / 32;
      const sample = (Math.min(W - 1, Math.max(0, x + int(-3, 3))) + (309 - y) * W) * 3;
      const tint = blend(color(0x73cdd9), color(0x352956), t);
      dot(x, y, blend(tint, pixels.subarray(sample, sample + 3), 0.25));
    }
  }
  for (let i = 0; i < 285; i++) rect(int(0, W), int(154, 183), int(1, 8), 1, 0xaef2f7, random() * 0.37);
  for (const x of [188, 213, 302, 326]) {
    line(x, 130, x, 157, 0xabffff, 0.69);
    glow(x, 156, 10, 4, 0xb2f6ff, 0.63);
  }
  const shore = lineProfile(
    [
      [0, 110],
      [144, 129],
      [188, 160],
      [213, 170],
      [252, 192],
      [309, 173],
      [354, 148],
      [422, 122],
      [W, 106],
    ],
    2.3,
  );
  ridge(shore, 0x26234e, 0xb299b5);
  for (let x = 0; x < W; x += 2) {
    const y = shore[x];
    if (y > 176) continue;
    oval(x, y - 1, int(1, 5), int(1, 4), 0x514071);
    oval(x, y - 4, int(1, 4), 1, 0x9c5d99, 0.82);
    if (random() < 0.18) beacon(x, y - 5, 0xb0ffff, 3);
  }
  rockShelf(188, 0x111531, 0x624978);
}

function ruin(x, y, w, h) {
  // The engraved panels use the same stepped grid as the basalt blocks.
  rect(x, y, w, h, 0x263f40);
  rect(x, y, Math.ceil(0.64 * w), h, 0x756952);
  rect(x, y, w, 2, 0xe1b675);
  rect(x, y, 1, h, 0xc49256);
  for (let i = 3; i < w - 2; i += 4)
    for (let j = 4; j < h - 5; j += 6) {
      const f = random();
      if (f < 0.45) rect(x + i, y + j, 3, 5, 0x0a2932, 0.32);
      if (f > 0.5) rect(x + i, y + j, 1, 5, 0xdbbd7a, 0.4);
      if (f > 0.87) dot(x + i + 1, y + j, 0x9cf8e1);
    }
  for (let i = 0; i < w; i += int(1, 3)) {
    const depth = int(0, 6);
    rect(x + i, y, 1, depth, 0x254344);
    if (i % 2 === 0) rect(x + i, y + depth, 1, int(0, 4), 0x5c915d);
  }
}
function canopy(cx, cy, rx, ry) {
  for (let y = -ry - 3; y <= ry + 4; y++)
    for (let x = -rx - 4; x <= rx + 4; x++) {
      const a = x + cx,
        b = y + cy;
      const f = field(a / 7, b / 4);
      if ((x / rx) ** 2 + (y / ry) ** 2 > f * 1.5 + 0.16) continue;
      const sun = f - (0.36 * y) / ry - (0.09 * x) / rx;
      const ink =
        sun > 0.89
          ? 0xff8152
          : sun > 0.72
            ? 0xe84a36
            : sun > 0.47
              ? 0xb42932
              : sun > 0.22
                ? 0x771e2c
                : 0x4a2530;
      dot(a, b, ink);
    }
}
function redTree(x, y, h) {
  const bark = 0x261e30;
  polygon(
    [
      [x - 8, y],
      [x - 2, y - h * 0.44],
      [x - 5, y - h],
      [x + 1, y - h],
      [x + 5, y - h * 0.49],
      [x + 3, y - 7],
      [x + 9, y],
    ],
    bark,
  );
  line(x - 4, y - 4, x - 1, y - h * 0.55, 0xb05f41);
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const x1 = x + side * (9 + i * 8);
      const y1 = y - h + int(-4, 12) + i * 3;
      line(x, y - h * 0.52, x1, y1 + 6, bark);
      line(x1, y1 + 6, x1 + side * 5, y1 - 5, bark);
      for (let j = 0; j < 3; j++) rect(x1 + j * 4, y1 + 2, 1, int(5, 24), 0x4c2830, 0.86);
      canopy(x1, y1, 15, 9);
    }
  }
  canopy(x - 2, y - h - 4, 23, 13);
}
export function nessus() {
  gradient([
    [0, 0x0d1926],
    [54, 0x255e66],
    [108, 0x97d4b9],
    [139, 0xffd698],
    [H, 0x144052],
  ]);
  stars(97, 63);
  moon(309, 45, 10, 0xb8e2c7);
  glow(309, 45, 48, 48, 0x94efeb, 0.24);
  cloudBank(77, 18, 0x438e85, 0xc0eabb, 0.59, 9);
  for (let x = 0; x < W;) {
    const w = int(5, 19),
      y = int(87, 128);
    rect(x, y, w, 68, 0x457875);
    rect(x, y, 3, 65, 0x6e9f8d);
    rect(x, y, w, 2, 0xc6ddaa);
    x += w + int(0, 3);
  }
  glow(256, 126, 138, 44, 0xd7e8b3, 0.72);
  for (const [x, y, w] of [
    [159, 78, 19],
    [172, 122, 33],
    [212, 104, 13],
    [288, 112, 26],
    [305, 79, 16],
    [324, 66, 21],
    [346, 94, 25],
  ]) {
    ruin(x, y, w, 161 - y);
  }
  // Terraced stone and bright streams of radiolaria.
  for (const [x, y, w] of [
    [209, 129, 11],
    [292, 117, 9],
    [333, 87, 10],
  ]) {
    rect(x - 3, y, w + 6, 1, 0xe5f1ce);
    for (let i = 0; i < w; i++) {
      rect(x + i, y + 1, 1, 161 - y, 0xc5faf1, random() * 0.42 + 0.48);
      rect(x + i, y + 2, 1, int(4, 23), 0xfeffde, 0.74);
    }
    glow(x + w / 2, y, 19, 19, 0xa7ffda, 0.55);
  }
  for (let y = 157; y < 190; y++) {
    rect(0, y, W, 1, blend(color(0xb1e2ce), color(0x163642), (y - 157) / 30));
    for (let i = 0; i < 37; i++)
      rect(int(0, W), y, int(1, 10), 1, random() > 0.57 ? 0x16585c : 0xd7ffde, random() * 0.64);
  }
  for (const x of [215, 296, 337]) glow(x, 158, 16, 6, 0xe5fff0, 0.9);
  const bank = lineProfile(
    [
      [0, 142],
      [176, 137],
      [200, 147],
      [216, 170],
      [268, 188],
      [307, 163],
      [325, 142],
      [W, 119],
    ],
    1.58,
  );
  ridge(bank, 0x183036, 0x768159);
  redTree(178, 145, 54);
  redTree(198, 149, 72);
  redTree(344, 139, 49);
  for (let x = 0; x < W; x += 7) {
    if (Math.abs(x - mid) > 44) canopy(x, bank[x], 8, int(3, 7));
  }
  for (const [x, y] of [
    [302, 76],
    [290, 87],
    [323, 59],
    [333, 42],
  ]) {
    rect(x, y, 4, 4, 0x283e40);
    line(x, y, x + 3, y, 0xd4b87a);
    line(x, y, x, y + 3, 0x9d7940);
  }
  rockShelf(188, 0x091722, 0x3b4c3b);
}
