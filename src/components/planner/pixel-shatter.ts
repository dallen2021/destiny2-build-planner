export const clamp = (n: number, low: number, high: number) =>
  n < low ? low : n > high ? high : n;
export function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// The farthest a chunk can fly along one axis, in chunks.
const most = 36;
// Closer to home than this, a chunk snaps into place.
const snap = 0.15;

export type Shatter = ReturnType<typeof createShatter>;

// Breaks the picture into square chunks. A pointer throws them out of their
// places. Each flies off on its own, hangs for a moment, then heads home and
// snaps in. Chunks never pull on each other, so nothing here can ripple.
// Lengths are in chunks. The feel is the same at 30 and at 60 steps a second.
export function createShatter({
  cols,
  rows,
  part = 1,
  fps = 60,
}: {
  cols: number;
  rows: number;
  // Blocks along one side of a chunk.
  part?: number;
  fps?: number;
}) {
  const size = cols * rows;
  const pace = 60 / fps;
  const drag = 0.9 ** pace;
  const x = new Float32Array(size);
  const y = new Float32Array(size);
  const vx = new Float32Array(size);
  const vy = new Float32Array(size);
  // Seconds until a chunk turns back. It counts on below zero.
  const hang = new Float32Array(size);
  const out = new Uint8Array(size);
  // The chunks that are out of place. Everything else costs nothing.
  const loose = new Int32Array(size);
  let count = 0;
  let packed = new Float32Array(0);

  function step() {
    for (let n = count - 1; n >= 0; n--) {
      const i = loose[n];
      vx[i] *= drag;
      vy[i] *= drag;
      x[i] = clamp(x[i] + vx[i] * pace, -most, most);
      y[i] = clamp(y[i] + vy[i] * pace, -most, most);
      hang[i] -= pace / 60;
      if (hang[i] > 0) continue;
      // The way home starts slowly and gathers speed.
      const rush = Math.min(1, -hang[i] * 1.8) ** 2;
      const far = Math.hypot(x[i], y[i]);
      const keep = (1 - 0.13 * rush) ** pace;
      const left = far * keep - 0.07 * rush * pace;
      if (left > snap) {
        x[i] *= left / far;
        y[i] *= left / far;
        continue;
      }
      x[i] = y[i] = vx[i] = vy[i] = 0;
      out[i] = 0;
      loose[n] = loose[--count];
    }
  }
  // Throws every chunk within r of a point. lean adds a common direction.
  function blast(
    atX: number,
    atY: number,
    r: number,
    power: number,
    leanX = 0,
    leanY = 0,
  ) {
    const bottom = Math.min(rows - 1, Math.floor(atY + r));
    const right = Math.min(cols - 1, Math.floor(atX + r));
    for (let cy = Math.max(0, Math.ceil(atY - r)); cy <= bottom; cy++)
      for (let cx = Math.max(0, Math.ceil(atX - r)); cx <= right; cx++) {
        const i = cy * cols + cx;
        // A ragged edge. An even one would look like a stamped circle.
        const reach = r * (0.72 + 0.28 * hash(cx, cy));
        if (out[i] || Math.hypot(cx - atX, cy - atY) >= reach) continue;
        out[i] = 1;
        loose[count++] = i;
      }
    for (let n = 0; n < count; n++) {
      const i = loose[n];
      const cx = i % cols;
      const cy = (i - cx) / cols;
      const dx = cx + x[i] - atX;
      const dy = cy + y[i] - atY;
      const far = Math.hypot(dx, dy) / r;
      if (far >= 1) continue;
      // Most barely leave, so gaps open all over. A few fly far.
      const luck = 0.12 + 1.5 * hash(cx + 71, cy) ** 2;
      const top = r * power * luck;
      const turn =
        Math.atan2(dy + leanY, dx + leanX) + (hash(cx, cy + 53) - 0.5) * 1.7;
      const force = (1.1 - far) * top;
      vx[i] += Math.cos(turn) * force;
      vy[i] += Math.sin(turn) * force;
      const speed = Math.hypot(vx[i], vy[i]);
      if (speed > top) {
        vx[i] *= top / speed;
        vy[i] *= top / speed;
      }
      hang[i] = 0.25 + 0.55 * hash(cx, cy + 97);
    }
  }
  // Breaks a path open under a pointer that moved by dx, dy.
  const push = (atX: number, atY: number, dx: number, dy: number, r = 5) =>
    blast(atX, atY, r, 0.085, dx * 0.5, dy * 0.5);
  // One hard hit.
  const burst = (atX: number, atY: number, r = 14) => blast(atX, atY, r, 0.15);
  // Four numbers for each loose chunk: its place, and how far it is from there.
  function pack() {
    if (packed.length < count * 4)
      packed = new Float32Array(Math.min(size, count * 2) * 4);
    for (let n = 0, at = 0; n < count; n++, at += 4) {
      const i = loose[n];
      packed[at] = i % cols;
      packed[at + 1] = Math.floor(i / cols);
      packed[at + 2] = x[i];
      packed[at + 3] = y[i];
    }
    return packed.subarray(0, count * 4);
  }
  return {
    cols,
    rows,
    part,
    step,
    push,
    burst,
    pack,
    get awake() {
      return count > 0;
    },
    get count() {
      return count;
    },
    // How far the farthest chunk is from home.
    strain() {
      let top = 0;
      for (let n = 0; n < count; n++)
        top = Math.max(top, Math.hypot(x[loose[n]], y[loose[n]]));
      return top;
    },
  };
}
