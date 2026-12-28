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

vi.mock("./pixel-field", { spy: true });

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
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom cannot draw. The scene must cope without a canvas.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  window.history.replaceState(null, "", "/");
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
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
  act(() => button("Red Sands").click());
  expect(current()).toBe("red-sands");
  expect(location.search).toBe("?theme=red-sands");
  expect(localStorage.getItem("d2bp:theme")).toBe("red-sands");
});

it("still switches scenes when storage is unavailable", () => {
  vi.stubGlobal("localStorage", undefined);
  act(() => root.render(<Picker />));
  act(() => button("Themes").click());
  act(() => button("City Lights").click());
  expect(current()).toBe("city-lights");
});

it.each([
  ["last-city", "The Last City"],
  ["europa", "Europa"],
  ["dreaming-city", "Dreaming City"],
  ["nessus", "Nessus"],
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

it("does not carry a stretch into another theme", () => {
  const { send, stretching, show } = stage();
  send("down", "main", 40, { buttons: 1 });
  expect(stretching()).toBe(true);
  const { push } = show("europa");
  expect(stretching()).toBe(false);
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
  const stretching = () =>
    document.documentElement.hasAttribute("data-stretching");
  return { field, push, burst, send, stretching, show };
}

it("pushes on hover and stretches further on a drag", () => {
  const { push, burst, send, stretching } = stage();
  send("move", "main", 10);
  send("move", "main", 40);
  const hover = push.mock.lastCall![4]!;
  send("down", "main", 40, { buttons: 1 });
  expect(burst).toHaveBeenCalledTimes(1);
  expect(stretching()).toBe(true);
  send("move", "main", 80, { buttons: 1 });
  expect(push.mock.lastCall![4]).toBeGreaterThan(hover);
  send("up", "main", 80);
  expect(stretching()).toBe(false);
});

it("leaves controls and Guardian turns alone", () => {
  const { push, burst, send, stretching } = stage();
  send("down", "button", 10, { buttons: 1 });
  send("move", "button", 40, { buttons: 1 });
  send("up", "button", 40);
  expect(burst).not.toHaveBeenCalled();
  // The figure stands in the middle of its 800 pixel view.
  send("down", ".guardian", 400, { buttons: 1 });
  send("move", ".guardian", 440, { buttons: 1 });
  send("move", ".guardian", 700, { buttons: 1 });
  expect(stretching()).toBe(false);
  expect(push).not.toHaveBeenCalled();
  expect(burst).not.toHaveBeenCalled();
  send("up", ".guardian", 700);
  send("move", "main", 90);
  send("move", "main", 60);
  expect(push).toHaveBeenCalled();
});

it("stretches from the empty space beside the Guardian", () => {
  const { push, send, stretching } = stage();
  send("down", ".guardian", 100, { buttons: 1 });
  send("move", ".guardian", 100, { buttons: 1 });
  send("move", ".guardian", 160, { buttons: 1 });
  expect(stretching()).toBe(true);
  expect(push).toHaveBeenCalled();
});

it("ends a stretch when the release was missed", () => {
  const { burst, send, stretching } = stage();
  send("down", "main", 10, { ctrlKey: true, buttons: 1 });
  expect(burst).not.toHaveBeenCalled();
  send("down", "main", 10, { buttons: 1 });
  expect(stretching()).toBe(true);
  send("move", "main", 40, { buttons: 0 });
  expect(stretching()).toBe(false);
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

it("shows a picture and a name for every scene in the picker", () => {
  act(() => root.render(<Picker />));
  act(() => button("Themes").click());
  const tiles = document.querySelectorAll(".theme-panel button");
  expect(tiles).toHaveLength(9);
  for (const tile of tiles) {
    expect(tile.querySelector("canvas.pixel-thumb")).not.toBeNull();
    expect(tile.textContent).not.toBe("");
  }
});
