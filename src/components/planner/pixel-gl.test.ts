// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bodyOf,
  borrowEngine,
  colorTable,
  frameView,
  returnEngine,
  type Engine,
  type View,
} from "./pixel-gl";
import { looks, type Painted } from "./pixel-scenes";
import { createShatter } from "./pixel-shatter";

const ids = Object.keys(looks) as Painted[];
const view: View = {
  cols: 64,
  rows: 40,
  pixel: 2,
  unit: 0.4,
  focus: 24,
  place: [1, 0],
  phone: false,
  body: [48, 40, 40],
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

it.each(ids)("has a scene and a palette for %s", (id) => {
  const { palette, paint, scene } = looks[id];
  for (const ramp of palette)
    expect(ramp).toMatch(/^#[0-9a-f]{6}( #[0-9a-f]{6})*$/);
  expect(paint).toContain("vec3 scene(vec2 p)");
  expect(scene.motes.colors.split(" ")).toHaveLength(3);
});

it.each(ids)("compiles the shader that belongs to %s", (id) => {
  const { gl, calls } = fakeGl();
  offer(gl);
  borrow()!.status(id);
  const sources = calls.filter(([n]) => n === "shaderSource");
  expect(sources.some((c) => String(c[2]).includes(looks[id].paint))).toBe(
    true,
  );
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
  expect(count("deleteTexture")).toBe(7);
  expect(count("deleteProgram")).toBe(5);
  expect(first.lost).toBe(true);
  expect(borrow()).not.toBe(first);
});

it("draws flying chunks over a picture that it does not redraw each time", () => {
  const { gl, calls } = fakeGl();
  offer(gl);
  const engine = borrow()!;
  const pieces = createShatter({ cols: 20, rows: 12, part: 4 });
  // Every scene is drawn with its motes, and every copy of one with its chunks.
  const drawn = () =>
    calls
      .filter(([n]) => n === "drawArrays")
      .map(([, kind]) => (kind === "TRIANGLES" ? "full" : "points"))
      .join(" ");
  const next = (theme: Painted, t: number) => {
    calls.length = 0;
    engine.draw(theme, view, t, [0, 0], pieces);
    return drawn();
  };
  const scene = "full points";
  const chunks = "full points points";
  next("europa", 1);
  expect(next("europa", 1)).toBe(scene);
  pieces.burst(10, 6, 5);
  expect(next("europa", 1)).toBe(scene + " " + chunks);
  expect(calls).toContainEqual(["drawArrays", "POINTS", 0, pieces.count]);
  // The scene keeps its calm pace while chunks move faster.
  expect(next("europa", 1.016)).toBe(chunks);
  expect(next("europa", 1.033)).toBe(scene + " " + chunks);
  expect(next("nessus", 1.033)).toBe(scene + " " + chunks);
  while (pieces.awake) pieces.step();
  expect(next("nessus", 1.033)).toBe(scene);
});

it("sizes blocks to whole screen pixels", () => {
  for (const density of [1, 1.25, 1.5, 2]) {
    const { pixel, cols } = frameView(1440, 900, density);
    expect((pixel * density) % 1).toBeCloseTo(0);
    expect(cols * pixel).toBeGreaterThanOrEqual(1440);
  }
  expect(frameView(390, 844).phone).toBe(true);
});

it("calms the scene and its motes where the page puts the Guardian", () => {
  // Measured on the page: the middle of the figure and half its height.
  for (const [width, height, x, y, half] of [
    [1440, 900, 523, 468, 278],
    [1280, 720, 465, 427, 255],
    [1920, 1080, 746, 516, 324],
    [768, 1024, 384, 460, 206],
    [390, 844, 79, 453, 226],
  ]) {
    const body = bodyOf(width, height);
    expect(Math.abs(body[0] - x)).toBeLessThan(5);
    expect(Math.abs(body[1] - y)).toBeLessThan(70);
    expect(body[2]).toBeGreaterThanOrEqual(half - 2);
  }
  const { gl, calls } = fakeGl();
  offer(gl);
  borrow()!.draw("europa", view, 1);
  const sent = calls.filter(([n]) => n === "uniform3f");
  expect(sent.map((c) => c.slice(2))).toEqual([view.body, view.body]);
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

it("starts a new fade from the mix on screen", () => {
  const { gl, calls } = fakeGl();
  offer(gl);
  const engine = borrow()!;
  const now = vi.spyOn(performance, "now").mockReturnValue(1000);
  // Uniforms are looked up by name, so the fade can be read back.
  Object.assign(gl, { getUniformLocation: (_: unknown, name: string) => name });
  const drawn = (name: string) =>
    calls
      .filter(([call, at]) => call === "uniform1f" && at === name)
      .map((c) => c[2]);
  engine.draw("red-sands", view, 1);
  engine.draw("europa", view, 1, [0, 0], undefined, true);
  now.mockReturnValue(1140);
  engine.draw("europa", view, 1, [0, 0], undefined, true);
  calls.length = 0;
  engine.draw("red-sands", view, 1, [0, 0], undefined, true);
  // First the half-faded mix, then the next theme over it.
  expect(drawn("fade")).toEqual([0.5, 0]);
  const textures = calls.filter(([call]) => call === "framebufferTexture2D");
  expect(textures).toHaveLength(1);
});

it("does not blame the card for a page that is held up", () => {
  const { gl, answers } = fakeGl();
  offer(gl);
  const engine = borrow()!;
  answers.getSyncParameter = "UNSIGNALED";
  engine.draw("europa", view, 1);
  vi.advanceTimersByTime(40);
  answers.getSyncParameter = "SIGNALED";
  vi.advanceTimersByTime(8);
  expect(engine.busy()).toBe(false);
  expect(engine.cost).toBe(48);
  expect(engine.fair).toBe(true);
  // Nothing on the page runs for 200 ms, not even a timer.
  engine.draw("europa", view, 1);
  const later = performance.now() + 200;
  vi.spyOn(performance, "now").mockReturnValue(later);
  expect(engine.busy()).toBe(false);
  expect(engine.fair).toBe(false);
});

it.each([
  ["ANGLE (Google, Vulkan 1.3 (SwiftShader Device))", 4],
  ["llvmpipe (LLVM 17)", 4],
  ["ANGLE (Apple, Apple M2)", 0],
])("starts %s at level %i", (name, level) => {
  const { gl, answers } = fakeGl();
  answers.getParameter = name;
  offer(gl);
  expect(borrow()!.quality.level).toBe(level);
});

// The first two arguments of every smoothstep in some shader code.
function edges(code: string) {
  return [...code.matchAll(/smoothstep\(/g)].map(({ index }) => {
    const parts = [""];
    let depth = 0;
    for (const c of code.slice(index + "smoothstep(".length)) {
      if (!depth && (c === ")" || parts.length > 2)) break;
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (c === "," && !depth) parts.push("");
      else parts[parts.length - 1] += c;
    }
    return parts.slice(0, 2);
  });
}
it.each(ids)("orders the edges of every blend in %s", (id) => {
  // Every size counts as 1, so "h * .6" is above 0.
  const size = (edge: string) =>
    Number(new Function("return " + edge.replace(/[a-z_][\w.]*/gi, "1"))());
  // The result is undefined when the first edge is not the smaller one.
  for (const [low, high] of edges(looks[id].paint)) {
    const call = `smoothstep(${low},${high})`;
    if (/[a-z]/i.test(low + high))
      expect(size(low), call).toBeLessThanOrEqual(size(high));
    else expect(size(low), call).toBeLessThan(size(high));
  }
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
