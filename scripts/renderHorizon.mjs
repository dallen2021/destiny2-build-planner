// Offline renderer for the planner. Run with Node 22 from the repository root.
// No input textures. Coordinates are in image heights relative to the top center.
import sharp from "sharp";

const height = 1920;
const width = 4096;
const rgb = new Float32Array(width * height * 3);
let seed = 42921;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const values = Float32Array.from(
  { length: 1024 * 1024 },
  () => random() * 2 - 1,
);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (x) => Math.min(1, Math.max(0, x));
const step = (a, b, x) => smooth(clamp((x - a) / (b - a)));
const bell = (x) => Math.exp(-x * x);

function noise(x, y) {
  const u = Math.floor(x),
    v = Math.floor(y);
  const i = u & 1023,
    j = (u + 1) & 1023,
    k = (v & 1023) * 1024,
    l = ((v + 1) & 1023) * 1024;
  const f = smooth(x - u);
  return lerp(
    lerp(values[k + i], values[k + j], f),
    lerp(values[l + i], values[l + j], f),
    smooth(y - v),
  );
}

// Rotate each octave to break up axis-aligned patterns.
function fbm(x, y, n = 7, decay = 0.54) {
  let sum = 0,
    weight = 0.56;
  for (let i = 0; i < n; i++) {
    sum += noise(x, y) * weight;
    const oldX = x;
    x = x * 1.64 - y * 1.21 + 19.54;
    y = oldX * 1.21 + y * 1.64 - 5.23;
    weight *= decay;
  }
  return sum;
}
function mix(p, r, g, b, t) {
  rgb[p] = lerp(rgb[p], r, t);
  rgb[p + 1] = lerp(rgb[p + 1], g, t);
  rgb[p + 2] = lerp(rgb[p + 2], b, t);
}
function light(p, r, g, b, t) {
  rgb[p] += r * t;
  rgb[p + 1] += g * t;
  rgb[p + 2] += b * t;
}

const cy = 0.405,
  radius = 0.324;
function stars() {
  for (let n = 0; n < 11200; n++) {
    const x = random() * width,
      y = random() * height * 0.72;
    if (Math.hypot(x - width / 2, y - cy * height) < radius * height) continue;
    const f = Math.pow(random(), 9),
      s = 0.5 + 0.94 * f,
      a = (0.17 + f) * (1 - y / height);
    const size = f > 0.9 ? 24 : 4;
    const tint = random();
    for (let j = -size; j <= size; j++)
      for (let i = -size; i <= size; i++) {
        const u = Math.round(x) + i,
          v = Math.round(y) + j;
        if (u < 0 || v < 0 || u >= width || v >= height) continue;
        const dx = u - x,
          dy = v - y,
          d2 = dx * dx + dy * dy;
        let sparkle = Math.exp(-d2 / s);
        if (size > 4)
          sparkle +=
            0.09 * Math.exp(-d2 / 64) +
            0.3 * Math.exp(-Math.abs(dx * dy) - d2 / 126);
        light(
          (v * width + u) * 3,
          177 + 78 * tint,
          218,
          290 - 85 * tint,
          a * sparkle,
        );
      }
  }
}

function sky(x, y, p) {
  const r = Math.sqrt(x * x + (y - cy) ** 2);
  const d = r - radius;
  const a = Math.atan2(y - cy, x);
  const u = x * 4.8,
    v = (y + x * 0.38) * 6;
  const warp = fbm(u + 42, v - 13, 5);
  const cloud = fbm(u + warp, v + warp * 1.9, 9, 0.62);
  const grain = fbm(u * 4 + cloud * 2, v * 4 + cloud * 3, 6, 0.64);
  const lane = bell((y - 0.305 + 0.42 * x + warp * 0.175) / 0.148);
  const gas = clamp(0.43 + 0.68 * cloud + 0.29 * grain + 0.25 * warp);
  const dust = lane * gas * gas + 0.12 * gas;
  const dusk = step(-0.05, 0.75, y);
  mix(p, 5 + 17 * dusk, 11 + 28 * dusk, 22 + 42 * dusk, 1);
  light(p, 57, 113, 178, dust);
  light(p, 95, 48, 18, dust * step(0.86, 0.24, Math.abs(x)));
  // Ray/sphere intersection and cool penumbra inside the eclipse.
  const z = Math.sqrt(Math.max(0, 1 - (r / radius) ** 2));
  if (d < 0) {
    const edge = (1 - z) ** 2;
    const band = fbm(
      x * 8 + warp * 0.17,
      16 * y + z * 0.88 + cloud * 0.2,
      8,
      0.59,
    );
    const haze = clamp(
      (0.22 + grain * 0.13 + band * 0.28 + edge * 0.65) * (0.38 + y),
    );
    mix(p, 7 + 23 * haze, 12 + 38 * haze, 24 + 66 * haze, 1);
    light(p, 43, 35, 28, haze * (cloud + 0.52));
  }
  const delta = Math.abs(d);
  const backlight =
    0.42 +
    0.42 * bell((a + 2.25) / 0.55) +
    0.3 * bell((a + 0.5) / 0.35) +
    0.24 * (y + 0.44);
  const angular =
    noise(Math.cos(a) * 15, Math.sin(a) * 15) +
    0.5 * noise(103 * a, 1) +
    0.3 * noise(380 * a, 4);
  const rays = clamp(0.53 + 0.22 * angular + 0.28 * grain);
  const plume = clamp(0.52 + 0.65 * cloud + 0.35 * grain + 0.24 * angular);
  const outer = d > 0 ? 1 : 0.38;
  light(
    p,
    181,
    84,
    26,
    outer * backlight * bell(delta / (0.086 + 0.09 * plume)) * (0.24 + plume),
  );
  light(
    p,
    165,
    77,
    15,
    outer * backlight * bell(delta / 0.13) * rays * rays * 0.48,
  );
  light(
    p,
    238,
    139,
    41,
    backlight * Math.exp(-delta / (0.007 + 0.009 * plume)) * (0.46 + plume),
  );
  light(p, 255, 203, 114, backlight * Math.exp(-delta / 0.0016) * 1.48);
  // Glare and sunlit vapor among the distant peaks.
  const vapor = fbm(4 * x + 8, y * 16 + cloud * 0.63, 8, 0.6);
  const line = bell((y - 0.68 + 0.095 * vapor) / 0.157);
  light(
    p,
    231,
    127,
    56,
    Math.max(0, 0.86 + 0.74 * vapor + 0.3 * cloud + 0.1 * grain) *
      line *
      bell(x / 0.52),
  );
  light(p, 255, 194, 129, bell((y - 0.713) / 0.069) * bell(x / 0.38) * 1.28);
}

// Opaque ridges projected back to front. Surface slopes are sampled from the
// same height field as the silhouette, giving the snow and scree their relief.
function terrain(layer) {
  const shift = 15 * layer + 3;
  const base = 0.737 + layer * 0.046;
  const relief = 0.156 - layer * 0.013;
  const columns = new Float32Array(width);
  const prev = new Float32Array(width);
  const crest = new Float32Array(width).fill(1);
  const depth = 330;
  for (let row = 0; row <= depth; row++) {
    const z = row / depth;
    for (let i = 0; i < width; i++) {
      const x = (i - width / 2) / height;
      const u = x * (5 + layer * 0.7) + shift;
      const v = z * 1.29 + shift + 0.19 * x;
      const scale = step(0.04, 0.5, Math.abs(x) + 0.056 * noise(u * 3, shift));
      let h = 0,
        f = 1,
        w = 0.65;
      for (let k = 0; k < 8; k++) {
        const n =
          1 -
          Math.abs(
            noise((u + 0.27 * z + 0.19 * noise(u * 0.85, v)) * f, v * f),
          );
        h += w * n * n;
        f *= 2.08;
        w *= 0.49;
      }
      const y =
        base +
        z * 0.177 -
        relief * (0.18 + 1.1 * scale) * (0.17 + h) +
        0.027 * noise(u * 0.74, 8);
      columns[i] = y;
      crest[i] = Math.min(crest[i], y);
      const top = Math.floor((row ? Math.min(y, prev[i]) : y) * height),
        bottom = row ? Math.ceil(Math.max(prev[i], y) * height) : height;
      if (top >= bottom) continue;
      const slope = (y - (columns[i - 1] ?? y)) * height;
      const fall = ((row ? y - prev[i] : 0) * depth) / 0.18;
      const lighting = clamp(
        (Math.sign(x) * slope + 0.09 * fall) /
          Math.sqrt(1 + slope * slope + fall * fall * 0.1),
      );
      const rim = step(0.022, 0, y - crest[i]);
      const snow = clamp((base - y) * 8 - 0.28) * lighting;
      const fog = (1 - layer * 0.21) * (0.2 + 0.7 * bell(x / 0.57));
      const key = lighting * (0.32 + 0.35 * rim) + snow * 0.8;
      const reflected = bell(x / 0.44);
      const red = 10 + fog * 139 + key * (47 + 74 * reflected);
      const green = 17 + fog * 103 + key * (59 + 35 * reflected);
      const blue = 29 + fog * 81 + key * 71;
      for (let j = top; j < bottom && j < height; j++) {
        mix((j * width + i) * 3, red, green, blue, 1);
      }
    }
    prev.set(columns);
  }
  for (let j = Math.floor(0.42 * height); j < height; j++) {
    for (let i = 0; i < width; i++) {
      const x = (i - width / 2) / height,
        y = j / height;
      if (y < crest[i]) continue;
      const fog = fbm(6 * x + shift, 45 * y, 6, 0.64);
      const mist =
        clamp(0.47 + 0.77 * fog) * step(crest[i] - 0.02, base + 0.01, y);
      light(
        (j * width + i) * 3,
        218,
        137,
        80,
        mist * bell(x / 0.59) * (1 - layer * 0.19),
      );
    }
  }
}

function floor(x, y, p) {
  const depth = y - 0.87;
  if (depth < -0.02) return;
  const ripple = fbm(x * 11, depth * 63, 6, 0.64);
  if (depth < -0.006 + 0.008 * ripple) return;
  const perspective = 1 / (0.29 + depth * 3);
  const u = x * perspective,
    v = perspective;
  const rock = fbm(u * 13, v * 13, 6, 0.65);
  const crack = Math.abs(fbm(u * 5 + rock * 0.41, v * 5, 5));
  const reflection = bell(x / 0.36) * Math.exp(-Math.max(0, depth) * 19);
  const ridges =
    clamp(0.18 + rock * 0.75 + 0.32 * ripple) * step(0, 0.05, crack);
  mix(p, 8 + 21 * ridges, 12 + 25 * ridges, 21 + 30 * ridges, 1);
  light(p, 204, 126, 66, reflection * (0.12 + ridges * 1.36));
  light(
    p,
    241,
    170,
    88,
    reflection * step(0.009, 0.001, depth) * (0.76 + 0.42 * ripple),
  );
}
for (let j = 0; j < height; j++)
  for (let i = 0; i < width; i++) {
    sky((i - width / 2) / height, j / height, (j * width + i) * 3);
  }
stars();
for (let k = 0; k < 4; k++) terrain(k);
for (let j = Math.floor(height * 0.84); j < height; j++)
  for (let i = 0; i < width; i++) {
    floor((i - width / 2) / height, j / height, (j * width + i) * 3);
  }
const pixels = Buffer.alloc(width * height * 3);
for (let i = 0; i < rgb.length; i += 3) {
  const dither = (random() + random() - 1) * 2.2;
  for (let c = 0; c < 3; c++) {
    const value = rgb[i + c];
    const mapped =
      value < 185 ? value : 255 - 70 * Math.exp((185 - value) / 70);
    pixels[i + c] = Math.round(Math.max(0, Math.min(255, mapped + dither)));
  }
}
const frame = sharp(pixels, { raw: { width, height, channels: 3 } });
await frame
  .clone()
  .webp({ quality: 90, effort: 6 })
  .toFile("public/planner/eclipse.webp");
await frame
  .extract({ left: width / 2 - 960, top: 0, width: 1920, height: 1920 })
  .resize(1280)
  .webp({ quality: 88, effort: 6 })
  .toFile("public/planner/eclipse-small.webp");
