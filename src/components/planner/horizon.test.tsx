// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { Themes, useBackground } from "./horizon";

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
  window.history.replaceState(null, "", "/");
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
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
  expect(current()).toBe("blue-hour");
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
