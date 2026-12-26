// Offline light and texture passes for Starfall. Coordinates in the sky
// are measured in frame heights from the top center. No input textures.
import sharp from "sharp";
import { begin, random, noise } from "./raster.mjs";

const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (v) => v * v * (3 - 2 * v);
const step = (lo, hi, v) => ease(clamp((v - lo) / (hi - lo)));
const bell = (d) => Math.exp(-d * d);
const span = (t, start, end, blur) =>
  step(start - blur, start + blur, t) * step(end + blur, end - blur, t);

// Rotate between octaves so grid lines don't run through the wisps.
function clouds(x, y, octaves = 7) {
  let n = 0,
    weight = 1;
  for (let i = 0; i < octaves; i++) {
    n += weight * (noise(x, y) - 0.5);
    const u = x;
    x = x * 1.82 + y * 1.06 + 13;
    y = y * 1.82 - u * 1.06 - 28;
    weight *= 0.54;
  }
  return n;
}

function surface(width, height, shade) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  if (shade) {
    for (let y = 0, p = 0; y < height; y++) {
      for (let x = 0; x < width; x++, p += 4) shade(x + 0.5, y + 0.5, rgba, p);
    }
  }
  return { rgba, width, height };
}
const webp = ({ rgba, width, height }) => sharp(rgba, { raw: { width, height, channels: 4 } });
const save = (layer, name, quality = 92) =>
  webp(layer)
    .webp({ quality, effort: 5, smartSubsample: true })
    .toFile("public/planner/starfall-" + name + ".webp");

function galaxy() {
  const height = 1200,
    width = 3000;
  const sky = surface(width, height, (i, j, pixels, p) => {
    const x = (i - width * 0.5) / height,
      y = j / height;
    // A molecular cloud, cut by a lane of absorbing dust. The frequency
    // of the dust detail increases towards the hottest part of the field.
    const u = x * 4.1 - y * 1.6;
    const v = (y - 0.437 + 0.66 * x) * 5.2;
    const a = clouds(u + 17, v - 13, 5),
      b = clouds(u - 5, v + 15, 5);
    const t = v + 0.67 * a + 0.34 * b;
    const haze = clouds(u * 1.3 + 0.84 * b, v * 1.7 + 0.86 * a, 8);
    const gas = clouds(u * 2.4 + 1.2 * haze + 19, v * 3.5 + 1.4 * b - 39, 7);
    const dust = clouds(u * 4 + gas, v * 6 + haze * 2 - 14, 6);
    const rim = bell((t + 0.23 * haze) / 0.52);
    const lane = bell((t - 0.09 + 0.28 * gas) / 0.16);
    const density = clamp(0.52 + 0.48 * haze + 0.39 * gas + 0.24 * dust);
    const depth = clamp(0.53 + 0.95 * gas + 0.28 * dust - 0.34 * haze);
    const plume = (0.29 + 1.18 * density) * bell(t / 1.45);
    const center = bell((x - 0.17) / 0.59);
    const absorption = 1 - 0.8 * lane * depth - 0.55 * depth ** 3;
    const hot = Math.max(0, absorption * rim * (0.17 + 1.74 * density ** 2) * center);
    const scatter = bell((y - 0.435) / 0.395) * bell(x / 0.67) * (0.58 + 0.3 * a + 0.48 * b);
    const lilac = step(-0.19, 0.32, x + 0.28 * a - 0.1 * haze);
    const light = plume * center * (0.9 - 0.67 * depth ** 2);
    const grain = (random() - 0.5) * (3 + 18 * hot);
    const r = 4 + 9 * scatter + (16 + 27 * lilac) * light + (62 + 58 * lilac) * hot;
    const g = 7 + 22 * scatter + (41 - 10 * lilac) * light + (109 - 12 * lilac) * hot;
    const bl = 18 + 52 * scatter + (72 + 8 * lilac) * light + 147 * hot;
    pixels[p] = r + grain;
    pixels[p + 1] = g + grain;
    pixels[p + 2] = bl + grain;
    pixels[p + 3] = 255;
  });
  // Fine stars follow the cloud, with a sparser distribution elsewhere.
  for (let i = 0; i < 23500; i++) {
    const x = random() * width;
    const y =
      i < 14000
        ? random() * height
        : 0.45 * height - 0.66 * (x - width / 2) + (random() + random() - 1) * height * 0.23;
    if (y < 0 || y >= height) continue;
    const bright = random() ** 14;
    star(sky, x, y, 0.36 + 0.75 * bright, (0.14 + bright) * (i < 14000 ? 1.05 : 0.62), random());
  }
  for (const [u, v, r] of [
    [0.242, 0.212, 2.6],
    [-0.207, 0.534, 1.68],
    [0.365, 0.359, 1.4],
    [-0.33, 0.081, 1.4],
    [0.183, 0.656, 1.42],
  ]) {
    star(sky, width / 2 + u * height, v * height, r, 1.52, r > 2 ? 0.95 : 0.19);
  }
  return sky;
}

// A compact core, diffuse halo and a diffraction cross on bright stars.
function star({ rgba, width, height }, x, y, r, power, tint) {
  const size = Math.ceil(r * (r > 1.25 ? 26 : r > 0.82 ? 7 : 2));
  for (let j = Math.max(0, Math.floor(y) - size); j < Math.min(height, y + size); j++) {
    for (let i = Math.max(0, Math.floor(x) - size); i < Math.min(width, x + size); i++) {
      const dx = (i - x) / r,
        dy = (j - y) / r;
      const d = dx * dx + dy * dy;
      const beam = bell(dy * 3) * bell(dx / 9) + bell(dx * 3) * bell(dy / 6);
      const light =
        power *
        (Math.exp(-d) +
          0.156 * Math.exp(-d / 14) +
          (r > 1.25 ? 0.41 * beam + 0.082 * Math.exp(-d / 254) : 0));
      const p = (j * width + i) * 4;
      rgba[p] += light * (157 + 146 * tint);
      rgba[p + 1] += light * 219;
      rgba[p + 2] += light * (331 - 139 * tint);
    }
  }
}
// Strata of dust and ice, separated by gaps. The same optical depths
// determine how much light reaches the gas giant beneath its rings.
function rings(r) {
  if (r < 1.13 || r > 2.6) return 0;
  const strata = 0.27 * noise(r * 27, 19) + 0.18 * noise(r * 128, 7) + 0.33 * noise(r * 333, 89);
  const disk =
    0.15 * span(r, 1.17, 1.41, 0.05) +
    0.6 * span(r, 1.41, 1.61, 0.024) +
    0.95 * span(r, 1.63, 1.94, 0.008) +
    0.55 * span(r, 2.015, 2.24, 0.02) +
    0.37 * span(r, 2.26, 2.35, 0.012);
  return clamp(
    disk * (0.68 + strata) +
      0.5 * bell((r - 1.97) * 136) +
      0.61 * bell((r - 2.388) * 158) +
      0.25 * bell((r - 2.57) * 93) +
      0.45 * bell((r - 1.375) * 168),
  );
}

// Belts follow latitude. A pair of differently stretched noise fields
// shear the gas along the equator and disturb the boundary of each belt.
function stripes(latitude, longitude) {
  const u = longitude * 2,
    v = latitude * 18;
  const eddies = clouds(u * 4, v * 1.32, 5);
  const f = v + 0.67 * clouds(u * 0.93 + eddies * 0.38, v * 0.56) + 0.34 * eddies;
  const fine = clouds(u * 2.38, f * 3.1, 6);
  return clamp(
    0.45 +
      0.13 * Math.sin(f * 1.7) +
      0.06 * Math.sin(f * 4.18) +
      0.22 * clouds(u * 0.46, f) +
      0.26 * fine +
      0.11 * eddies,
  );
}

// Rotate a unit sphere about the viewing axis. In this frame u is the
// long axis of the rings, v the projected short axis, and z faces us.
function giant() {
  const width = 1152,
    height = 720,
    radius = 216;
  const sin = Math.sin(0.39),
    cos = Math.cos(0.39);
  const tilt = 0.23,
    axis = Math.sqrt(1 - tilt ** 2);
  // Incoming sunlight in ring coordinates.
  const lu = 0.761,
    lv = -0.53,
    lz = -Math.sqrt(1 - lu * lu - lv * lv);
  const elevation = -axis * lv + tilt * lz;
  return surface(width, height, (i, j, rgba, p) => {
    const x = (i - width / 2) / radius,
      y = (j - height / 2) / radius;
    const u = x * cos - y * sin,
      v = x * sin + y * cos;
    const d = Math.hypot(u, v);
    if (d > 2.62) return;
    const limb = u * lu + v * lv;
    const brightness = clamp(limb);
    const corona = Math.exp(-Math.max(0, d - 1) * 11) * (0.18 + 0.82 * brightness);
    let r = 68,
      g = 155,
      b = 255;
    let a = corona * 0.56;
    if (d <= 1) {
      const z = Math.sqrt(1 - d * d);
      const lat = tilt * z - axis * v;
      const lon = Math.atan2(u, z * axis + v * tilt);
      const stripesValue = stripes(lat, lon);
      const angle = limb + lz * z;
      // Cast a ray towards the light and intersect it with the ring plane.
      const t = -lat / elevation;
      const block = t > 0 ? rings(Math.sqrt(Math.max(0, 1 + 2 * t * angle + t * t))) : 0;
      const sun = step(-0.19, 0.23, angle) * Math.sqrt(clamp(angle + 0.23)) * (1 - 0.77 * block);
      const bounce = (0.34 + 0.66 * stripesValue) * (0.56 + 0.44 * (1 - z));
      const haze = (1 - z) ** 3 * (0.21 + 0.79 * brightness);
      const fringe = bell((d - 1) * 92) * (0.24 + 0.76 * brightness);
      const salt = (random() - 0.5) * (3 + 12 * sun);
      const lit = step(0.32, 0.75, stripesValue);
      r = 6 + 18 * bounce + sun * (51 + 156 * lit) + haze * 96 + fringe * 157 + salt;
      g = 9 + 39 * bounce + sun * (135 + 86 * lit) + haze * 161 + fringe * 185 + salt;
      b = 24 + 64 * bounce + sun * (207 + 31 * lit) + haze * 192 + fringe * 202 + salt;
      a = 1;
    }
    // On the near side the rings occlude the planet. On the far side
    // only the parts outside the silhouette are visible.
    const distance = Math.hypot(u, v / tilt);
    const opacity = v > 0 || d > 1 ? rings(distance) : 0;
    if (opacity > 0) {
      const projected = limb + ((v * axis) / tilt) * lz;
      const closest = distance * distance - projected * projected;
      const sun = projected > 0 ? 1 : step(0.87, 1.14, closest);
      const sparkle =
        (0.84 + 0.27 * random()) * (0.66 + 0.29 * opacity + 0.14 * noise(distance * 63, 0));
      const light = sun * sparkle;
      const ice = step(1.44, 2.4, distance);
      const alpha = opacity + (1 - opacity) * a;
      const weight = opacity / alpha;
      r += (28 + light * (231 - 74 * ice) - r) * weight;
      g += (40 + light * (181 + 17 * ice) - g) * weight;
      b += (70 + light * (122 + 93 * ice) - b) * weight;
      a = alpha;
    }
    rgba[p] = r;
    rgba[p + 1] = g;
    rgba[p + 2] = b;
    rgba[p + 3] = 255 * a;
  });
}

function satellite() {
  return surface(256, 256, (i, j, rgba, p) => {
    const x = (i - 128) / 110,
      y = (j - 128) / 110;
    const d = x * x + y * y;
    if (d > 1) return;
    const z = Math.sqrt(1 - d);
    const h = clouds(5 * x + 2 * z, 5 * y);
    const crater = clouds(x * 36, z + 42 * y, 4);
    const angle = -0.48 * x - 0.75 * y - 0.45 * z + 0.075 * crater;
    const light = step(-0.125, 0.24, angle) * Math.sqrt(clamp(angle + 0.125));
    const rock = (0.76 + 0.35 * h + 0.28 * crater) * light;
    const rim = (1 - z) ** 3 * (0.26 + 0.74 * light);
    rgba[p] = 10 + 221 * rock + 94 * rim;
    rgba[p + 1] = 14 + 199 * rock + 124 * rim;
    rgba[p + 2] = 35 + 207 * rock + 199 * rim;
    rgba[p + 3] = 255;
  });
}
// Close horizon. Sample the cloud cover in foreshortened coordinates
// so details get smaller towards the limb. One point on it catches the sun.
function dawn() {
  const width = 2500,
    height = 430;
  return surface(width, height, (i, j, rgba, p) => {
    const x = (i - width / 2) / 1000,
      y = j / 1000 + 0.57;
    const h = y - 0.746 + 0.124 * x - 0.43 * x * x;
    const edge = Math.abs(h);
    const sun = bell((x - 0.218) * 7.3);
    const air = Math.exp(-edge * 71);
    const flash = bell(edge * 440);
    const halo = Math.exp(-edge * 19) * bell(x * 1.9);
    const ray = bell((x - 0.215) * 17) * Math.exp(-edge * 34);
    let r = 52 * air + 35 * halo + 147 * flash + 162 * sun * halo + 146 * ray;
    let g = 129 * air + 80 * halo + 149 * flash + 68 * sun * halo + 103 * ray;
    let b = 209 * air + 144 * halo + 147 * flash + 37 * sun * halo + 56 * ray;
    if (h > 0) {
      const v = Math.sqrt(h);
      const u = x * 0.98 + v * 0.65;
      const a = clouds(u * 10, v * 18, 6);
      const band = clouds(u * 21 + a, v * 37, 6);
      const cloud = clamp(0.24 + 0.47 * a + 0.35 * band);
      const ridge = clamp(0.2 + 0.7 * band - 0.5 * a);
      const fog = Math.exp(-h * 22);
      const light = (1.17 * cloud + 0.57 * ridge) * fog;
      const city =
        step(0.3, 0.73, a) * step(0.17, 0.39, band) * step(0.004, 0.03, h) * Math.exp(-h * 13);
      const lamps = city * (0.23 + 0.65 * noise(92 * u, v * 177) + 3 * random() ** 12);
      const fade = step(0.19, 0.08, h);
      r += 5 + (light * (35 + 67 * sun) + 248 * lamps) * fade;
      g += 10 + (light * (74 + 35 * sun) + 143 * lamps) * fade;
      b += 20 + (light * (123 + 21 * sun) + 56 * lamps) * fade;
    }
    const alpha = h > 0 ? 1 : clamp(air + halo + ray);
    if (alpha < 0.002) return;
    rgba[p] = r / alpha;
    rgba[p + 1] = g / alpha;
    rgba[p + 2] = b / alpha;
    rgba[p + 3] = 255 * alpha * step(0, 43, j);
  });
}

// A sparse transparent field for the closer, faster points of light.
function stardust() {
  const stars = surface(1600, 960);
  for (let k = 0; k < 170; k++) {
    const x = Math.floor(20 + random() * 1560),
      y = Math.floor(20 + random() * 920);
    const size = 0.52 + random() ** 5 * 1.67;
    const light = random() * 0.55 + 0.28;
    const warm = random() > 0.78;
    for (let j = -13; j <= 13; j++)
      for (let i = -13; i <= 13; i++) {
        const p = ((y + j) * 1600 + x + i) * 4;
        const d = (i * i + j * j) / (size * size);
        stars.rgba[p] = warm ? 255 : 180;
        stars.rgba[p + 1] = 222;
        stars.rgba[p + 2] = warm ? 176 : 255;
        stars.rgba[p + 3] = 255 * light * (Math.exp(-d) + 0.13 * Math.exp(-d / 19));
      }
  }
  return stars;
}

export async function renderStarfall() {
  begin(37902);
  const sky = galaxy();
  begin(9781);
  const planet = giant(),
    moon = satellite(),
    glow = dawn(),
    dust = stardust();
  await save(sky, "sky", 93);
  await save(planet, "giant", 94);
  await save(moon, "moon", 94);
  await save(glow, "dawn", 93);
  await save(dust, "dust");
  // Flatten a small version for the theme menu. Existing scenes don't
  // need to load the full moving layers just to display this thumbnail.
  const tile = async (layer, width, left, top) => ({
    input: await webp(layer).resize(width).png().toBuffer(),
    left,
    top,
  });
  await webp(sky)
    .resize(800)
    .composite([
      await tile(planet, 237, 196, 23),
      await tile(moon, 34, 468, 135),
      await tile(glow, 800, 0, 182),
    ])
    .webp({ quality: 90 })
    .toFile("public/planner/starfall.webp");
}
