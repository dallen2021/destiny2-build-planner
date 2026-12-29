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
  equip: vi.fn().mockResolvedValue(null),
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
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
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
