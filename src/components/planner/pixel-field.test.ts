import { describe, expect, it } from "vitest";
import { createField, createJelly } from "./pixel-field";
import { scenes, themes, type Theme } from "./pixel-scenes";

const make = (theme: Theme = "starfall") =>
  createField({ scene: scenes[theme], cols: 120, rows: 80, focus: 45 });
function draw(field: ReturnType<typeof make>, t = 0) {
  const pixels = new Uint32Array(field.cols * field.rows);
  field.paint(pixels, t);
  return pixels;
}
const differing = (a: Uint32Array, b: Uint32Array) =>
  a.reduce((n, v, i) => n + Number(v !== b[i]), 0);

describe("pixel field", () => {
  it.each(themes.map((t) => t.id))("draws %s in full, opaque color", (id) => {
    const { sky, world, motes } = scenes[id];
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

  it("moves the picture with a push, spreads it and settles", () => {
    const field = make();
    const before = draw(field);
    field.push(45, 40, 6, 0);
    expect(field.strain()).toBeGreaterThan(5);
    const pushed = differing(before, draw(field));
    expect(pushed).toBeGreaterThan(30);
    for (let i = 0; i < 12; i++) field.step(0);
    expect(differing(before, draw(field))).toBeGreaterThan(pushed);
    for (let i = 0; i < 600; i++) field.step(0);
    expect(field.strain()).toBe(0);
    expect(differing(before, draw(field))).toBe(0);
  });

  it("throws the picture outward from a click", () => {
    const field = make();
    const before = draw(field);
    field.burst(60, 40, 7);
    expect(differing(before, draw(field))).toBeGreaterThan(30);
  });

  it("comes fully to rest after a click, a hover and a drag", () => {
    const field = make();
    field.burst(60.4, 40.7, 7);
    for (let i = 0; i < 30; i++) {
      field.push(20 + i * 2.3, 30 + i * 0.7, 1.2, 0.4, 11);
      field.push(90 - i * 1.7, 50.2, -3.1, 0.8, 20);
      field.step(0);
    }
    let steps = 0;
    while (field.strain() && steps < 900) {
      field.step(0);
      steps++;
    }
    expect(steps).toBeLessThan(900);
  });

  it("stays bounded under frantic input, at and beyond every edge", () => {
    const field = make();
    for (let i = 0; i < 400; i++) {
      field.push((i * 37) % 160, (i * 23) % 100, 90, -90);
      field.burst(-20 + (i % 200), 400 - i, 50);
      field.step();
    }
    expect(field.strain()).toBeLessThan(46);
    draw(field);
    for (const m of field.motes) {
      expect(m.x >= 0 && m.x < field.cols).toBe(true);
      expect(m.y >= 0 && m.y < field.rows).toBe(true);
    }
  });

  it("copes with a tiny screen", () => {
    const field = createField({
      scene: scenes.europa,
      cols: 1,
      rows: 1,
      focus: 0,
    });
    field.burst(0, 0, 5);
    field.step();
    expect(draw(field)[0] >>> 24).toBe(255);
  });
});

describe("jelly", () => {
  it("feels the same at 30 and at 60 steps a second", () => {
    const run = (fps: number) => {
      const jelly = createJelly({ cols: 90, rows: 60, fps });
      jelly.push(45, 30, 6, 2, 11);
      const seen = [];
      for (let i = 1; i <= 12; i++) {
        for (let n = 0; n < fps / 30; n++) jelly.step();
        seen.push(jelly.strain());
      }
      return seen;
    };
    const slow = run(30);
    run(60).forEach((n, i) => expect(Math.abs(n - slow[i])).toBeLessThan(0.8));
  });

  it("packs the push and its slope for the graphics card", () => {
    const jelly = createJelly({ cols: 30, rows: 20 });
    jelly.push(15, 10, 5, 0, 8);
    const packed = jelly.pack();
    const at = (x: number, y: number) =>
      Array.from(packed.slice((y * 30 + x) * 4, (y * 30 + x) * 4 + 3));
    expect(at(15, 10)[0]).toBeCloseTo(5);
    expect(at(15, 10)[1]).toBe(0);
    // Rising on the way in, falling on the way out.
    expect(at(11, 10)[2]).toBeGreaterThan(0);
    expect(at(19, 10)[2]).toBeLessThan(0);
    expect(at(0, 0)).toEqual([0, 0, 0]);
  });
});
