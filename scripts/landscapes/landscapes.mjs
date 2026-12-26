import {
  W,
  H,
  mid,
  pixels,
  random,
  int,
  blend,
  color,
  dot,
  rect,
  gradient,
  stars,
  moon,
  clouds,
  lineProfile,
  ridge,
  pine,
  line,
  oval,
  polygon,
  glow,
  field,
  beacon,
  cloudBank,
  rockShelf,
} from "./raster.mjs";
function blueHour() {
  gradient([
    [0, 0x070f21],
    [50, 0x162955],
    [97, 0x366594],
    [140, 0x91bfd1],
    [H, 0x142039],
  ]);
  // Folded curtains with a brighter lower fringe, above the mountains.
  for (let x = 0; x < W; x++) {
    const bottom = 62 + 13 * Math.sin(x / 43) + 6 * Math.sin(x / 16);
    const intensity = field(x * 0.04, 17.3) * 0.23 + 0.07;
    for (let i = 0; i < 49; i++) {
      dot(x + Math.floor(0.29 * i), bottom - i, 0x5fdddb, intensity * (1 - i / 49) ** 2);
    }
  }
  stars(184, 88);
  glow(310, 50, 34, 34, 0x90ccff, 0.22);
  cloudBank(83, 9, 0x325581, 0x85b3dc, 0.43, 2);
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
  // Reflections pick up the amber lights of a few lakeside cabins.
  for (const x of [202, 209, 215, 305, 315, 327]) {
    const y = int(140, 144);
    rect(x, y, 5, 5, 0x0e2034);
    polygon(
      [
        [x - 1, y + 1],
        [x + 2, y - 3],
        [x + 6, y + 1],
      ],
      0x7299b1,
    );
    line(x - 1, y + 1, x + 2, y - 3, 0xb1cddc);
    beacon(x + 1, y + 2, 0xffbe74, 4);
    dot(x + 3, y + 2, 0xffd197);
  }
  // Reflections use displaced scanlines so the water stays flat.
  const lake = 148;
  for (let y = lake; y < 188; y++) {
    const tint = blend(color(0x6297ac), color(0x152a49), (y - lake) / 38);
    const offset = int(-3, 3);
    for (let x = 0; x < W; x++) {
      const sample =
        3 * ((lake - 1 - Math.floor((y - lake) * 1.4)) * W + Math.max(0, Math.min(W - 1, x + offset)));
      dot(x, y, blend(tint, pixels.subarray(sample, sample + 3), 0.49));
    }
    for (let i = 0; i < 20; i++) rect(int(0, W), y, int(2, 9), 1, color(0x93c2d5), random() * 0.23);
  }
  for (let i = 0; i < 23; i++)
    rect(309 + int(-7, 7), int(149, 178), int(1, 5), 1, color(0xb3dce5), random() * 0.46);
  for (const x of [202, 210, 306, 317]) {
    for (let i = 0; i < 9; i++)
      rect(x + int(-2, 2), 149 + i * 2, int(1, 3), 1, 0xfbae7d, 0.5 * (1 - i / 10));
  }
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
  rockShelf(189, 0x081420, 0x24465f);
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
  cloudBank(68, 15, 0x66334a, 0xe98574, 0.48, 11);
  glow(205, 91, 60, 58, 0xff9253, 0.59);
  const sx = 205,
    sy = 91,
    r = 16;
  for (let y = -r; y <= r; y++) {
    if ([4, 9, 13, 16].includes(y)) continue;
    const half = Math.floor(Math.sqrt(r * r - y * y));
    rect(sx - half, sy + y, 1 + 2 * half, 1, blend(color(0xffdb94), color(0xffac64), (y + r) / (r * 2)));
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
  for (const x of [168, 229, 310, 316, 320, 362]) {
    for (let j = 0; j < 6; j++) {
      line(x - 3, mesa[x] + j * 4 + 4, x + 4, mesa[x] + j * 4 + 3, 0xf69771, 0.34);
    }
  }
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
      Math.round(y0 + 7 * Math.sin(x / 35 + phase) + 4 * Math.sin(x / 21 + phase * 1.37)),
    );
    const sand = [0xb25b49, 0x7c3a42, 0x59283a, 0x331f32, 0x171425][i];
    ridge(dune, sand);
    for (let x = 0; x < W; x++) {
      const slope = dune[x + 1] - dune[x - 2];
      for (let k = 1; k <= 16; k++) {
        const f = field((x + k * 0.92) / 10, k / 3.8);
        if (f > 0.51)
          dot(x, dune[x] + k, slope > 0 ? 0x381830 : 0xf6a45d, (f - 0.44) * 0.63 * (1 - i * 0.16));
        if (k < 5 && slope <= 0 && k % 2 === 0 && f > 0.39)
          dot(x, dune[x] + k, 0xf69a65, 0.19 - i * 0.035);
      }
    }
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
  // Backlit saguaro silhouettes at the edge of the basin.
  for (const [x, y, h] of [
    [190, 185, 19],
    [196, 186, 11],
    [309, 186, 14],
    [335, 185, 24],
  ]) {
    const ink = 0x151224;
    rect(x, y - h, 3, h, ink);
    line(x, y - h, x, y - 5, 0xb35c4e, 0.63);
    for (const side of [-1, 1]) {
      const j = y - Math.floor((side === 1 ? 0.39 : 0.55) * h);
      line(x + 1, j, x + 1 + side * 4, j - 2, ink);
      rect(x + side * 4, j - 6, 2, 5, ink);
    }
  }
  rockShelf(188, 0x0e101d, 0x4e2334);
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
  stars(154, 85);
  cloudBank(89, 21, 0x4d3366, 0xe6a1bc, 0.56, 3);
  glow(216, 120, 122, 69, 0xfa8f97, 0.45);
  // City traffic follows a thin flight corridor above the roofs.
  for (const [x, y] of [
    [191, 65],
    [207, 62],
    [304, 43],
    [319, 47],
  ]) {
    line(x - 13, y, x - 1, y, 0xffafbc, 0.28);
    rect(x - 2, y, 5, 1, 0x34254c);
    dot(x - 2, y, 0x9ee5de);
    dot(x + 3, y, 0xffb498);
  }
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
      rect(x, y, w, 1, 0xf5b5c4, 0.28);
      if (layer > 0) {
        rect(x + w - 3, y + 1, 3, 23, 0x15142f, 0.32);
        if (x % 4 === 0) rect(x + 1, y + 3, 1, 9, x % 3 === 0 ? 0xe671ad : 0x8ecedb, 0.5);
      }
      for (let i = x + 1; i < x + w - 1; i += 3)
        for (let j = y + 3; j < y + 31; j += 4) {
          if (random() > 0.26) continue;
          rect(i, j, int(1, 2), 1, color(random() > 0.62 ? 0x89dadd : 0xffb582), 0.18 + 0.14 * layer);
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
    beacon(x + 3, y - 18, 0xffac85);
    glow(x + 2, y + 11, 9, 17, 0x56cfea, 0.27);
    rect(x - 2, y + 18, w + 3, 2, 0x31254f);
    rect(x - 1, y + 18, w + 2, 1, 0xb074af);
    rect(x, y + 2, w, 1, color(0xcc84b2));
    rect(x + 2, y + 5, 1, 13, color(0x75cbd5), 0.72);
    rect(x + 3, y + 21, 2, 10, color(0x68538b));
    for (let j = y + 7; j < 151; j += 5)
      if (random() > 0.24) rect(x + w - 3, j, 2, 1, color(0xffb7a6), 0.65);
  };
  tower(302, 83, 12);
  tower(196, 99, 10);
  for (const [x, y] of [
    [215, 130],
    [292, 139],
    [330, 123],
  ]) {
    rect(x, y, 5, 15, 0x292041);
    const pink = 0xff7aba;
    rect(x + 1, y + 1, 3, 13, pink, 0.37);
    for (let i = 0; i < 4; i++) rect(x + 2 - (i % 2), y + 2 + i * 3, 2, 2, pink);
    glow(x + 2, y + 7, 11, 19, pink, 0.34);
  }
  const near = color(0x0c1024);
  for (let x = 0; x < W; x++) {
    const y = Math.round(159 + 8 * Math.cos((x - mid) / 46));
    rect(x, y, 1, 4, near);
    dot(x, y, 0x576baf, 0.7);
    if (x >= 184 && x < 218) {
      rect(x, y - 4, 1, 4, 0x24243c);
      if (x % 8 !== 0) rect(x, y - 3, 1, 2, 0xffb480, 0.79);
      if (x === 217) beacon(x, y - 3, 0xffb998);
    }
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
  for (let x = 151; x < 362; x += 4) {
    const y = 185 - Math.floor(Math.abs(x - 250) * 0.16);
    rect(x, y, 1, 8, 0x131827);
    if (x % 16 === 7) beacon(x, y, 0x85cded, 2);
  }
  rockShelf(189, 0x090f1d, 0x343054);
}

function lowOrbit() {
  gradient([
    [0, 0x070d19],
    [63, 0x101f30],
    [123, 0x254353],
    [H, 0x0b1625],
  ]);
  for (let x = 0; x < W; x++)
    for (let y = 0; y < 116; y++) {
      const cloud = field(x / 44, y / 16);
      const band = 1 - Math.abs(y - 58 + (x - mid) * 0.45) / 49;
      if (band > 0 && cloud > 0.38) dot(x, y, 0x7699b7, (cloud - 0.38) * band * 0.42);
    }
  stars(222, 108);
  glow(202, 57, 21, 21, 0x90c7dd, 0.12);
  moon(202, 57, 7, 0x8bb9bc);
  oval(204, 58, 5, 6, 0x294557, 0.59);
  oval(206, 58, 3, 5, 0x152c40, 0.56);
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
        const base = blend(color(0x275a64), color(0x081220), Math.min(1, d / 54));
        dot(x, y, base);
        const coast = field((x + d * 0.65) / 23, Math.sqrt(d) * 2.25);
        if (coast > 0.48) dot(x, y, 0x081c2f, Math.min(0.55, (coast - 0.48) * 3));
        if (coast > 0.48 && coast < 0.55 && d > 5 && d < 48 && random() < 0.26) {
          dot(x, y, 0xffc785, 0.22 + random() * 0.47);
          if (random() < 0.12) glow(x, y, 5, 3, 0xe7933b, 0.35);
        }
        if (d < 24 && field(x / 33, d * 0.26) > 0.65) dot(x, y, 0x8ad4d2, 0.21);
        if (d < 2) dot(x, y, color(d === 0 ? 0xa6dccd : 0x71a5aa));
      }
    }
  }
  for (let i = 0; i < 460; i++) {
    const x = int(0, W),
      d = int(3, 52);
    const y = Math.round(114 + r - Math.sqrt(r * r - (x - mid - 18) ** 2)) + d;
    rect(x, y, int(2, 16), int(1, 2), color(0x0c2437), random() * 0.43);
    if (d > 10 && random() > 0.73) rect(x, y, int(1, 2), 1, color(0xefca93), random() * 0.63);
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

export { blueHour, redSands, cityLights, lowOrbit };
