// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createJelly } from "./pixel-field";
import {
  borrowEngine,
  colorTable,
  returnEngine,
  type Engine,
  type View,
} from "./pixel-gl";
import { looks } from "./pixel-shaders";
import { scenes, themes } from "./pixel-scenes";

const view: View = {
  cols: 64,
  rows: 40,
  pixel: 2,
  unit: 0.4,
  focus: 24,
  place: [1, 0],
  phone: false,
  dim: 1,
};

// Records calls. Constants are names, and lookups return something usable.
function fakeGl({ links = true } = {}) {
  const calls: [string, ...unknown[]][] = [];
  const answers: Record<string, unknown> = {
    isContextLost: false,
    getProgramParameter: links,
    getShaderInfoLog: "",
    getSyncParameter: "SIGNALED",
  };
  const gl = new Proxy({} as Record<string, unknown>, {
    get(made, key: string) {
      if (key === key.toUpperCase()) return key;
      return (made[key] ??= (...args: unknown[]) => {
        calls.push([key, ...args]);
        if (key === "getExtension")
          return args[0] === "WEBGL_lose_context"
            ? { loseContext: () => calls.push(["loseContext"]) }
            : null;
        return key in answers ? answers[key] : { made: key };
      });
    },
  });
  const count = (name: string) => calls.filter(([n]) => n === name).length;
  return { gl, calls, count, answers };
}
let borrowed = 0;
function borrow() {
  const engine = borrowEngine();
  if (engine) borrowed++;
  return engine;
}
function giveBack() {
  borrowed--;
  returnEngine();
}
function offer(gl: unknown) {
  return vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue(gl as RenderingContext);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  while (borrowed) giveBack();
  vi.runAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("snaps every mixed color to one from the palette", () => {
  const table = colorTable(["#000000 #ff0000", "#0000ff"]);
  expect(table.length).toBe(32 ** 3 * 4);
  const at = (r: number, g: number, b: number) =>
    Array.from(table.slice((b * 1024 + g * 32 + r) * 4).slice(0, 4));
  expect(at(0, 0, 0)).toEqual([0, 0, 0, 255]);
  expect(at(31, 0, 0)).toEqual([255, 0, 0, 255]);
  expect(at(0, 0, 31)).toEqual([0, 0, 255, 255]);
  // The step halfway along a ramp is part of the palette too.
  expect(at(16, 0, 0)).toEqual([127, 0, 0, 255]);
});

it.each(themes.map((t) => t.id))("has a scene and a palette for %s", (id) => {
  const { palette, paint } = looks[id];
  for (const ramp of palette)
    expect(ramp).toMatch(/^#[0-9a-f]{6}( #[0-9a-f]{6})*$/);
  expect(paint).toContain("vec3 scene(vec2 p)");
  expect(scenes[id].motes.colors.split(" ")).toHaveLength(3);
});

it("offers no engine without WebGL or with a context that does not work", () => {
  offer(null);
  expect(borrow()).toBeUndefined();
  offer({ isContextLost: () => false });
  expect(borrow()).toBeUndefined();
});

it("shares one context and drops it only after the last user has left", () => {
  const { gl, count } = fakeGl();
  const context = offer(gl);
  const first = borrow()!;
  expect(borrow()).toBe(first);
  expect(context).toHaveBeenCalledTimes(1);
  expect(first.draw("starfall", view, 1)).toBe(true);
  giveBack();
  vi.runAllTimers();
  expect(count("loseContext")).toBe(0);
  // Another Guardian takes over before the wait is up.
  giveBack();
  vi.advanceTimersByTime(500);
  expect(borrow()).toBe(first);
  vi.runAllTimers();
  expect(count("loseContext")).toBe(0);
  giveBack();
  vi.runAllTimers();
  expect(count("loseContext")).toBe(1);
  expect(count("deleteTexture")).toBe(6);
  expect(count("deleteProgram")).toBe(3);
  expect(first.lost).toBe(true);
  expect(borrow()).not.toBe(first);
});

it("sends the jelly only while it moves", () => {
  const { gl, count } = fakeGl();
  offer(gl);
  const engine = borrow()!;
  const jelly = createJelly({ cols: 20, rows: 12, fps: 60 });
  const uploads = () => count("texSubImage2D");
  engine.draw("europa", view, 1, [0, 0], jelly);
  expect(uploads()).toBe(0);
  jelly.burst(10, 6, 7);
  engine.draw("europa", view, 1, [0, 0], jelly);
  engine.draw("europa", view, 1, [0, 0], jelly);
  expect(uploads()).toBe(1);
  while (jelly.awake) jelly.step();
  engine.draw("europa", view, 1, [0, 0], jelly);
  expect(uploads()).toBe(1);
});

it("fades between themes only when asked to", () => {
  const { gl } = fakeGl();
  offer(gl);
  const engine = borrow()!;
  engine.draw("europa", view, 1);
  engine.draw("nessus", view, 1);
  expect(engine.fading).toBe(false);
  engine.draw("starfall", view, 1, [0, 0], undefined, true);
  expect(engine.fading).toBe(true);
  // Pausing in the middle finishes the change.
  engine.draw("starfall", view, 1);
  expect(engine.fading).toBe(false);
});

it("waits for the card before it takes another frame", () => {
  const { gl, answers } = fakeGl();
  offer(gl);
  const engine = borrow()!;
  expect(engine.busy()).toBe(false);
  engine.draw("europa", view, 1);
  answers.getSyncParameter = "UNSIGNALED";
  expect(engine.busy()).toBe(true);
  answers.getSyncParameter = "SIGNALED";
  expect(engine.busy()).toBe(false);
});

it("reports a scene that will not compile", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  offer(fakeGl({ links: false }).gl);
  const engine = borrow()!;
  expect(engine.status("europa")).toBe("failed");
  expect(engine.draw("europa", view, 1)).toBe(false);
  expect(engine.still("europa", view, 1)).toBeUndefined();
});

it("stops on a lost context and picks up again when it returns", () => {
  const { gl } = fakeGl();
  offer(gl);
  const engine: Engine = borrow()!;
  const told = vi.fn();
  engine.watch(told);
  const loss = new Event("webglcontextlost", { cancelable: true });
  engine.canvas.dispatchEvent(loss);
  expect(loss.defaultPrevented).toBe(true);
  expect(told).toHaveBeenCalledTimes(1);
  expect(engine.lost).toBe(true);
  expect(engine.draw("europa", view, 1)).toBe(false);
  engine.canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(told).toHaveBeenCalledTimes(2);
  expect(engine.draw("europa", view, 1)).toBe(true);
});
