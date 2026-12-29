import { describe, expect, it } from "vitest";
import { createField } from "./pixel-field";
import { looks, type Painted } from "./pixel-scenes";
import { createShatter } from "./pixel-shatter";

const ids = Object.keys(looks) as Painted[];
const make = (theme: Painted = "starfall") =>
  createField({ scene: looks[theme].scene, cols: 120, rows: 80, focus: 45 });
function draw(field: ReturnType<typeof make>, t = 0) {
  const pixels = new Uint32Array(field.cols * field.rows);
  field.paint(pixels, t);
  return pixels;
}
const differing = (a: Uint32Array, b: Uint32Array) =>
  a.reduce((n, v, i) => n + Number(v !== b[i]), 0);

describe("pixel field", () => {
  it.each(ids)("draws %s in full, opaque color", (id) => {
    const { sky, world, motes } = looks[id].scene;
    for (const stops of [sky, world.colors, motes.colors])
      expect(stops).toMatch(/^#[0-9a-f]{6}( #[0-9a-f]{6})+$/);
    const pixels = draw(make(id));
    expect(pixels.every((v) => v >>> 24 === 255)).toBe(true);
    expect(new Set(pixels).size).toBeGreaterThan(12);
  });

  it("looks the same at the same moment and moves with the clock", () => {
    const still = draw(make(), 3);
    expect(differing(still, draw(make(), 3))).toBe(0);
    expect(differing(still, draw(make(), 4))).toBeGreaterThan(200);
  });

  it("breaks chunks off the picture and puts every one back", () => {
    const field = make();
    const before = draw(field);
    expect(field.part).toBe(1);
    // Same 50px radius on the 5px fallback grid.
    field.push(44, 40, 6, 0, 10);
    // Dark gaps open where the chunks were.
    for (let i = 0; i < 6; i++) field.step(0);
    const broken = draw(field);
    expect(differing(before, broken)).toBeGreaterThan(60);
    const light = (v: number) =>
      (v & 255) + ((v >> 8) & 255) + ((v >> 16) & 255);
    const gaps = broken.filter((v, i) => light(v) < light(before[i]) * 0.3);
    expect(gaps.length).toBeGreaterThan(20);
    // The rest of the picture never moves, as it would in a ripple.
    for (let y = 0; y < 80; y++)
      for (let x = 100; x < 120; x++)
        expect(broken[y * 120 + x]).toBe(before[y * 120 + x]);
    for (let i = 0; i < 120; i++) field.step(0);
    expect(field.awake).toBe(false);
    expect(differing(before, draw(field))).toBe(0);
  });

  it("softens only the bright colors, and only where it is asked to", () => {
    // Motes dim as a whole, so leave them out.
    const { motes, ...rest } = looks.europa.scene;
    const scene = { ...rest, motes: { ...motes, count: 0 } };
    const paint = (calm?: (x: number) => number) =>
      draw(createField({ scene, cols: 120, rows: 80, focus: 45, calm }));
    const light = (v: number) =>
      ((v & 255) * 0.3 + ((v >> 8) & 255) * 0.6 + ((v >> 16) & 255) * 0.1) /
      255;
    const plain = paint();
    const soft = paint((x) => (x < 60 ? 1.8 : 0));
    const kept = { dark: [] as number[], bright: [] as number[] };
    plain.forEach((v, i) => {
      if (i % 120 >= 60) return expect(soft[i]).toBe(v);
      const was = light(v);
      if (was > 0.45) kept.bright.push(light(soft[i]) / was);
      else if (was > 0.08 && was < 0.2) kept.dark.push(light(soft[i]) / was);
    });
    const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
    expect(mean(kept.bright)).toBeLessThan(0.65);
    expect(mean(kept.dark)).toBeGreaterThan(mean(kept.bright) + 0.12);
  });

  it("draws land and towers along the bottom", () => {
    const { scene } = looks.europa;
    const top = (towers: boolean) => {
      const land = { colors: "#ff0000 #ff0000", y: 60, drop: 10, towers };
      const field = createField({
        scene: { ...scene, land },
        cols: 120,
        rows: 80,
        focus: 45,
      });
      const pixels = draw(field);
      return Array.from({ length: 120 }, (_, x) =>
        Array.from({ length: 80 }, (_, y) => pixels[y * 120 + x]).findIndex(
          (v) => (v & 0xffff00) === 0 && (v & 255) > 200,
        ),
      );
    };
    for (const towers of [true, false]) {
      const heights = top(towers);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(60);
      expect(Math.max(...heights)).toBeLessThan(74);
      expect(new Set(heights).size).toBeGreaterThan(3);
    }
  });

  it("stays bounded under frantic input, at and beyond every edge", () => {
    const field = make();
    for (let i = 0; i < 400; i++) {
      field.push((i * 37) % 160, (i * 23) % 100, 90, -90);
      field.burst(-20 + (i % 200), 400 - i, 50);
      field.step();
    }
    expect(field.strain()).toBeLessThan(52);
    draw(field);
    for (const m of field.motes) {
      expect(m.x >= 0 && m.x < field.cols).toBe(true);
      expect(m.y >= 0 && m.y < field.rows).toBe(true);
    }
  });

  it("copes with a tiny screen", () => {
    const field = createField({
      scene: looks.europa.scene,
      cols: 1,
      rows: 1,
      focus: 0,
    });
    field.burst(0, 0, 5);
    field.step();
    expect(draw(field)[0] >>> 24).toBe(255);
  });
});

describe("shatter", () => {
  const make = (fps = 60) => createShatter({ cols: 90, rows: 60, fps });
  const chunks = (field: ReturnType<typeof make>) => {
    const packed = Array.from(field.pack());
    return Array.from({ length: field.count }, (_, i) =>
      packed.slice(i * 4, i * 4 + 4),
    );
  };

  it("throws chunks away from the pointer, each in its own way", () => {
    const field = make();
    field.burst(45, 30, 14);
    for (let i = 0; i < 10; i++) field.step();
    const all = chunks(field);
    expect(all.length).toBeGreaterThan(300);
    const outward = all.filter(
      ([x, y, dx, dy]) => (x - 45) * dx + (y - 30) * dy > 0,
    );
    expect(outward.length / all.length).toBeGreaterThan(0.85);
    const far = all
      .map(([, , dx, dy]) => Math.hypot(dx, dy))
      .sort((a, b) => a - b);
    expect(far[Math.floor(far.length * 0.9)]).toBeGreaterThan(
      far[Math.floor(far.length * 0.3)] * 3,
    );
  });

  it("never disturbs a chunk outside the hit", () => {
    const field = make();
    field.push(45, 30, 2, 0, 5);
    for (let i = 0; i < 30; i++) field.step();
    for (const [x, y] of chunks(field))
      expect(Math.hypot(x - 45, y - 30)).toBeLessThan(5);
  });

  it.each([30, 60])("keeps a single burst near the center at %i fps", (fps) => {
    const field = make(fps);
    const radius = 18;
    field.burst(45, 30, radius);
    let farthest = 0;
    for (let i = 0; i < fps * 3 && field.awake; i++) {
      field.step();
      const packed = field.pack();
      for (let n = 0; n < packed.length; n += 4)
        farthest = Math.max(
          farthest,
          Math.hypot(
            packed[n] + packed[n + 2] - 45,
            packed[n + 1] + packed[n + 3] - 30,
          ),
        );
    }
    expect(farthest).toBeGreaterThan(radius * 0.85);
    expect(farthest).toBeLessThan(radius * 1.5);
    expect(field.awake).toBe(false);
  });

  it("only ever comes closer to home on the way back", () => {
    const field = make();
    field.burst(45, 30, 14);
    // Every chunk has turned back after 0.8 seconds.
    for (let i = 0; i < 55; i++) field.step();
    let before = field.strain();
    let steps = 0;
    while (field.awake) {
      field.step();
      expect(field.strain()).toBeLessThanOrEqual(before);
      before = field.strain();
      expect(steps++).toBeLessThan(120);
    }
    expect(field.pack()).toHaveLength(0);
  });

  it("breaks more with a click than with a hover", () => {
    const [hover, click] = [make(), make()];
    hover.push(45, 30, 1, 0);
    click.burst(45, 30);
    expect(click.count).toBeGreaterThan(hover.count * 4);
  });

  it("feels the same at 30 and at 60 steps a second", () => {
    const run = (fps: number) => {
      const field = make(fps);
      field.push(45, 30, 3, 1, 8);
      const seen = [];
      for (let i = 1; i <= 25; i++) {
        for (let n = 0; n < fps / 15; n++) field.step();
        seen.push(field.strain());
      }
      return seen;
    };
    const slow = run(30);
    run(60).forEach((n, i) => expect(Math.abs(n - slow[i])).toBeLessThan(0.8));
  });
});
