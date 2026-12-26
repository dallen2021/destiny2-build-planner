// One deterministic pixel grid per scene. Landmarks near x=200 and x=312
// frame the Guardian at x=256 and stay inside the portrait crop.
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
  if (typeof rgb === "number") rgb = color(rgb);
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const start = (x + y * W) * 3;
  for (let k = 0; k < 3; k++) pixels[start + k] += (rgb[k] - pixels[start + k]) * alpha;
}
function rect(x, y, w, h, rgb, opacity = 1) {
  if (typeof rgb === "number") rgb = color(rgb);
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) dot(x + j, y + i, rgb, opacity);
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
      const shade = (s) => blend(a, b, Math.max(0, Math.min(1, (s - y0) / (y1 - y0))));
      const main = shade(band + 1),
        rim = shade(band - 1);
      for (let x = 0; x < W; x++) dot(x, y, y % 3 === 0 && (x + y) % 2 ? rim : main);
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
      if (r <= radius && (!cutout || Math.hypot(x - cutout, y + cutout * 0.56) > radius - 0.4)) {
        dot(cx + x, cy + y, rgb);
      } else if (r < radius * 2) dot(cx + x, cy + y, rgb, (1 - r / (radius * 2)) ** 2 * 0.12);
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
    rect(x + int(1, 9), y - 1, Math.round(length * 0.52), 1, rgb, strength * 0.85);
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
    const halfWidth = Math.floor((j / h) * h * 0.25 * (0.74 + 0.26 * Math.sin(j * 1.9)));
    rect(x - halfWidth, y - h + j, 1 + 2 * halfWidth, 1, ink);
  }
}

export function begin(value) {
  pixels.fill(0);
  seed = value;
}
export {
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
};
// Rasterize strokes and silhouettes without smoothing their edges.
export function line(x, y, x1, y1, ink, alpha = 1) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x), Math.abs(y1 - y))));
  for (let i = 0; i <= steps; i++)
    dot(x + ((x1 - x) * i) / steps, y + ((y1 - y) * i) / steps, ink, alpha);
}
export function polygon(points, ink, alpha = 1) {
  const rows = points.map((p) => p[1]);
  for (let y = Math.ceil(Math.min(...rows)); y < Math.max(...rows); y++) {
    const cuts = [];
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i],
        [x2, y2] = points[(i + 1) % points.length];
      if (y1 > y === y2 > y) continue;
      cuts.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const start = Math.round(cuts[i]);
      rect(start, y, Math.max(1, Math.round(cuts[i + 1]) - start), 1, ink, alpha);
    }
  }
}
export function oval(x, y, rx, ry, ink, alpha = 1) {
  for (let j = -ry; j <= ry; j++) {
    const w = Math.floor(rx * Math.sqrt(1 - (j / ry) ** 2));
    rect(x - w, y + j, w * 2 + 1, 1, ink, alpha);
  }
}
export function glow(x, y, rx, ry, ink, power) {
  const rgb = color(ink);
  for (let i = -rx; i <= rx; i++)
    for (let j = -ry; j <= ry; j++) {
      const d = (i / rx) ** 2 + (j / ry) ** 2;
      if (d < 1) dot(x + i, y + j, rgb, power * (1 - d) ** 3);
    }
}
export function beacon(x, y, ink, r = 4) {
  glow(x, y, r, r, ink, 0.4);
  dot(x, y, ink);
}

// Coordinate noise is independent of the drawing order. This lets the texture
// of a rock stay the same when a tree is added in a different layer.
function hash(x, y) {
  let t = Math.imul(x, 117809) + Math.imul(y, 19349663);
  t = Math.imul(t ^ (t >>> 15), 0x7feb352d);
  return ((t ^ (t >>> 16)) >>> 0) / 2 ** 32;
}
const ease = (x) => x * x * (3 - 2 * x);
export function noise(x, y) {
  const u = Math.floor(x),
    v = Math.floor(y);
  const a = ease(x - u),
    b = ease(y - v);
  return (
    (hash(u, v) * (1 - a) + hash(u + 1, v) * a) * (1 - b) +
    (hash(u, v + 1) * (1 - a) + hash(u + 1, v + 1) * a) * b
  );
}
export function field(x, y) {
  return (
    noise(x, y) * 0.54 +
    noise(x * 2.3 + 41, y * 1.95) * 0.28 +
    noise(x * 4.6, y * 4.4 + 7) * 0.13 +
    noise(x * 8.5, y * 9.7) * 0.05
  );
}

// Blended noise at several scales produces terraces of light in the cloud
// edges. The bright rim lies on the face nearest the rising sun.
export function cloudBank(y0, depth, dark, light, opacity, offset = 0) {
  const lo = color(dark),
    hi = color(light);
  for (let x = 0; x < W; x++) {
    const col = x / 43 + offset;
    const top = y0 - depth * (field(col, 4.2) * 1.6 - 0.36);
    const bottom = y0 + depth * (0.18 + 0.46 * field(col, 7));
    for (let y = Math.floor(top); y < bottom; y++) {
      const edge = (y - top) / depth;
      const f = field(col + 7, y / 9 + offset);
      const value = f + 0.13 - 0.3 * edge + 0.16 * (edge < 0.06 ? 1 : 0);
      if (value < 0.38) continue;
      const t = Math.min(1, Math.floor((value - 0.35) * 9) / 4);
      dot(x, y, blend(lo, hi, t), opacity * Math.min(1, (bottom - y) / 4));
    }
  }
}

export function rockShelf(y0, base, edge) {
  const profile = Array.from({ length: W }, (_, x) =>
    Math.floor(y0 + field(x / 10, 1.7) * 5 - 2 - 21 * ((x - mid) / mid) ** 2),
  );
  ridge(profile, base);
  profile.forEach((y, x) => {
    if (random() > 0.22) dot(x, y, edge, 0.63);
    for (let j = 1; j < 14; j++) {
      const f = field(x / 8 + j * 0.085, j / 2);
      if (f > 0.55) dot(x, y + j, edge, (f - 0.5) * 1.7 * (1 - j / 14));
    }
  });
}
