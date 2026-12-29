// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { materialMotion, watchDialogs } from "./material-motion";

function setup() {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const draw = vi.fn();
  const motion = materialMotion(draw);
  function tick(ms: number) {
    for (const [id, frame] of [...frames]) {
      frames.delete(id);
      frame(ms);
    }
  }
  return { motion, draw, tick, frames };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("resumes when a closing dialog detaches before its toggle event", () => {
  const { motion, tick, draw, frames } = setup();
  const dialog = document.createElement("dialog");
  document.body.append(dialog);
  const stop = watchDialogs(() =>
    motion.animate(!document.querySelector("dialog[open]")),
  );
  try {
    motion.animate(true);
    tick(0);
    dialog.dispatchEvent(new Event("beforetoggle"));
    dialog.open = true;
    tick(40);
    expect(frames.size).toBe(0);
    const count = draw.mock.calls.length;
    dialog.dispatchEvent(new Event("beforetoggle"));
    dialog.open = false;
    dialog.remove();
    dialog.dispatchEvent(new Event("toggle"));
    tick(80);
    tick(120);
    expect(draw).toHaveBeenCalledTimes(count + 1);
    document.body.append(dialog);
    dialog.dispatchEvent(new Event("beforetoggle"));
  } finally {
    stop();
    motion.dispose();
    dialog.remove();
  }
  expect(frames.size).toBe(0);
});

it("draws static, paused and reduced-motion armor only on demand", () => {
  const { motion, draw, tick, frames } = setup();
  motion.render();
  motion.render();
  motion.animate(false);
  expect(frames.size).toBe(1);
  tick(0);
  expect(draw).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
  motion.animate(true);
  tick(100);
  tick(140);
  const held = motion.phase.value;
  expect(held).toBeGreaterThan(0);
  motion.animate(false);
  expect(frames.size).toBe(0);
  motion.render();
  tick(10_000);
  expect(motion.phase.value).toBe(held);
  motion.animate(true);
  tick(12_000);
  expect(motion.phase.value).toBe(held);
  tick(12_040);
  expect(motion.phase.value).toBeCloseTo(held * 2, 8);
});

it("limits idle frames, draws camera input immediately and never loses the final static swap", () => {
  const { motion, draw, tick, frames } = setup();
  motion.animate(true);
  for (let i = 0; i < 120; i++) tick((1000 * i) / 120);
  expect(draw).toHaveBeenCalledTimes(30);
  motion.render();
  tick(997);
  expect(draw).toHaveBeenCalledTimes(31);
  motion.render();
  motion.animate(false);
  tick(1000);
  expect(draw).toHaveBeenCalledTimes(32);
  expect(frames.size).toBe(0);
});

it("wraps across the loop, bounds stalls and releases queued work on teardown", () => {
  const { motion, draw, tick, frames } = setup();
  motion.animate(true);
  motion.phase.value = 0.999;
  tick(0);
  tick(96);
  expect(motion.phase.value).toBeCloseTo(0.001, 8);
  tick(20_000);
  expect(motion.phase.value).toBeLessThan(0.004);
  motion.dispose();
  motion.render();
  motion.animate(true);
  tick(21_000);
  expect(frames.size).toBe(0);
  expect(draw).toHaveBeenCalledTimes(3);
});
