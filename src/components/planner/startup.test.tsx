// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GearCanvas } from "../render/guardian-canvas";
import { useAbilityChunk } from "./use-abilities";

const mocks = vi.hoisted(() => ({
  preload: vi.fn(),
  createScene: vi.fn(),
  abilities: vi.fn(),
}));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  preload: mocks.preload,
}));
vi.mock("../render/guardian-scene", () => ({ createScene: mocks.createScene }));
vi.mock("./abilities", () => {
  mocks.abilities();
  return { subclassInfo: () => null };
});

let root: Root, container: HTMLDivElement;
let visible: (on: boolean) => void;
const disconnect = vi.fn();
const scene = {
  change: vi.fn(),
  equip: vi.fn().mockResolvedValue({ loaded: 2, missingShader: false }),
  dispose: vi.fn(),
  stop: vi.fn(),
};
const gear = [
  { hash: "1", shader: "2" },
  { hash: "1", shader: "2" },
  { hash: "3", shader: "2" },
];
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: (events: { isIntersecting: boolean }[]) => void) {
        visible = (on) => cb([{ isIntersecting: on }]);
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  mocks.createScene.mockReturnValue(scene);
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("waits until visible, reuses one context and warms only the first distinct geometry and shaders", async () => {
  const context = {} as WebGL2RenderingContext;
  const get = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue(context);
  act(() => root.render(<GearCanvas items={gear} />));
  act(() => visible(false));
  expect(get).not.toHaveBeenCalled();
  expect(mocks.preload).not.toHaveBeenCalled();
  await act(async () => visible(true));
  expect(get).toHaveBeenCalledTimes(1);
  expect(mocks.preload.mock.calls.map(([url]) => url)).toEqual([
    "/api/render/gear/1?format=rig1&compact=1&body=0&materials=2",
    "/api/render/gear/2?format=dye1",
    "/api/render/gear/3?format=rig1&compact=1&body=0&materials=2",
  ]);
  await vi.waitFor(() => expect(mocks.createScene).toHaveBeenCalledOnce());
  expect(mocks.createScene.mock.calls[0][4]).toBe(context);
  act(() => root.render(<GearCanvas items={gear} zoom={true} />));
  expect(scene.change).toHaveBeenLastCalledWith(
    expect.objectContaining({ zoom: true }),
  );
  act(() => root.render(null));
  expect(scene.dispose).toHaveBeenCalledOnce();
  expect(mocks.preload).toHaveBeenCalledTimes(3);
});

const flushGear = () => act(async () => vi.advanceTimersByTimeAsync(0));
async function showOutfit(loaded: number, missingShader: boolean) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as WebGL2RenderingContext,
  );
  scene.equip.mockResolvedValueOnce({ loaded, missingShader });
  act(() => root.render(<GearCanvas items={gear} />));
  await act(async () => visible(true));
  await flushGear();
  return container.querySelector(".gear-view")!;
}

it.each([
  ["1 of 2 pieces loaded", 1, false],
  ["Shader unavailable", 2, true],
] as const)(
  "keeps the model visible during '%s' and reuses the scene on retry",
  async (warning, loaded, missingShader) => {
    const stage = await showOutfit(loaded, missingShader);
    expect(stage.getAttribute("data-state")).toBe("ready");
    expect(stage.textContent).toContain(warning);
    act(() => container.querySelector("button")!.click());
    await flushGear();
    expect(scene.equip).toHaveBeenCalledTimes(2);
    expect(mocks.createScene).toHaveBeenCalledOnce();
    expect(stage.getAttribute("data-state")).toBe("ready");
    expect(stage.textContent).toBe("");
  },
);

it("restores keyboard focus on repeated failure, announces success and respects a moved focus", async () => {
  const stage = await showOutfit(1, false);
  const model = document.createElement("canvas");
  model.tabIndex = 0;
  stage.querySelector(".model-mount")!.append(model);
  function retry() {
    const action = stage.querySelector("button")!;
    action.focus();
    act(() => action.click());
  }
  scene.equip.mockResolvedValueOnce({ loaded: 1, missingShader: false });
  retry();
  await flushGear();
  expect(document.activeElement).toBe(stage.querySelector("button"));
  retry();
  await flushGear();
  expect(document.activeElement).toBe(model);
  expect(stage.querySelector(".sr-only")?.textContent).toBe("3D armor loaded.");
  expect(stage.querySelector(".model-status")).toBeNull();
});

it("leaves a newly focused control alone while retrying", async () => {
  const stage = await showOutfit(1, false);
  const other = container.appendChild(document.createElement("button"));
  const retry = stage.querySelector("button")!;
  retry.focus();
  scene.equip.mockResolvedValueOnce({ loaded: 1, missingShader: false });
  act(() => retry.click());
  other.focus();
  await flushGear();
  expect(document.activeElement).toBe(other);
});

it("keeps the placeholder when no geometry loaded", async () => {
  const stage = await showOutfit(0, true);
  expect(stage.getAttribute("data-state")).toBe("error");
  expect(container.textContent).toContain("No matching 3D assets");
  expect(container.textContent).toContain("Retry");
});

it("does not ask for assets on a hidden page or a device without WebGL", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const get = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue(null);
  act(() => root.render(<GearCanvas items={gear} />));
  act(() => visible(true));
  expect(get).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(container.textContent).toContain("WebGL 2 unavailable");
  expect(mocks.createScene).not.toHaveBeenCalled();
  expect(mocks.preload).not.toHaveBeenCalled();
  act(() => root.render(null));
  act(() => visible(true));
  expect(get).toHaveBeenCalledOnce();
});

it("cancels idle work and gives an explicit ability request priority", async () => {
  const idle = vi.fn().mockReturnValue(12);
  const cancel = vi.fn();
  vi.stubGlobal("requestIdleCallback", idle);
  vi.stubGlobal("cancelIdleCallback", cancel);
  function Probe({ urgent = false }) {
    const { chunk } = useAbilityChunk(true, urgent);
    return <span>{chunk ? "loaded" : "pending"}</span>;
  }
  act(() => root.render(<Probe />));
  expect(idle).toHaveBeenCalledWith(expect.any(Function), { timeout: 450 });
  expect(mocks.abilities).not.toHaveBeenCalled();
  await act(async () => root.render(<Probe urgent />));
  await vi.waitFor(() => expect(container.textContent).toBe("loaded"));
  expect(cancel).toHaveBeenCalledWith(12);
});
