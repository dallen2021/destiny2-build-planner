import type { Scene } from "./pixel-scenes";
import { clamp, createShatter, hash } from "./pixel-shatter";

// The plainer painter, for browsers without WebGL. It draws the whole picture
// block by block, then moves the chunks that the pointer broke off.
const SKY = 16;
const WORLD = 12;
const RING = 6;
const MOTES = 3;
const LAND = 6;
const SHADES = 20;
const NEUTRAL = 12;
// Steps from one shade to the next, or soft dimming would show as bands.
const FINE = 4;
const toned = (shade: number) => Math.floor(clamp(shade, 0, SHADES - 1) * FINE);
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 0.5) / 16 - 0.5,
);

// One seamless cloud pattern shared by every scene, built on first use.
const N = 512;
let shared: Float32Array | undefined;
function clouds() {
  if (shared) return shared;
  const out = new Float32Array(N * N);
  let gain = 0.5;
  for (let cells = 8; cells <= 64; cells *= 2, gain *= 0.47) {
    const size = N / cells;
    const ease = Float32Array.from({ length: size }, (_, i) => {
      const f = i / size;
      return f * f * f * (f * (f * 6 - 15) + 10);
    });
    for (let y = 0; y < N; y++) {
      const top = Math.floor(y / size);
      const v = ease[y % size];
      for (let left = 0; left < cells; left++) {
        const x2 = (left + 1) % cells;
        const y2 = (top + 1) % cells;
        const a = hash(left + cells * 9, top);
        const b = hash(x2 + cells * 9, top);
        const c = hash(left + cells * 9, y2);
        const d = hash(x2 + cells * 9, y2);
        const from = a + (c - a) * v;
        const to = b + (d - b) * v;
        for (let i = 0; i < size; i++)
          out[y * N + left * size + i] += (from + (to - from) * ease[i]) * gain;
      }
    }
  }
  let low = 9;
  let high = 0;
  for (const n of out) {
    if (n < low) low = n;
    if (n > high) high = n;
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - low) / (high - low);
  return (shared = out);
}

function ramp(stops: string, steps: number) {
  const colors = stops
    .split(" ")
    .map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  return Array.from({ length: steps }, (_, i) => {
    const at = (i / Math.max(1, steps - 1)) * (colors.length - 1);
    const from = Math.min(colors.length - 2, Math.floor(at));
    return colors[from].map(
      (v, c) => v + (colors[from + 1][c] - v) * (at - from),
    );
  });
}
// Every color at every light level, packed for direct pixel writes.
function shadeTable(colors: number[][]) {
  const steps = SHADES * FINE;
  const table = new Uint32Array(colors.length * steps);
  colors.forEach((rgb, c) => {
    for (let step = 0; step < steps; step++) {
      const s = step / FINE;
      const [r, g, b] = rgb.map((v, i) => {
        const night = [5, 8, 16][i];
        return Math.round(
          s <= NEUTRAL
            ? night + ((v - night) * s) / NEUTRAL
            : Math.min(255, v * (1 + (s - NEUTRAL) * 0.11)),
        );
      });
      table[c * steps + step] = (255 << 24) | (b << 16) | (g << 8) | r;
    }
  });
  return table;
}

// One packed color at another brightness, with a little light added.
function tone(color: number, by: number, add: number) {
  const channel = (at: number) =>
    Math.min(255, ((color >>> at) & 255) * by + add) << at;
  return ((255 << 24) | channel(16) | channel(8) | channel(0)) >>> 0;
}

export type PixelField = ReturnType<typeof createField>;

export function createField({
  scene,
  cols,
  rows,
  focus,
  unit = 1,
  place = [1, 0],
  light = () => 1,
  calm = () => 0,
}: {
  scene: Scene;
  cols: number;
  rows: number;
  // Column the scene is centered on.
  focus: number;
  // Scene units per block, so a scene keeps its size when blocks change size.
  unit?: number;
  // Pulls the world toward the middle and moves it down on narrow screens.
  place?: [number, number];
  // Brightness from 0 to 1 at a block.
  light?: (x: number, y: number) => number;
  // How much bright colors give way at a block, from 0.
  calm?: (x: number, y: number) => number;
}) {
  const size = cols * rows;
  const pattern = clouds();
  const { world, motes, land } = scene;
  const colors = [
    ...ramp(scene.sky, SKY),
    ...ramp(world.colors, WORLD),
    ...ramp(world.ring ?? world.portal?.colors ?? world.colors, RING),
    ...ramp(motes.colors, MOTES),
    ...(land ? ramp(land.colors, LAND) : []),
  ];
  const table = shadeTable(colors);
  const bright = colors.map(([r, g, b]) => (r * 0.3 + g * 0.6 + b * 0.1) / 255);
  const dim = new Float32Array(size);
  const quiet = new Float32Array(size);
  for (let y = 0, i = 0; y < rows; y++)
    for (let x = 0; x < cols; x++, i++) {
      dim[i] = clamp(light(x, y), 0, 1);
      quiet[i] = calm(x, y);
    }

  // The picture before anything breaks off, kept while its clock stands still.
  const whole = new Uint32Array(size);
  let drawn: number | undefined;
  // The fallback already paints in 4–9px blocks. Break off one at a time.
  const shatter = createShatter({ cols, rows, fps: 30 });
  const bits = Array.from({ length: motes.count }, (_, i) => ({
    x: hash(i, 1) * cols,
    y: hash(i, 2) * rows,
    pace: 0.5 + hash(i, 3),
    color: SKY + WORLD + RING + Math.floor(hash(i, 4) * MOTES),
    big: hash(i, 5) > 0.72,
    beat: hash(i, 6) * 6.3,
  }));

  // Advances the chunks by one frame, and the drifting motes by some seconds.
  function step(seconds = 1 / 30) {
    shatter.step();
    if (!seconds) return;
    drawn = undefined;
    for (const b of bits) {
      b.x += ((motes.drift[0] * b.pace) / unit) * seconds;
      b.y += ((motes.drift[1] * b.pace) / unit) * seconds;
      b.x = ((b.x % cols) + cols) % cols;
      b.y = ((b.y % rows) + rows) % rows;
    }
  }
  const crest = new Float32Array(cols);
  const ringTilt = -0.36;
  const cos = Math.cos(ringTilt);
  const sin = Math.sin(ringTilt);
  const [sunX, sunY] = world.sun;
  const sunZ = Math.sqrt(Math.max(0.05, 1 - sunX * sunX - sunY * sunY));

  function picture(pixels: Uint32Array, t: number) {
    const [gx, gy] = scene.grain;
    const wx = scene.seed + t * scene.drift[0] * 1.7;
    const wy = scene.seed * 1.7 + t * scene.drift[1] * 1.7;
    const M = N - 1;
    const r2 = world.r * world.r;
    const inner = world.r * 0.8;
    // Each column has its own height of land.
    if (land)
      for (let x = 0; x < cols; x++) {
        const u = (x - focus) * unit + 4000;
        const lot = Math.floor(u / 7);
        const rough = pattern[(land.y & M) * N + ((u * 1.6) & M)];
        // Narrow gaps stand between the towers.
        const height = u % 7 < 1 ? 1 : hash(lot, 5) ** 0.6;
        const dip = land.towers ? height : rough;
        crest[x] = (land.y + place[1] + dip * land.drop) / unit;
      }
    for (let y = 0, i = 0; y < rows; y++)
      for (let x = 0; x < cols; x++, i++) {
        const u = (x - focus) * unit;
        const v = y * unit;
        const dots = bayer[(y & 3) * 4 + (x & 3)];
        let shade = NEUTRAL;
        let color: number;

        const dx = u - world.x * place[0];
        const dy = v - world.y - place[1];
        const d2 = dx * dx + dy * dy;
        const d = Math.sqrt(d2);
        let ring = 0;
        if (world.ring) {
          const a = dx * cos + dy * sin;
          const b = (dy * cos - dx * sin) * 3.7;
          const e = Math.sqrt(a * a + b * b) / world.r;
          // The far half of the ring passes behind the world.
          if (
            e > 1.3 &&
            e < 1.95 &&
            (b > 0 || d2 > r2) &&
            (e < 1.6 || e > 1.66)
          )
            ring = 0.35 + Math.sin(e * 23) * 0.3 + (1.95 - e) * 0.5;
        }
        const fold =
          pattern[((v * 0.9 + wy) & M) * N + ((u * 0.9 - wx * 0.6) & M)];
        const cloud =
          pattern[
            ((v * gy * 2.2 + fold * scene.fold * 1.6 - wy) & M) * N +
              ((u * gx * 2.2 + fold * scene.fold * 2 + wx) & M)
          ];
        if (land && y >= crest[x]) {
          const deep = ((y - crest[x]) * unit) / 60;
          const grit = land.towers ? hash(x, y) > 0.93 && deep > 0.05 : false;
          color =
            SKY +
            WORLD +
            RING +
            MOTES +
            (grit
              ? LAND - 1
              : Math.floor(
                  clamp(
                    (1 - deep) * (LAND - 2) + (fold - 0.5) * 3 + dots,
                    0,
                    LAND - 1,
                  ),
                ));
        } else if (ring) {
          color =
            SKY +
            WORLD +
            Math.floor(clamp(ring * RING + dots * 0.8, 0, RING - 1));
          // The near half throws a little light back.
          if (d2 < r2) shade += 1;
        } else if (world.hollow ? d < world.r && d > inner : d2 < r2) {
          const nx = dx / world.r;
          const ny = dy / world.r;
          let lit: number;
          if (world.hollow) {
            const across = (d - inner) / (world.r - inner);
            lit =
              0.35 +
              Math.sin(across * Math.PI) * 0.6 +
              Math.sin(Math.atan2(dy, dx) * 3 + t * 0.8) * 0.16;
          } else {
            const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
            lit = (nx * sunX + ny * sunY + nz * sunZ) * 0.86 + 0.1;
            // A thin bright rim, as if air is catching the light.
            if (nz < 0.28 && lit > 0.1) lit += (0.28 - nz) * 1.1;
          }
          // Cloud belts wrap around the globe and turn slowly.
          const belt =
            pattern[
              ((v * 3.4 + fold * 26) & M) * N +
                ((u * (1.1 + nx * nx) + t * 2.4 + fold * 30) & M)
            ];
          lit += (belt - 0.5) * world.belts * 1.6 * clamp(lit + 0.35, 0, 1);
          color =
            SKY +
            Math.floor(clamp(lit * WORLD + 0.5 + dots * 0.7, 0, WORLD - 1));
          if (world.portal) {
            const { x: px, y: py, w, h } = world.portal;
            const up = (py - dy) / h;
            const side = Math.abs(dx - px - up * w * 0.1);
            if (up > 0 && side < ((1 - up) * w) / 2) {
              // Mirrored down the middle, and slowly rising.
              const veins =
                pattern[
                  ((up * 300 + t * 2) & M) * N + (((side / w) * 380 + 40) & M)
                ];
              color =
                SKY +
                WORLD +
                Math.floor(
                  clamp((veins * 2 - 0.45) * RING + dots, 0, RING - 1),
                );
            }
          }
        } else {
          const near = Math.max(
            0,
            1 - Math.abs(d - (world.hollow ? inner : world.r)) / 34,
          );
          let value = (cloud - 0.5) * 1.5 + 0.36 + scene.level;
          value += near * near * world.glow;
          color = Math.floor(
            clamp(value * SKY + 0.5 + dots * 0.62, 0, SKY - 1),
          );
        }
        shade *= dim[i] / (1 + quiet[i] * bright[color] * dim[i]);
        pixels[i] =
          table[color * SHADES * FINE + toned(shade + 0.5 / FINE + dots * 0.3)];
      }

    // Motes float in front and glow in their own time.
    const dot = (x: number, y: number, color: number, power: number) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows) return;
      const i = y * cols + x;
      const by = (0.35 + dim[i] * 0.65) / (1 + quiet[i]);
      pixels[i] = table[color * SHADES * FINE + toned(power * by)];
    };
    for (const b of bits) {
      const x = Math.floor(b.x);
      const y = Math.floor(b.y);
      const pulse = Math.sin(t * (1 + b.pace) + b.beat);
      const power = NEUTRAL + pulse * 4;
      dot(x, y, b.color, power + 1);
      if (!b.big) continue;
      if (motes.shape === "star") {
        if (pulse < -0.2) continue;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ])
          dot(x + dx, y + dy, b.color, power * 0.55);
      } else if (motes.shape === "petal") {
        dot(x + 1, y, b.color, power * 0.9);
        dot(x + (pulse > 0 ? 1 : 0), y + 1, b.color, power * 0.65);
      } else if (motes.shape === "flake") {
        dot(x + 1, y, b.color, power * 0.8);
        dot(x, y + 1, b.color, power * 0.8);
        dot(x + 1, y + 1, b.color, power * 0.6);
      } else dot(x, y + 1, b.color, power * 0.55);
    }
  }

  function paint(pixels: Uint32Array, t: number) {
    if (!shatter.awake) {
      drawn = undefined;
      return picture(pixels, t);
    }
    if (drawn !== t) picture(whole, (drawn = t));
    pixels.set(whole);
    const loose = shatter.pack();
    for (let at = 0; at < loose.length; at += 4) {
      const i = loose[at + 1] * cols + loose[at];
      pixels[i] = tone(whole[i], 0.12, 3);
    }
    for (let at = 0; at < loose.length; at += 4) {
      const cx = loose[at],
        cy = loose[at + 1];
      const dx = loose[at + 2],
        dy = loose[at + 3];
      const far = Math.hypot(dx, dy);
      const luck = hash(cx + 7, cy);
      const spin = far * (luck - 0.5) * 3 + luck * 6.3;
      const shine = 1 + Math.min(1, far / 1.6) * 0.45 * Math.sin(spin);
      const px = cx + Math.round(dx);
      const py = cy + Math.round(dy);
      if (px < 0 || py < 0 || px >= cols || py >= rows) continue;
      pixels[py * cols + px] = tone(whole[cy * cols + cx], shine, 4);
    }
  }

  return {
    cols,
    rows,
    part: shatter.part,
    step,
    push: shatter.push,
    burst: shatter.burst,
    paint,
    motes: bits,
    strain: shatter.strain,
    get awake() {
      return shatter.awake;
    },
  };
}
