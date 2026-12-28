// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PlugButton, usePlugPopover } from "./plug-popover";

const preview = vi.fn();
let root: Root;
function Board() {
  const popup = usePlugPopover();
  return (
    <div className="detail-scroll">
      {["Tuning", "Perk"].map((name) => (
        <PlugButton
          key={name}
          popup={popup}
          detail={() => (
            <button onClick={() => preview(name)}>Preview {name}</button>
          )}
        >
          {name}
        </PlugButton>
      ))}
      <button>Done</button>
    </div>
  );
}
const triggers = () =>
  document.querySelectorAll<HTMLButtonElement>(".detail-scroll > button");
const effect = () => document.querySelector<HTMLElement>(".effect");
const action = () => effect()!.querySelector("button")!;
const pointer = (node: HTMLElement, type: string, movementX = 0) =>
  act(() => {
    node.dispatchEvent(
      Object.defineProperty(
        new MouseEvent(type, { bubbles: true }),
        "movementX",
        { value: movementX },
      ),
    );
  });
const enter = (node: HTMLElement) => {
  pointer(node, "pointerover", 3);
  pointer(node, "pointermove", 3);
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(<Board />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  preview.mockClear();
});
it("anchors one detail above its icon, follows scrolling and flips at the top", () => {
  const [first, second] = triggers();
  const place = vi
    .spyOn(first, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(150, 270, 48, 48));
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(155);
  expect(effect()).toBeNull();
  enter(first);
  expect(effect()?.dataset.side).toBe("above");
  expect(effect()?.style.top).toBe("107px");
  place.mockReturnValue(new DOMRect(150, 30, 48, 48));
  act(() => {
    first.parentElement!.dispatchEvent(new Event("scroll"));
  });
  expect(effect()?.dataset.side).toBe("below");
  act(() => second.click());
  expect(document.querySelectorAll(".effect")).toHaveLength(1);
  expect(effect()?.textContent).toBe("Preview Perk");
  expect(first.hasAttribute("aria-describedby")).toBe(false);
  expect(preview).not.toHaveBeenCalled();
  act(() => action().click());
  expect(preview).toHaveBeenCalledWith("Perk");
});
it("returns focus on Escape and closes on outside focus or tap", () => {
  const [first, , done] = triggers();
  act(() => first.focus());
  expect(first.getAttribute("aria-describedby")).toBe(effect()!.id);
  act(() => action().focus());
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    action().dispatchEvent(escape);
  });
  expect(escape.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(first);
  expect(effect()).toBeNull();
  act(() => first.click());
  act(() => done.focus());
  expect(effect()).toBeNull();
  act(() => first.click());
  act(() => {
    done.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(effect()).toBeNull();
  expect(preview).not.toHaveBeenCalled();
});
it("closes as the pointer leaves and lets another perk replace the card", () => {
  const [first, second] = triggers();
  enter(first);
  expect(effect()?.textContent).toBe("Preview Tuning");
  pointer(first, "pointerout", 3);
  expect(effect()).toBeNull();
  // The card may lie over the next perk, and never holds the pointer.
  enter(first);
  pointer(effect()!, "pointerover", 3);
  enter(second);
  expect(document.querySelectorAll(".effect")).toHaveLength(1);
  expect(effect()?.textContent).toBe("Preview Perk");
  expect(effect()?.dataset.touch).toBeUndefined();
  expect(preview).not.toHaveBeenCalled();
});
it("goes beside a perk when neither above nor below has room", () => {
  const [first] = triggers();
  vi.spyOn(first, "getBoundingClientRect").mockReturnValue(
    new DOMRect(150, 340, 48, 48),
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(420);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(350);
  enter(first);
  expect(effect()?.dataset.side).toBe("beside");
  expect(effect()?.style.left).toBe("206px");
  expect(parseFloat(effect()!.style.top) + 420).toBeLessThanOrEqual(768);
});
it("ignores a page that opens under a still pointer", () => {
  const [first] = triggers();
  pointer(first, "pointerover");
  pointer(first, "pointermove");
  expect(effect()).toBeNull();
  pointer(first, "pointermove", 1);
  expect(effect()).toBeTruthy();
  // Escape holds until the pointer comes back.
  act(() => {
    first.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  pointer(first, "pointermove", 1);
  expect(effect()).toBeNull();
});
it("closes the card with a tap on it", () => {
  const [first] = triggers();
  act(() => {
    first.dispatchEvent(
      Object.assign(new MouseEvent("pointerdown", { bubbles: true }), {
        pointerType: "touch",
      }),
    );
    first.click();
  });
  expect(effect()?.dataset.touch).toBe("true");
  act(() => effect()!.click());
  expect(effect()).toBeNull();
});
