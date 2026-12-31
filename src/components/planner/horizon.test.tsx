// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import {
  Horizon,
  Themes,
  useBackground,
  useSkyMotion,
  type Theme,
} from "./horizon";
import * as pixels from "./pixel-field";
import * as card from "./pixel-gl";
import { createQuality, levels } from "./pixel-quality";
import { calm as strength } from "./pixel-shaders";

vi.mock("./pixel-field", { spy: true });
vi.mock("./pixel-gl", { spy: true });

function Picker({ theme }: { theme?: string }) {
  const bg = useBackground(theme);
  return (
    <>
      <Themes {...bg} />
      <output>{bg.active}</output>
    </>
  );
}

let root: Root;
const current = () => document.querySelector("output")?.textContent;
const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label,
  )!;

beforeEach(() => {
  vi.mocked(card.borrowEngine).mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom cannot draw. The scene must cope without a canvas.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  window.history.replaceState(null, "", "/");
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

it("shows a shared scene without writing over a local preference", () => {
  localStorage.setItem("d2bp:theme", "red-sands");
  act(() => root.render(<Picker theme="city-lights" />));
  expect(current()).toBe("city-lights");
  expect(localStorage.getItem("d2bp:theme")).toBe("red-sands");
  act(() => root.render(<Picker theme="not-a-scene" />));
  expect(current()).toBe("red-sands");
});

it("previews on focus, reverts on Escape and saves only a confirmed selection", () => {
  act(() => root.render(<Picker />));
  act(() => button("Themes").click());
  act(() => button("Low Orbit").focus());
  expect(current()).toBe("low-orbit");
  act(() => {
    button("Low Orbit").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(current()).toBe("starfall");
  expect(document.activeElement).toBe(button("Themes"));
  expect(localStorage.getItem("d2bp:theme")).toBeNull();
  act(() => button("Themes").click());
  act(() => button("Mars").click());
  expect(current()).toBe("red-sands");
  expect(location.search).toBe("?theme=red-sands");
  expect(localStorage.getItem("d2bp:theme")).toBe("red-sands");
});

it.each([
  ["black", "Black", "rgb(0, 0, 0)"],
  ["dark-blue", "Dark blue", "rgb(14, 24, 40)"],
])("fills %s with one color and draws no frames", (id, label, color) => {
  const frames = vi.fn(() => 1);
  vi.stubGlobal("requestAnimationFrame", frames);
  act(() => root.render(<Picker />));
  act(() => button("Themes").click());
  expect(button(label).closest('[aria-label="Simple"]')).not.toBeNull();
  act(() => button(label).click());
  expect(localStorage.getItem("d2bp:theme")).toBe(id);
  frames.mockClear();
  act(() => root.render(<Horizon theme={id as Theme} moving />));
  const sky = document.querySelector<HTMLElement>(".horizon")!;
  expect(sky.style.background).toBe(color);
  expect(sky.childElementCount).toBe(0);
  expect(frames).not.toHaveBeenCalled();
});

it("keeps the decorative context off the first outfit's path", () => {
  act(() => root.render(<Horizon theme="starfall" moving pending />));
  expect(card.borrowEngine).not.toHaveBeenCalled();
  expect(document.querySelector(".horizon canvas")).toBeNull();
  act(() => root.render(<Horizon theme="starfall" moving />));
  expect(card.borrowEngine).toHaveBeenCalledOnce();
  expect(document.querySelector(".horizon canvas")).not.toBeNull();
});

it("still switches scenes when storage is unavailable", () => {
  vi.stubGlobal("localStorage", undefined);
  act(() => root.render(<Picker />));
  act(() => button("Themes").click());
  act(() => button("Neomuna").click());
  expect(current()).toBe("city-lights");
});

it.each([
  ["traveler", "The Traveler"],
  ["last-city", "The Last City"],
  ["europa", "Europa"],
  ["dreaming-city", "Dreaming City"],
  ["nessus", "Nessus"],
  ["red-sands", "Mars"],
  ["city-lights", "Neomuna"],
])(
  "opens the %s destination from a link and saves it only on selection",
  (id, label) => {
    act(() => root.render(<Picker theme={id} />));
    expect(current()).toBe(id);
    expect(localStorage.getItem("d2bp:theme")).toBeNull();
    act(() => button("Themes").click());
    expect(button(label).getAttribute("aria-pressed")).toBe("true");
    expect(button(label).closest('[aria-label="Destiny 2"]')).not.toBeNull();
    act(() => button(label).click());
    expect(localStorage.getItem("d2bp:theme")).toBe(id);
    expect(location.search).toBe("?theme=" + id);
  },
);
function AnimatedScene({ theme }: { theme: Theme }) {
  const motion = useSkyMotion(theme);
  return (
    <>
      <Horizon theme={theme} moving={motion.moving} />
      <button onClick={motion.toggleMotion}>
        {motion.moving ? "Pause" : "Play"}
      </button>
    </>
  );
}

function mockMotion(reduced: boolean) {
  const media = Object.assign(new EventTarget(), { matches: reduced });
  vi.stubGlobal("matchMedia", () => media);
  return media;
}

it("starts Starfall on a clean visit and honors a saved landscape", () => {
  act(() => root.render(<Picker />));
  expect(current()).toBe("starfall");
  localStorage.setItem("d2bp:theme", "blue-hour");
  act(() => {
    window.dispatchEvent(new Event("storage"));
  });
  expect(current()).toBe("blue-hour");
  act(() => root.render(<Picker theme="starfall" />));
  expect(current()).toBe("starfall");
  expect(localStorage.getItem("d2bp:theme")).toBe("blue-hour");
});

it("animates every scene by default and keeps it mounted through a pause", () => {
  mockMotion(false);
  act(() => root.render(<AnimatedScene theme="blue-hour" />));
  const scene = document.querySelector(".horizon");
  expect(scene?.getAttribute("data-moving")).toBe("true");
  act(() => root.render(<AnimatedScene theme="starfall" />));
  expect(scene?.getAttribute("data-moving")).toBe("true");
  act(() => button("Pause").click());
  expect(scene?.getAttribute("data-moving")).toBe("false");
  expect(localStorage.getItem("d2bp:motion")).toBe("off");
  act(() => root.render(null));
  act(() => root.render(<AnimatedScene theme="starfall" />));
  expect(document.querySelector(".horizon")?.getAttribute("data-moving")).toBe(
    "false",
  );
  act(() => button("Play").click());
  expect(localStorage.getItem("d2bp:motion")).toBe("on");
});

it("respects reduced motion even with a saved play preference", () => {
  const media = mockMotion(true);
  localStorage.setItem("d2bp:motion", "on");
  act(() => root.render(<AnimatedScene theme="starfall" />));
  const scene = document.querySelector(".horizon");
  expect(scene?.getAttribute("data-moving")).toBe("false");
  act(() => {
    media.matches = false;
    media.dispatchEvent(new Event("change"));
  });
  expect(scene?.getAttribute("data-moving")).toBe("true");
});

it("drops the session choice when the system preference changes", () => {
  const media = mockMotion(false);
  act(() => root.render(<AnimatedScene theme="starfall" />));
  const moving = () =>
    document.querySelector(".horizon")?.getAttribute("data-moving");
  const reduce = (matches: boolean) =>
    act(() => {
      media.matches = matches;
      media.dispatchEvent(new Event("change"));
    });
  act(() => button("Pause").click());
  act(() => button("Play").click());
  expect(moving()).toBe("true");
  reduce(true);
  expect(moving()).toBe("false");
  // Choosing Play afterwards is a new decision and holds.
  act(() => button("Play").click());
  expect(moving()).toBe("true");
  act(() => button("Pause").click());
  reduce(false);
  expect(moving()).toBe("false");
});

it.each([60, 90, 120, 144])("keeps real time at %i Hz", (hz) => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) =>
    frames.push(f),
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(performance, "now").mockReturnValue(0);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: (w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
    putImageData: () => {},
  } as unknown as CanvasRenderingContext2D);
  const { field } = stage();
  const paint = vi.spyOn(field, "paint").mockImplementation(() => {});
  const step = vi.spyOn(field, "step").mockImplementation(() => {});
  for (let i = 1; i <= hz * 10; i++) frames.pop()!((i * 1000) / hz);
  const times = paint.mock.calls.map(([, t]) => t);
  expect(times[times.length - 1] - times[0]).toBeGreaterThan(9.8);
  expect(times[times.length - 1] - times[0]).toBeLessThan(10.05);
  expect(step.mock.calls.length).toBeGreaterThan(275);
  expect(step.mock.calls.length).toBeLessThan(325);
});

it("does not carry a drag into another theme", () => {
  const { send, tearing, show } = stage();
  send("down", "main", 40, { buttons: 1 });
  expect(tearing()).toBe(true);
  const { push } = show("europa");
  expect(tearing()).toBe(false);
  send("move", "main", 300, { buttons: 1 });
  send("move", "main", 500, { buttons: 1 });
  expect(push).not.toHaveBeenCalled();
});

function stage() {
  // jsdom has no layout, and an empty screen gets no scene.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 600),
  );
  function show(theme: Theme) {
    vi.mocked(pixels.createField).mockClear();
    act(() =>
      root.render(
        <div className="planner">
          <Horizon theme={theme} moving />
          <main>
            <canvas className="guardian" />
            <button>Gear</button>
          </main>
        </div>,
      ),
    );
    const made = vi.mocked(pixels.createField).mock.results;
    const field = made[made.length - 1].value as pixels.PixelField;
    const push = vi.spyOn(field, "push");
    const burst = vi.spyOn(field, "burst");
    return { field, push, burst };
  }
  const { field, push, burst } = show("starfall");
  function send(
    type: string,
    on: string,
    x: number,
    init: PointerEventInit = {},
  ) {
    const event = new MouseEvent("pointer" + type, {
      bubbles: true,
      clientX: x,
      clientY: 40,
      ...init,
    });
    Object.defineProperty(event, "pointerType", {
      value: init.pointerType ?? "mouse",
    });
    document.querySelector(on)!.dispatchEvent(event);
  }
  const tearing = () => document.documentElement.hasAttribute("data-tearing");
  return { field, push, burst, send, tearing, show };
}

it("breaks the picture on hover and tears a wider trail on a drag", () => {
  vi.stubGlobal("innerWidth", 1440);
  const { push, burst, send, tearing } = stage();
  send("move", "main", 10);
  send("move", "main", 40);
  const hover = push.mock.lastCall![4]!;
  send("down", "main", 40, { buttons: 1 });
  expect(burst).toHaveBeenCalledTimes(1);
  // This stage uses 5px fallback cells. Distances are in screen pixels.
  expect(hover * 5).toBeCloseTo(24);
  expect(burst.mock.lastCall![2]! * 5).toBeCloseTo(72);
  expect(tearing()).toBe(true);
  send("move", "main", 80, { buttons: 1 });
  expect(push.mock.lastCall![4]).toBeGreaterThan(hover);
  expect(push.mock.lastCall![4]! * 5).toBeCloseTo(42);
  send("up", "main", 80);
  expect(tearing()).toBe(false);
});

it("leaves controls and Guardian turns alone", () => {
  const { push, burst, send, tearing } = stage();
  send("down", "button", 10, { buttons: 1 });
  send("move", "button", 40, { buttons: 1 });
  send("up", "button", 40);
  expect(burst).not.toHaveBeenCalled();
  // The figure stands in the middle of its 800 pixel view.
  send("down", ".guardian", 400, { buttons: 1 });
  send("move", ".guardian", 440, { buttons: 1 });
  send("move", ".guardian", 700, { buttons: 1 });
  expect(tearing()).toBe(false);
  expect(push).not.toHaveBeenCalled();
  expect(burst).not.toHaveBeenCalled();
  send("up", ".guardian", 700);
  send("move", "main", 90);
  send("move", "main", 60);
  expect(push).toHaveBeenCalled();
});

it("tears from the empty space beside the Guardian", () => {
  const { push, send, tearing } = stage();
  send("down", ".guardian", 100, { buttons: 1 });
  send("move", ".guardian", 100, { buttons: 1 });
  send("move", ".guardian", 160, { buttons: 1 });
  expect(tearing()).toBe(true);
  expect(push).toHaveBeenCalled();
});

it("ends a drag when the release was missed", () => {
  const { burst, send, tearing } = stage();
  send("down", "main", 10, { ctrlKey: true, buttons: 1 });
  expect(burst).not.toHaveBeenCalled();
  send("down", "main", 10, { buttons: 1 });
  expect(tearing()).toBe(true);
  send("move", "main", 40, { buttons: 0 });
  expect(tearing()).toBe(false);
});

it("reacts to a tap but not to a swipe", () => {
  const { push, burst, send } = stage();
  const touch = { pointerType: "touch", buttons: 1 };
  send("down", ".guardian", 10, touch);
  send("move", ".guardian", 90, touch);
  send("up", ".guardian", 90, touch);
  expect(burst).not.toHaveBeenCalled();
  send("down", "main", 10, touch);
  send("up", "main", 13, touch);
  expect(burst).toHaveBeenCalledTimes(1);
  // The Guardian turns with a drag, so a tap on it is free to use.
  send("down", ".guardian", 400, touch);
  send("up", ".guardian", 400, touch);
  expect(burst).toHaveBeenCalledTimes(2);
  expect(push).not.toHaveBeenCalled();
});

it("falls back to the plain painter without WebGL and stays still when paused", () => {
  const frames = vi.fn(() => 1);
  vi.stubGlobal("requestAnimationFrame", frames);
  vi.mocked(pixels.createField).mockClear();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 600),
  );
  act(() => root.render(<Horizon theme="nessus" moving={false} />));
  const canvases =
    document.querySelectorAll<HTMLCanvasElement>(".horizon canvas");
  expect(canvases).toHaveLength(1);
  expect(canvases[0].hidden).toBe(false);
  expect(pixels.createField).toHaveBeenCalledTimes(1);
  expect(frames).not.toHaveBeenCalled();
  // Calm behind the body, and as vivid as ever toward the edges.
  const { calm, cols } = vi.mocked(pixels.createField).mock.calls[0][0];
  const [x, y] = card.bodyOf(800, 600).map((v) => v / 5);
  expect(calm!(x, y)).toBeGreaterThan(strength * 0.95);
  expect(calm!(x + 30, y)).toBeLessThan(calm!(x, y) / 2);
  expect(calm!(0, y)).toBeLessThan(0.01);
  expect(calm!(cols, y)).toBeLessThan(0.01);
});

const toggle = () => document.querySelector<HTMLElement>("[role=switch]")!;
const isOn = () => toggle().getAttribute("aria-checked");
const reacts = () =>
  document.querySelector(".horizon")?.getAttribute("data-interactive");
function openPicker(theme: Theme = "europa", moving = true) {
  act(() =>
    root.render(
      <div className="planner">
        <Picker />
        <Horizon theme={theme} moving={moving} />
        <main />
      </div>,
    ),
  );
  if (!document.querySelector(".theme-panel"))
    act(() => button("Themes").click());
}

it("turns the pointer effects off and on for good", () => {
  mockMotion(false);
  openPicker();
  expect(isOn()).toBe("true");
  expect(
    document.getElementById(toggle().getAttribute("aria-labelledby")!)
      ?.textContent,
  ).toBe("Interactive");
  act(() => toggle().click());
  expect(isOn()).toBe("false");
  expect(reacts()).toBe("false");
  expect(localStorage.getItem("d2bp:interactive")).toBe("off");
  act(() => root.render(null));
  openPicker();
  expect(reacts()).toBe("false");
  // Another tab turns it on again.
  localStorage.setItem("d2bp:interactive", "on");
  act(() => void window.dispatchEvent(new Event("storage")));
  expect(isOn()).toBe("true");
  expect(reacts()).toBe("true");
});

it("ignores the pointer completely while interactive is off", () => {
  localStorage.setItem("d2bp:interactive", "off");
  const { push, burst, send, tearing } = stage();
  send("move", "main", 10);
  send("move", "main", 90);
  send("down", "main", 90, { buttons: 1 });
  send("move", "main", 200, { buttons: 1 });
  expect(tearing()).toBe(false);
  send("up", "main", 200);
  expect(push).not.toHaveBeenCalled();
  expect(burst).not.toHaveBeenCalled();
});

it("keeps the switch working when storage is unavailable", () => {
  mockMotion(false);
  vi.stubGlobal("localStorage", undefined);
  openPicker();
  act(() => toggle().click());
  expect(isOn()).toBe("false");
  expect(reacts()).toBe("false");
  act(() => toggle().click());
  expect(isOn()).toBe("true");
});

it("starts off with reduced motion until it is turned on there", () => {
  localStorage.setItem("d2bp:interactive", "on");
  const media = mockMotion(true);
  openPicker("europa", false);
  expect(isOn()).toBe("false");
  act(() => toggle().click());
  expect(reacts()).toBe("true");
  const reduce = (matches: boolean) =>
    act(() => {
      media.matches = matches;
      media.dispatchEvent(new Event("change"));
    });
  reduce(false);
  expect(reacts()).toBe("true");
  // That choice does not outlive a change of the system preference.
  reduce(true);
  expect(reacts()).toBe("false");
});

it("rests while the tab is hidden", () => {
  const frames = vi.fn(() => 1);
  vi.stubGlobal("requestAnimationFrame", frames);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  stage();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  frames.mockClear();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(cancelAnimationFrame).toHaveBeenCalled();
  expect(frames).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(frames).toHaveBeenCalledTimes(1);
});

it("reserves WebGL previews for the open picker and labels every scene", () => {
  act(() => root.render(<Picker />));
  expect(button("Themes").querySelector("canvas.pixel-thumb")).not.toBeNull();
  expect(card.borrowEngine).not.toHaveBeenCalled();
  act(() => button("Themes").click());
  expect(card.borrowEngine).toHaveBeenCalled();
  const tiles = document.querySelectorAll(".theme-panel button[aria-pressed]");
  expect(tiles).toHaveLength(13);
  for (const tile of tiles) {
    expect(tile.querySelector("canvas.pixel-thumb")).not.toBeNull();
    expect(tile.textContent).not.toBe("");
  }
});

// Stands in for the graphics card. Its state can be set at any time.
function fakeCard() {
  const told = new Set<() => void>();
  const quality = createQuality();
  const state = {
    canvas: document.createElement("canvas"),
    quality,
    state: "ready" as ReturnType<card.Engine["status"]>,
    lost: false,
    fading: false,
    cost: 5,
    fair: true,
    draw: vi.fn<card.Engine["draw"]>(),
    still: () => undefined,
    busy: () => false,
    dispose: () => {},
    watch(update: () => void) {
      told.add(update);
      return () => void told.delete(update);
    },
    status: () => state.state,
    tell: () => told.forEach((f) => f()),
  };
  state.draw.mockImplementation((_, view) => {
    if (state.lost || state.state !== "ready") return false;
    state.canvas.width = view.cols;
    return true;
  });
  vi.mocked(card.borrowEngine).mockReturnValue(state);
  vi.mocked(card.returnEngine).mockReturnValue();
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 600),
  );
  act(() => root.render(<Horizon theme="europa" moving />));
  return state;
}
const shown = () =>
  Array.from(
    document.querySelectorAll<HTMLCanvasElement>(".horizon canvas"),
  ).filter((c) => !c.hidden);
const run = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("shows a painted scene until the shaders are ready", () => {
  vi.mocked(card.borrowEngine).mockClear();
  const engine = fakeCard();
  engine.state = "wait";
  act(() => root.render(null));
  vi.mocked(pixels.createField).mockClear();
  act(() => root.render(<Horizon theme="europa" moving />));
  run(500);
  expect(engine.canvas.isConnected).toBe(false);
  expect(shown()).toHaveLength(1);
  expect(pixels.createField).toHaveBeenCalledTimes(1);
  engine.state = "ready";
  run(50);
  expect(shown()).toEqual([engine.canvas]);
  // It takes over at once. A fade would start from an empty picture.
  expect(engine.draw.mock.calls.find(([, , , , , fades]) => fades)).not.toBe(
    engine.draw.mock.calls[0],
  );
});

it("keeps the last theme up while the next one is prepared", () => {
  const engine = fakeCard();
  engine.state = "wait";
  act(() => root.render(<Horizon theme="nessus" moving />));
  run(100);
  expect(shown()).toEqual([engine.canvas]);
  engine.state = "ready";
  run(50);
  expect(engine.draw.mock.lastCall![0]).toBe("nessus");
});

it("paints while the context is lost and until it can draw again", () => {
  const engine = fakeCard();
  expect(shown()).toEqual([engine.canvas]);
  engine.lost = true;
  act(engine.tell);
  expect(shown()).toHaveLength(1);
  expect(shown()[0]).not.toBe(engine.canvas);
  engine.lost = false;
  engine.state = "wait";
  act(engine.tell);
  run(100);
  expect(shown()).toHaveLength(1);
  expect(shown()[0]).not.toBe(engine.canvas);
  engine.state = "ready";
  run(50);
  expect(shown()).toEqual([engine.canvas]);
  expect(document.querySelectorAll(".horizon canvas")).toHaveLength(2);
});

it("uses larger blocks on a slow card but not on a busy page", () => {
  const engine = fakeCard();
  const { width } = engine.canvas;
  // Page work makes some answers late.
  for (let i = 0; i < 40; i++) {
    engine.fair = i % 4 === 0;
    engine.cost = engine.fair ? 5 : 200;
    run(300);
  }
  expect(engine.canvas.width).toBe(width);
  engine.fair = true;
  engine.cost = 200;
  run(12_000);
  expect(engine.quality.level).toBe(levels.length - 1);
  expect(engine.canvas.width).toBeLessThan(width / 2 + 1);
  // A still picture costs one frame, so it is always the best one.
  act(() => root.render(<Horizon theme="europa" moving={false} />));
  expect(engine.canvas.width).toBe(width);
});

it("sleeps between slow frames and wakes for the pointer", () => {
  const engine = fakeCard();
  engine.cost = 200;
  run(20_000);
  engine.cost = 5;
  const frames = vi.spyOn(window, "requestAnimationFrame");
  run(1000);
  // About eight frames a second, each a refresh or two after the timer.
  expect(frames.mock.calls.length).toBeLessThan(40);
  engine.draw.mockClear();
  act(() => {
    window.dispatchEvent(
      Object.assign(new MouseEvent("pointermove", { clientX: 700 }), {
        pointerType: "mouse",
      }),
    );
  });
  run(1000);
  expect(engine.draw.mock.calls.length).toBeGreaterThan(11);
});

it("refits the blocks when only the screen's pixel ratio changes", () => {
  const media = mockMotion(false);
  const engine = fakeCard();
  const { width } = engine.canvas;
  vi.stubGlobal("devicePixelRatio", 1.25);
  act(() => void media.dispatchEvent(new Event("change")));
  expect(engine.canvas.width).not.toBe(width);
  const block = parseFloat(engine.canvas.style.width) / engine.canvas.width;
  expect((block * 1.25) % 1).toBeCloseTo(0);
});

it("holds the view still while interactive is off", () => {
  localStorage.setItem("d2bp:interactive", "off");
  const engine = fakeCard();
  run(3000);
  engine.draw.mockClear();
  act(
    () =>
      void window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { clientX: 900 }), {
          pointerType: "mouse",
        }),
      ),
  );
  run(500);
  expect(engine.draw).toHaveBeenCalled();
  for (const [, , , look] of engine.draw.mock.calls)
    expect(Math.hypot(...look!)).toBeLessThan(0.01);
});

it("breaks a paused picture and asks for frames only until it is whole", () => {
  const engine = fakeCard();
  act(() =>
    root.render(
      <div className="planner">
        <Horizon theme="europa" moving={false} />
        <main />
      </div>,
    ),
  );
  run(200);
  engine.draw.mockClear();
  run(1000);
  expect(engine.draw).not.toHaveBeenCalled();
  const press = Object.assign(
    new MouseEvent("pointerdown", {
      bubbles: true,
      clientX: 300,
      clientY: 200,
    }),
    { pointerType: "mouse" },
  );
  act(() => void document.querySelector("main")!.dispatchEvent(press));
  run(300);
  expect(engine.draw.mock.lastCall![4]!.awake).toBe(true);
  const [, view, , , pieces] = engine.draw.mock.lastCall!;
  expect(pieces!.part * view.pixel).toBeLessThanOrEqual(5);
  run(4000);
  const { calls } = engine.draw.mock;
  expect(calls[calls.length - 1][4]!.awake).toBe(false);
  // The scene itself stands still throughout.
  expect(new Set(calls.map((c) => c[2])).size).toBe(1);
  engine.draw.mockClear();
  run(1000);
  expect(engine.draw).not.toHaveBeenCalled();
});

it("lands every loose piece when interactive is switched off while paused", () => {
  const engine = fakeCard();
  act(() =>
    root.render(
      <div className="planner">
        <Picker />
        <Horizon theme="europa" moving={false} />
        <main />
      </div>,
    ),
  );
  act(() => button("Themes").click());
  const press = Object.assign(
    new MouseEvent("pointerdown", {
      bubbles: true,
      clientX: 300,
      clientY: 200,
    }),
    { pointerType: "mouse" },
  );
  act(() => void document.querySelector("main")!.dispatchEvent(press));
  run(200);
  if (!document.querySelector(".theme-panel"))
    act(() => button("Themes").click());
  act(() => toggle().click());
  expect(reacts()).toBe("false");
  expect(engine.draw.mock.lastCall![4]!.awake).toBe(true);
  run(4000);
  expect(engine.draw.mock.lastCall![4]!.awake).toBe(false);
  engine.draw.mockClear();
  run(1000);
  expect(engine.draw).not.toHaveBeenCalled();
});
