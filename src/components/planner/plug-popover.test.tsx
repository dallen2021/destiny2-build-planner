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
  act(() => {
    first.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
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
it("lets the pointer cross to Preview and dismisses when it leaves the card", () => {
  vi.useFakeTimers();
  const [first] = triggers();
  const pointer = (node: HTMLElement, type: string) =>
    act(() => {
      node.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    });
  pointer(first, "pointerover");
  pointer(first, "pointerout");
  pointer(effect()!, "pointerover");
  act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(action()).toBeTruthy();
  pointer(effect()!, "pointerout");
  act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(effect()).toBeNull();
  expect(preview).not.toHaveBeenCalled();
});
