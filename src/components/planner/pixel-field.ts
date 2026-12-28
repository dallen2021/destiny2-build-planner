import type { Scene } from "./pixel-scenes";

// A pixel painting that behaves like jelly. Every block knows how far it has
// been pushed, and shows the picture from where it came from.
const SKY = 16;
const WORLD = 12;
const RING = 6;
const MOTES = 3;
const SHADES = 20;
const NEUTRAL = 12;
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 0.5) / 16 - 0.5,
);

// The farthest each layer can move a block along one axis. Two layers add up.
const most = 16;
// Pushes smaller than this cannot be seen.
const rest = 0.02;

export const clamp = (n: number, low: number, high: number) =>
  n < low ? low : n > high ? high : n;
function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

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
  const table = new Uint32Array(colors.length * SHADES);
  colors.forEach((rgb, c) => {
    for (let s = 0; s < SHADES; s++) {
      const [r, g, b] = rgb.map((v, i) => {
        const night = [5, 8, 16][i];
        return Math.round(
          s <= NEUTRAL
            ? night + ((v - night) * s) / NEUTRAL
            : Math.min(255, v * (1 + (s - NEUTRAL) * 0.11)),
        );
      });
      table[c * SHADES + s] = (255 << 24) | (b << 16) | (g << 8) | r;
    }
  });
  return table;
}

export type Jelly = ReturnType<typeof createJelly>;

// How far each cell of the picture is pushed. Cells ripple into each other and
// ooze back. The feel is the same whether it steps 30 or 60 times a second.
export function createJelly({
  cols,
  rows,
  fps = 30,
}: {
  cols: number;
  rows: number;
  fps?: number;
}) {
  const size = cols * rows;
  const pace = 30 / fps;
  const keep = 0.94 ** pace;
  const pull = 0.62 * pace * pace;
  const home = 0.012 * pace * pace;
  const ease = 0.12 * pace;
  const fall = 0.982 ** pace;
  const packed = new Float32Array(size * 4);
  const jelly = {
    cols,
    rows,
    awake: false,
    // How far each cell is pushed right and down, now and one step ago.
    nowX: new Float32Array(size),
    nowY: new Float32Array(size),
    oldX: new Float32Array(size),
    oldY: new Float32Array(size),
    // A second, thicker layer. It holds the shape of a drag and oozes back.
    holdX: new Float32Array(size),
    holdY: new Float32Array(size),
    step,
    push,
    burst,
    pack,
    // The largest push anywhere, for tests.
    strain: () =>
      jelly.nowX.reduce(
        (top, n, i) =>
          Math.max(
            top,
            Math.hypot(n + jelly.holdX[i], jelly.nowY[i] + jelly.holdY[i]),
          ),
        0,
      ),
  };

  // Both return whether anything is still moving.
  function relax(hold: Float32Array) {
    let moving = false;
    for (let y = 1; y < rows - 1; y++)
      for (let i = y * cols + 1, end = i + cols - 2; i < end; i++) {
        const around =
          hold[i - 1] + hold[i + 1] + hold[i - cols] + hold[i + cols];
        const next = (hold[i] + (around / 4 - hold[i]) * ease) * fall;
        hold[i] = next;
        if (next > rest || next < -rest) moving = true;
      }
    return moving;
  }
  function spread(now: Float32Array, old: Float32Array) {
    let moving = false;
    for (let y = 1; y < rows - 1; y++)
      for (let i = y * cols + 1, end = i + cols - 2; i < end; i++) {
        const around = now[i - 1] + now[i + 1] + now[i - cols] + now[i + cols];
        // A wave with a slow pull back to rest.
        const next =
          now[i] +
          (now[i] - old[i]) * keep +
          (around / 4 - now[i]) * pull -
          now[i] * home;
        // The limit keeps frantic dragging from feeding on itself.
        old[i] = clamp(next, -most, most);
        if (next > rest || next < -rest || now[i] > rest || now[i] < -rest)
          moving = true;
      }
    return moving;
  }
  function step() {
    if (!jelly.awake) return;
    const { nowX, nowY, oldX, oldY, holdX, holdY } = jelly;
    const active = [
      spread(nowX, oldX),
      spread(nowY, oldY),
      relax(holdX),
      relax(holdY),
    ];
    Object.assign(jelly, { nowX: oldX, oldX: nowX, nowY: oldY, oldY: nowY });
    jelly.awake = active.includes(true);
    // Rest all at once. Stopping cells one by one would start new ripples.
    if (!jelly.awake)
      for (const field of [nowX, nowY, oldX, oldY, holdX, holdY]) field.fill(0);
  }
  function brush(
    x: number,
    y: number,
    r: number,
    each: (i: number, strength: number, dx: number, dy: number) => void,
  ) {
    jelly.awake = true;
    const bottom = Math.min(rows - 2, Math.floor(y + r));
    const right = Math.min(cols - 2, Math.floor(x + r));
    for (let cy = Math.max(1, Math.ceil(y - r)); cy <= bottom; cy++)
      for (let cx = Math.max(1, Math.ceil(x - r)); cx <= right; cx++) {
        const d = Math.hypot(cx - x, cy - y) / r;
        if (d < 1)
          each(cy * cols + cx, (1 - d * d) ** 2, (cx - x) / r, (cy - y) / r);
      }
  }
  // The jump from one step to the next is also a speed. Shorter steps need a
  // smaller jump for the same speed, so the step before moves along.
  function kick(now: Float32Array, old: Float32Array, i: number, by: number) {
    now[i] = clamp(now[i] + by, -most, most);
    old[i] = clamp(old[i] + by * (1 - pace), -most, most);
  }
  // Drags the picture along with a pointer that moved by dx, dy.
  function push(x: number, y: number, dx: number, dy: number, r = 10) {
    const { nowX, nowY, oldX, oldY, holdX, holdY } = jelly;
    brush(x, y, r, (i, s) => {
      kick(nowX, oldX, i, dx * s * 0.4);
      kick(nowY, oldY, i, dy * s * 0.4);
      holdX[i] = clamp(holdX[i] + dx * s * 0.6, -most, most);
      holdY[i] = clamp(holdY[i] + dy * s * 0.6, -most, most);
    });
  }
  // Throws the picture outward from a point.
  function burst(x: number, y: number, power: number, r = 13) {
    const { nowX, nowY, oldX, oldY } = jelly;
    brush(x, y, r, (i, s, dx, dy) => {
      kick(nowX, oldX, i, dx * s * power);
      kick(nowY, oldY, i, dy * s * power);
    });
  }
  // Four numbers a cell for the graphics card: the push, and how steep it is.
  function pack() {
    const { nowX, nowY, holdX, holdY } = jelly;
    for (let i = 0, at = 0; i < size; i++, at += 4) {
      packed[at] = nowX[i] + holdX[i];
      packed[at + 1] = nowY[i] + holdY[i];
      // The first row and column never move, so wrapping around is harmless.
      packed[at + 2] =
        i < cols ? 0 : nowX[i] - nowX[i - 1] + nowY[i] - nowY[i - cols];
    }
    return packed;
  }
  return jelly;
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
}) {
  const size = cols * rows;
  const pattern = clouds();
  const { world, motes } = scene;
  const table = shadeTable([
    ...ramp(scene.sky, SKY),
    ...ramp(world.colors, WORLD),
    ...ramp(world.ring ?? world.colors, RING),
    ...ramp(motes.colors, MOTES),
  ]);
  const dim = new Float32Array(size);
  for (let y = 0, i = 0; y < rows; y++)
    for (let x = 0; x < cols; x++, i++) dim[i] = clamp(light(x, y), 0, 1);

  const jelly = createJelly({ cols, rows });
  const bits = Array.from({ length: motes.count }, (_, i) => ({
    x: hash(i, 1) * cols,
    y: hash(i, 2) * rows,
    vx: 0,
    vy: 0,
    pace: 0.5 + hash(i, 3),
    color: SKY + WORLD + RING + Math.floor(hash(i, 4) * MOTES),
    big: hash(i, 5) > 0.72,
    beat: hash(i, 6) * 6.3,
  }));

  // Advances the jelly and the drifting motes by one frame.
  function step(seconds = 1 / 30) {
    jelly.step();
    const { nowX, nowY, oldX, oldY } = jelly;
    for (const b of bits) {
      const i = Math.floor(b.y) * cols + Math.floor(b.x);
      b.vx = b.vx * 0.95 + (nowX[i] - oldX[i] || 0) * 5;
      b.vy = b.vy * 0.95 + (nowY[i] - oldY[i] || 0) * 5;
      b.x += ((motes.drift[0] * b.pace) / unit + b.vx) * seconds;
      b.y += ((motes.drift[1] * b.pace) / unit + b.vy) * seconds;
      b.x = ((b.x % cols) + cols) % cols;
      b.y = ((b.y % rows) + rows) % rows;
    }
  }
  const swayX = new Float32Array(rows);
  const swayY = new Float32Array(cols);
  const ringTilt = -0.36;
  const cos = Math.cos(ringTilt);
  const sin = Math.sin(ringTilt);
  const [sunX, sunY] = world.sun;
  const sunZ = Math.sqrt(Math.max(0.05, 1 - sunX * sunX - sunY * sunY));

  function paint(pixels: Uint32Array, t: number) {
    const { nowX, nowY, holdX, holdY } = jelly;
    // The picture is never still. Rows and columns sway on their own beat.
    for (let y = 0; y < rows; y++)
      swayX[y] =
        Math.sin(y * unit * 0.13 + t * 1.25) * 0.6 +
        Math.sin(y * unit * 0.047 - t * 0.7) * 1.3;
    for (let x = 0; x < cols; x++)
      swayY[x] =
        Math.sin(x * unit * 0.11 - t * 1.05) * 0.6 +
        Math.sin(x * unit * 0.039 + t * 0.6) * 1.3;
    const [gx, gy] = scene.grain;
    const wx = scene.seed + t * scene.drift[0] * 1.7;
    const wy = scene.seed * 1.7 + t * scene.drift[1] * 1.7;
    const M = N - 1;
    const r2 = world.r * world.r;
    const inner = world.r * 0.8;
    for (let y = 0, i = 0; y < rows; y++)
      for (let x = 0; x < cols; x++, i++) {
        const px = nowX[i] + holdX[i];
        const py = nowY[i] + holdY[i];
        const u = (x - focus - px) * unit + swayX[y];
        const v = (y - py) * unit + swayY[x];
        const dots = bayer[(y & 3) * 4 + (x & 3)];
        // Slopes in the jelly catch the light.
        const bend =
          x && y ? nowX[i] - nowX[i - 1] + nowY[i] - nowY[i - cols] : 0;
        let shade = NEUTRAL - clamp(bend, -1.6, 1.6) * 3.4;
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
        if (ring) {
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
        pixels[i] =
          table[
            color * SHADES +
              Math.floor(
                clamp(shade * dim[i] + 0.5 + dots * 0.3, 0, SHADES - 1),
              )
          ];
      }

    // Motes float in front and glow in their own time.
    const dot = (x: number, y: number, color: number, power: number) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows) return;
      const i = y * cols + x;
      pixels[i] =
        table[
          color * SHADES +
            Math.floor(clamp(power * (0.35 + dim[i] * 0.65), 0, SHADES - 1))
        ];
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

  return {
    cols,
    rows,
    step,
    push: jelly.push,
    burst: jelly.burst,
    paint,
    motes: bits,
    strain: jelly.strain,
  };
}
