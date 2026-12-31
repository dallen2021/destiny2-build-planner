// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SAMPLE } from "@/lib/planner/sample";
import type { Item } from "@/lib/planner/model";
import { Stage3D } from "./stage3d";

const canvas = vi.hoisted(() => vi.fn());
const horizon = vi.hoisted(() => vi.fn());
vi.mock("@/components/render/guardian-canvas", () => ({
  GearCanvas: (props: object) => {
    canvas(props);
    return null;
  },
}));
vi.mock("./horizon", () => ({
  Horizon: (props: object) => {
    horizon(props);
    return null;
  },
  useSkyMotion: () => ({ moving: true, toggleMotion: () => {} }),
}));

const armor = SAMPLE.items
  .filter((i) => i.kind === "armor" && i.isEquipped && i.classType === 1)
  .slice(0, 2);
const wear = (item: Item, plugHash: number, name: string): Item => ({
  ...item,
  sockets: [
    {
      index: 4,
      category: "shader",
      description: "",
      icon: "/common/" + plugHash + ".png",
      isEnabled: true,
      isVisible: true,
      name,
      plugHash,
      reusablePlugHashes: [],
      reusablePlugs: [],
    },
  ],
});

let root: Root;
const show = (pieces: Item[]) =>
  act(async () =>
    root.render(<Stage3D armor={pieces} theme="black" female={false} />),
  );
const select = (label: string) =>
  document.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
const choose = (label: string, value: string) =>
  act(async () => {
    select(label).value = value;
    select(label).dispatchEvent(new Event("change", { bubbles: true }));
  });
const press = (name: string) =>
  act(async () =>
    Array.from(document.querySelectorAll("button"))
      .find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!
      .click(),
  );
const shaderName = () =>
  select("Preview shader").selectedOptions[0].textContent;
const swatch = () =>
  document.querySelector(".shader-swatch img")?.getAttribute("src");
const view = () => canvas.mock.lastCall![0];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("releases the background after the first frame or a bounded wait", async () => {
  vi.useFakeTimers();
  try {
    const done = vi.fn();
    const stage = (
      <Stage3D
        armor={armor}
        theme="starfall"
        female={false}
        onFirstFrame={done}
      />
    );
    act(() => root.render(stage));
    expect(horizon.mock.lastCall![0].pending).toBe(true);
    act(() => view().onFirstFrame());
    expect(done).toHaveBeenCalledOnce();
    await show(armor);
    expect(horizon.mock.lastCall![0].pending).toBe(false);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(done).toHaveBeenCalledOnce();
    act(() => root.render(stage));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(done).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("names the shader on the armor and shows its own icon", async () => {
  await show(armor.map((i) => wear(i, 7, "Bitterpearl")));
  expect(shaderName()).toBe("Bitterpearl (on armor)");
  expect(swatch()).toContain("/common/7.png");
});

it("uses the armor dyes directly for default shader sockets and preserves overrides", async () => {
  const piece = {
    ...wear(armor[0], 2325217837, "Default Shader"),
    appliedDyes: [17],
  };
  await show([piece, wear(armor[1], 7, "One")]);
  expect(view().items[0]).toMatchObject({ shader: null, dyes: [17] });
  expect(view().items[1].shader).toBe("7");
  await choose("Preview shader", "2171727442");
  expect(view().items[0]).toMatchObject({
    shader: "2171727442",
    dyes: undefined,
  });
  await press("Restore");
  expect(view().items[0]).toMatchObject({ shader: null, dyes: [17] });
  await show([
    wear(armor[0], 4248210736, "Plug 4248210736"),
    wear(armor[1], 8, "Empty Shader Socket"),
  ]);
  expect(view().items[0].shader).toBeNull();
  expect(view().items[1].shader).toBeNull();
});

it("never calls the shader of drafted armor equipped", async () => {
  const draft = armor.map((i) => ({ ...i, isEquipped: false }));
  await show(draft.map((i) => wear(i, 7, "Bitterpearl")));
  expect(shaderName()).toBe("Bitterpearl (on armor)");
  expect(document.body.innerHTML).not.toMatch(/equipped/i);
});

it("shows no swatch for mixed, unknown or previewed shaders", async () => {
  await show([wear(armor[0], 7, "One"), wear(armor[1], 8, "Two")]);
  expect(shaderName()).toBe("Armor’s shaders");
  expect(swatch()).toBeUndefined();
  await show([wear(armor[0], 7, "One"), { ...armor[1], sockets: [] }]);
  expect(shaderName()).toBe("Armor’s shaders");
  await show(armor.map((i) => ({ ...i, sockets: [] })));
  expect(shaderName()).toBe("Armor’s shader");
  await show(armor.map((i) => wear(i, 7, "One")));
  await choose("Preview shader", "2653012761");
  expect(shaderName()).toBe("Superblack");
  expect(swatch()).toBeUndefined();
});

it("restores the armor’s shader, pose and view in one press", async () => {
  await show(armor.map((i) => wear(i, 7, "One")));
  const { reset } = view();
  await choose("Preview shader", "2653012761");
  await choose("Guardian pose", "ready");
  await press("Zoom in");
  expect(view()).toMatchObject({ pose: "ready", zoom: true });
  expect(view().items[0].shader).toBe("2653012761");
  await press("Restore");
  expect(view()).toMatchObject({ pose: "relaxed", zoom: false });
  expect(view().reset).not.toBe(reset);
  expect(view().items[0].shader).toBe("7");
  expect(shaderName()).toBe("One (on armor)");
});
