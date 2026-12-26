// Run with npm run render:horizon. All coordinates are integer art pixels.
// The Guardian stands at x = 256. Keep landmarks inside the central 150px
// so the narrow phone crop still shows the character's surroundings.
import sharp from "sharp";

const W = 512,
  H = 224,
  mid = W / 2;
const pixels = new Uint8ClampedArray(W * H * 3);
let seed;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}

const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
const blend = (a, b, t) => a.map((c, k) => c + (b[k] - c) * t);
const color = (hex) => [hex >> 16, (hex >> 8) & 255, hex & 255];
function dot(x, y, rgb, alpha = 1) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const start = (x + y * W) * 3;
  for (let k = 0; k < 3; k++)
    pixels[start + k] += (rgb[k] - pixels[start + k]) * alpha;
}
function rect(x, y, w, h, rgb, opacity = 1) {
  for (let i = 0; i < h; i++)
    for (let j = 0; j < w; j++) dot(x + j, y + i, rgb, opacity);
}

// Horizontal color bands with a one-pixel dither along each seam.
function gradient(stops) {
  for (let i = 1; i < stops.length; i++) {
    const [y0, first] = stops[i - 1],
      [y1, last] = stops[i];
    for (let y = y0; y < y1; y++) {
      const band = y - (y % 3);
      const a = color(first),
        b = color(last);
      const shade = (s) =>
        blend(a, b, Math.max(0, Math.min(1, (s - y0) / (y1 - y0))));
      const main = shade(band + 1),
        rim = shade(band - 1);
      for (let x = 0; x < W; x++)
        dot(x, y, y % 3 === 0 && (x + y) % 2 ? rim : main);
    }
  }
}
function stars(count, limit) {
  for (let i = 0; i < count; i++) {
    const x = int(0, W - 1),
      y = int(3, limit);
    const tint = random() > 0.72 ? color(0xfed9b6) : color(0xc5e4fc);
    const strength = 0.13 + random() ** 3 * 0.57;
    dot(x, y, tint, strength);
    if (strength > 0.63 && random() > 0.5) {
      rect(x - 1, y, 3, 1, tint, 0.22);
      rect(x, y - 1, 1, 3, tint, 0.22);
    }
  }
}
function moon(cx, cy, radius, shade, cutout = 0) {
  const rgb = color(shade);
  for (let y = -radius * 2; y <= radius * 2; y++)
    for (let x = -radius * 2; x <= radius * 2; x++) {
      const r = Math.hypot(x, y);
      if (
        r <= radius &&
        (!cutout || Math.hypot(x - cutout, y + cutout * 0.56) > radius - 0.4)
      ) {
        dot(cx + x, cy + y, rgb);
      } else if (r < radius * 2)
        dot(cx + x, cy + y, rgb, (1 - r / (radius * 2)) ** 2 * 0.12);
    }
}
function clouds(count, top, bottom, shade) {
  const rgb = color(shade);
  for (let i = 0; i < count; i++) {
    const x = int(0, W),
      y = int(top, bottom);
    const length = int(9, 42);
    const strength = 0.05 + random() * 0.14;
    rect(x, y, length, 1, rgb, strength);
    rect(
      x + int(1, 9),
      y - 1,
      Math.round(length * 0.52),
      1,
      rgb,
      strength * 0.85,
    );
    rect(x + int(4, 18), y + 2, int(3, 16), 1, rgb, strength * 0.7);
  }
}
function lineProfile(points, roughness = 0) {
  let i = 1,
    err = 0;
  return Array.from({ length: W }, (_, x) => {
    while (x > points[i][0]) i++;
    const [x0, y0] = points[i - 1],
      [x1, y1] = points[i];
    err = err * 0.74 + (random() - 0.5) * roughness;
    return Math.round(y0 + ((x - x0) * (y1 - y0)) / (x1 - x0) + err);
  });
}
function ridge(profile, shade, edge) {
  const rgb = color(shade);
  profile.forEach((y, x) => {
    rect(x, y, 1, H - y, rgb);
    if (edge) dot(x, y, color(edge));
  });
}
function pine(x, y, h, shade) {
  const ink = color(shade);
  rect(x, y - h, 1, h, ink);
  for (let j = 2; j < h - 1; j++) {
    const halfWidth = Math.floor(
      (j / h) * h * 0.25 * (0.74 + 0.26 * Math.sin(j * 1.9)),
    );
    rect(x - halfWidth, y - h + j, 1 + 2 * halfWidth, 1, ink);
  }
}
function blueHour() {
  gradient([
    [0, 0x070f21],
    [50, 0x162955],
    [97, 0x366594],
    [140, 0x91bfd1],
    [H, 0x142039],
  ]);
  stars(148, 88);
  moon(310, 50, 10, 0xc8e3f4, 5);
  clouds(26, 68, 112, 0xbed6f3);

  // Light catches the western faces of a sawtooth snow line.
  const peaks = lineProfile(
    [
      [0, 84],
      [82, 104],
      [107, 88],
      [144, 118],
      [182, 91],
      [193, 103],
      [202, 96],
      [229, 116],
      [246, 110],
      [269, 127],
      [287, 106],
      [296, 111],
      [315, 92],
      [327, 104],
      [334, 97],
      [364, 121],
      [445, 86],
      [512, 103],
    ],
    2.3,
  );
  ridge(peaks, 0x305078);
  peaks.forEach((y, x) => {
    const snowline = 105 + 3 * Math.sin(0.19 * x) + int(-2, 2);
    for (let i = 0; i < snowline - y; i++) {
      // Follow the ridgeline to shade each face consistently.
      const j = x + Math.round(i * 0.55);
      const slope = peaks[j - 2] - peaks[j + 2];
      const lit = slope > 1 ? 0x9ec6df : slope > -1 ? 0x7499c2 : 0x436690;
      dot(x, y + i, color(lit), 0.94 - i * 0.023);
    }
  });
  ridge(
    lineProfile(
      [
        [0, 97],
        [90, 121],
        [137, 92],
        [174, 110],
        [210, 132],
        [232, 127],
        [262, 140],
        [319, 117],
        [369, 115],
        [410, 98],
        [512, 113],
      ],
      1.55,
    ),
    0x203c62,
    0x3b5a7b,
  );
  const shore = lineProfile(
    [
      [0, 122],
      [107, 116],
      [157, 123],
      [222, 144],
      [255, 148],
      [300, 140],
      [347, 122],
      [416, 133],
      [512, 106],
    ],
    0.8,
  );
  ridge(shore, 0x122c48);
  for (let i = 0; i < 210; i++) {
    const x = int(0, W - 1);
    pine(x, shore[x] + 1, int(3, 11), 0x122c48);
  }
  // Reflections use displaced scanlines so the water stays flat.
  const lake = 148;
  for (let y = lake; y < 188; y++) {
    const tint = blend(color(0x6297ac), color(0x152a49), (y - lake) / 38);
    const offset = int(-3, 3);
    for (let x = 0; x < W; x++) {
      const sample =
        3 *
        ((lake - 1 - Math.floor((y - lake) * 1.4)) * W +
          Math.max(0, Math.min(W - 1, x + offset)));
      dot(x, y, blend(tint, pixels.subarray(sample, sample + 3), 0.49));
    }
    for (let i = 0; i < 20; i++)
      rect(int(0, W), y, int(2, 9), 1, color(0x93c2d5), random() * 0.23);
  }
  for (let i = 0; i < 23; i++)
    rect(
      309 + int(-7, 7),
      int(149, 178),
      int(1, 5),
      1,
      color(0xb3dce5),
      random() * 0.46,
    );
  const bank = lineProfile(
    [
      [0, 134],
      [121, 143],
      [169, 149],
      [202, 166],
      [231, 184],
      [275, 191],
      [330, 170],
      [386, 139],
      [450, 129],
      [512, 140],
    ],
    1.2,
  );
  ridge(bank, 0x0a1a2c);
  for (let i = 0; i < 120; i++) {
    const x = int(0, W - 1);
    if (Math.abs(x - mid) > 53) pine(x, bank[x] + 1, int(5, 30), 0x0a1a2c);
  }
  ridge(
    lineProfile(
      [
        [0, 149],
        [167, 175],
        [208, 182],
        [232, 189],
        [281, 188],
        [332, 181],
        [433, 156],
        [512, 164],
      ],
      0.72,
    ),
    0x081420,
    0x1a3142,
  );
}

function redSands() {
  gradient([
    [0, 0x100f23],
    [51, 0x382140],
    [91, 0x97505a],
    [125, 0xe9925c],
    [153, 0xe9aa70],
    [H, 0x401f32],
  ]);
  stars(65, 66);
  const sx = 205,
    sy = 91,
    r = 16;
  for (let y = -r; y <= r; y++) {
    if ([4, 9, 13, 16].includes(y)) continue;
    const half = Math.floor(Math.sqrt(r * r - y * y));
    rect(
      sx - half,
      sy + y,
      1 + 2 * half,
      1,
      blend(color(0xffdb94), color(0xffac64), (y + r) / (r * 2)),
    );
  }
  clouds(23, 60, 110, 0xfab078);
  const mesa = lineProfile(
    [
      [0, 87],
      [138, 112],
      [152, 107],
      [158, 92],
      [172, 92],
      [176, 109],
      [194, 118],
      [215, 121],
      [223, 114],
      [224, 106],
      [230, 106],
      [231, 112],
      [234, 114],
      [236, 119],
      [254, 124],
      [299, 116],
      [305, 108],
      [308, 87],
      [313, 87],
      [314, 95],
      [326, 95],
      [328, 106],
      [343, 114],
      [376, 106],
      [400, 88],
      [423, 89],
      [430, 114],
      [512, 98],
    ],
    0.85,
  );
  ridge(mesa, 0x9c5051);
  mesa.forEach((y, x) => {
    if (x % 6 < 3 && y < 112) rect(x, y, 1, int(5, 19), color(0x642f43), 0.36);
    if (mesa[x - 1] > y) rect(x, y, 1, int(2, 11), color(0xffb574), 0.32);
  });
  ridge(
    lineProfile(
      [
        [0, 95],
        [137, 103],
        [164, 118],
        [177, 120],
        [185, 129],
        [222, 135],
        [267, 129],
        [289, 124],
        [295, 121],
        [300, 111],
        [305, 110],
        [307, 117],
        [337, 125],
        [355, 119],
        [359, 99],
        [397, 105],
        [405, 123],
        [512, 104],
      ],
      0.85,
    ),
    0x70374b,
  );
  // Rounded dunes with a warm crest and a sharply shaded slip face.
  for (let i = 0; i < 5; i++) {
    const y0 = 140 + i * 11;
    const phase = i * 1.97;
    const dune = Array.from({ length: W }, (_, x) =>
      Math.round(
        y0 + 7 * Math.sin(x / 35 + phase) + 4 * Math.sin(x / 21 + phase * 1.37),
      ),
    );
    const sand = [0xb25b49, 0x7c3a42, 0x59283a, 0x331f32, 0x171425][i];
    ridge(dune, sand);
    for (let x = 0; x < W; x++) {
      const slope = dune[x] - dune[x - 8];
      if (slope >= 0) rect(x, dune[x], 1, 1 + slope, color(0x210e23), 0.32);
      else dot(x, dune[x], color(0xffbc70), 0.44 - i * 0.08);
    }
  }
  ridge(
    lineProfile(
      [
        [0, 170],
        [150, 183],
        [219, 189],
        [268, 187],
        [327, 184],
        [381, 177],
        [512, 172],
      ],
      0.66,
    ),
    0x0e101d,
    0x492637,
  );
}

function cityLights() {
  gradient([
    [0, 0x0e1023],
    [48, 0x2d2349],
    [97, 0x715185],
    [135, 0xcd7795],
    [165, 0x704370],
    [H, 0x101225],
  ]);
  stars(120, 85);
  clouds(29, 70, 118, 0xf9a5ac);
  // Distant districts lose contrast with each layer of atmospheric haze.
  for (let layer = 0; layer < 4; layer++) {
    const base = 119 + layer * 16;
    const palette = [0x77537d, 0x4d3966, 0x282044, 0x13162e];
    const ink = color(palette[layer]);
    for (let x = 0; x < W;) {
      const w = int(4 + layer, 11 + layer * 3);
      const y = base + int(-14, 14) + Math.round(8 * Math.cos((x - mid) / 37));
      rect(x, y, w, H - y, ink);
      rect(x + 2, y - int(1, 4), Math.floor(w / 2), 7, ink);
      if (random() < 0.35) rect(x + 2, y - int(5, 17), 1, 18, ink);
      rect(x, y, w, 1, color(0xf5b5c4), 0.2);
      for (let i = x + 1; i < x + w - 1; i += 3)
        for (let j = y + 3; j < y + 31; j += 4) {
          if (random() > 0.26) continue;
          rect(
            i,
            j,
            int(1, 2),
            1,
            color(random() > 0.62 ? 0x89dadd : 0xffb582),
            0.18 + 0.14 * layer,
          );
        }
      x += w + int(0, 2);
    }
  }
  // Tapered relay station with a narrow crown and two beacons.
  const tower = (x, y, w) => {
    const ink = color(0x211f3f);
    rect(x, y, w, 159 - y, ink);
    rect(x + 2, y - 6, w - 4, 9, ink);
    rect(x + 3, y - 18, 1, 18, ink);
    rect(x + w - 4, y - 11, 1, 11, ink);
    dot(x + 3, y - 18, color(0xffb599));
    rect(x, y + 2, w, 1, color(0xcc84b2));
    rect(x + 2, y + 5, 1, 13, color(0x75cbd5), 0.72);
    rect(x + 3, y + 21, 2, 10, color(0x68538b));
    for (let j = y + 7; j < 151; j += 5)
      if (random() > 0.24) rect(x + w - 3, j, 2, 1, color(0xffb7a6), 0.65);
  };
  tower(302, 83, 12);
  tower(196, 99, 10);
  const near = color(0x0c1024);
  for (let x = 0; x < W; x++) {
    const y = Math.round(159 + 8 * Math.cos((x - mid) / 46));
    rect(x, y, 1, 4, near);
    if (x % 17 === 0) dot(x, y, color(0x84dfed), 0.74);
    if (x % 62 < 4) rect(x, y, 1, 43, near);
  }
  ridge(
    lineProfile(
      [
        [0, 148],
        [125, 162],
        [212, 186],
        [285, 187],
        [381, 162],
        [512, 170],
      ],
      0.35,
    ),
    0x090f1d,
    0x463253,
  );
}

function lowOrbit() {
  gradient([
    [0, 0x070d19],
    [63, 0x101f30],
    [123, 0x254353],
    [H, 0x0b1625],
  ]);
  stars(106, 108);
  moon(202, 57, 6, 0x8bb9bc);
  moon(215, 50, 2, 0x53798c);
  // The planet's tangent is the only bright contour. Limit the atmosphere
  // to a handful of discrete bands, with broken coastlines on the night side.
  const r = 350;
  for (let x = 0; x < W; x++) {
    const rim = Math.round(114 + r - Math.sqrt(r * r - (x - mid - 18) ** 2));
    for (let y = rim - 51; y < H; y++) {
      const d = y - rim;
      if (d < 0) {
        dot(x, y, color(0x6dc9bc), Math.floor(16 * Math.exp(d / 12)) / 16);
      } else {
        const base = blend(
          color(0x275a64),
          color(0x081220),
          Math.min(1, d / 54),
        );
        dot(x, y, base);
        if (d < 2) dot(x, y, color(d === 0 ? 0xa6dccd : 0x71a5aa));
      }
    }
  }
  for (let i = 0; i < 460; i++) {
    const x = int(0, W),
      d = int(3, 52);
    const y = Math.round(114 + r - Math.sqrt(r * r - (x - mid - 18) ** 2)) + d;
    rect(x, y, int(2, 16), int(1, 2), color(0x0c2437), random() * 0.43);
    if (d > 10 && random() > 0.73)
      rect(x, y, int(1, 2), 1, color(0xefca93), random() * 0.63);
  }
  ridge(
    lineProfile([
      [0, 182],
      [183, 190],
      [261, 189],
      [351, 190],
      [512, 180],
    ]),
    0x070f1c,
    0x152331,
  );
}

for (const [name, draw] of Object.entries({
  "blue-hour": blueHour,
  "red-sands": redSands,
  "city-lights": cityLights,
  "low-orbit": lowOrbit,
})) {
  seed = 5991;
  draw();
  await sharp(pixels, { raw: { width: W, height: H, channels: 3 } })
    .webp({ lossless: true, effort: 6 })
    .toFile("public/planner/" + name + ".webp");
}
