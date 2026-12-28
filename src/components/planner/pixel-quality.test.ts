import { expect, it } from "vitest";
import { createQuality, levels } from "./pixel-quality";

// Plays frames at the level's own pace. The card needs cost(scale) for each.
function play(
  quality: ReturnType<typeof createQuality>,
  cost: (scale: number) => number,
  { from = 0, seconds = 10, lively = false } = {},
) {
  const seen = [quality.level];
  let now = from;
  while (now < from + seconds * 1000) {
    const { scale, frame, quick } = levels[quality.level];
    const spent = cost(scale);
    now += Math.max(spent, lively ? quick : frame);
    if (quality.judge(spent, lively, true, now)) seen.push(quality.level);
  }
  return seen;
}
const pixels = (full: number) => (scale: number) => full / scale ** 2;

it("keeps full density while calm frames fit their pace", () => {
  // A card that needs 28 ms still holds 30 frames a second.
  expect(play(createQuality(), () => 28, { seconds: 60 })).toEqual([0]);
});

it("gives up fluid motion before density", () => {
  const quality = createQuality();
  expect(play(quality, () => 28, { seconds: 30, lively: true })).toEqual([
    0, 1,
  ]);
  expect(levels[1].scale).toBe(1);
});

it("steps down on a slow card only as far as it needs to", () => {
  expect(play(createQuality(), pixels(80), { seconds: 10 })).toEqual([0, 2]);
  expect(play(createQuality(), pixels(140), { seconds: 10 })).toEqual([
    0, 2, 3,
  ]);
  // 60 ms fits 15 frames a second, so it never reaches the last level.
  expect(play(createQuality(), () => 60, { seconds: 20 })).toEqual([
    0, 2, 3, 4,
  ]);
  expect(play(createQuality(), () => 200, { seconds: 60 })).toEqual([
    0, 2, 3, 4, 5,
  ]);
});

it("ignores the first moments", () => {
  const quality = createQuality();
  quality.hold(4000, 0);
  expect(play(quality, () => 200, { seconds: 3.9 })).toEqual([0]);
  expect(play(quality, () => 5, { from: 4000 })).toEqual([0]);
});

it("ignores a busy page unless no frame is ever seen in time", () => {
  const quality = createQuality();
  let now = 0;
  const frames = (n: number, fair: (i: number) => boolean) => {
    for (let i = 0; i < n; i++)
      quality.judge(fair(i) ? 5 : 200, false, fair(i), (now += 200));
  };
  frames(600, (i) => i % 20 === 0);
  expect(quality.level).toBe(0);
  // Software drawing that hides its name delays the page on every frame.
  frames(120, () => false);
  expect(quality.level).toBeGreaterThan(0);
});

it("climbs back after a long easy stretch", () => {
  const quality = createQuality();
  play(quality, () => 90, { seconds: 12 });
  expect(quality.level).toBeGreaterThan(2);
  play(quality, () => 5, { from: 12_000, seconds: 8 });
  expect(quality.level).toBeGreaterThan(2);
  play(quality, () => 5, { from: 20_000, seconds: 60 });
  expect(quality.level).toBe(0);
});

it("does not flicker when a better level keeps failing", () => {
  const quality = createQuality();
  // Cheap at the coarser level, far too slow at the finer one.
  const cost = (scale: number) => (scale > 1 ? 10 : 60);
  const changes = play(quality, cost, { seconds: 600 }).length;
  // Each failed climb doubles the wait: 10, 20, 40 seconds and so on.
  expect(changes).toBeLessThan(14);
  const before = quality.level;
  expect(play(quality, cost, { from: 600_000, seconds: 5 })).toEqual([before]);
});

it("starts and stays modest without a graphics card", () => {
  const quality = createQuality(true);
  expect(levels[quality.level].frame).toBeCloseTo(1000 / 15);
  expect(play(quality, () => 2, { seconds: 120 })).toEqual([4]);
});

it("starts over on a new size or context", () => {
  const quality = createQuality();
  play(quality, () => 200, { seconds: 20 });
  quality.reset(20_000);
  expect(quality.level).toBe(0);
});
