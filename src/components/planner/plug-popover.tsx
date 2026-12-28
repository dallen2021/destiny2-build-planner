import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

// The card is a sibling, so it stays inside the native dialog. Share the open ID
// across both columns or across the entire board.
export function usePlugPopover() {
  const [active, setActive] = useState<string>();
  return { active, setActive };
}

export function PlugButton({
  popup,
  detail,
  children,
  onClick,
  ...button
}: ComponentProps<"button"> & {
  popup: ReturnType<typeof usePlugPopover>;
  detail: () => ReactNode;
}) {
  const id = useId();
  const { active, setActive } = popup;
  const open = active === id;
  const anchor = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  const over = useRef(false);
  const [touch, setTouch] = useState(false);
  const show = () => setActive(id);
  const hide = useCallback(() => {
    setActive((current) => (current === id ? undefined : current));
  }, [id, setActive]);
  useLayoutEffect(() => {
    if (!open) return;
    const target = anchor.current!;
    const box = card.current!;
    const scroller = target.closest(".detail-scroll");
    function place() {
      const rect = target.getBoundingClientRect();
      const bounds = scroller?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const right = left + (viewport?.width ?? window.innerWidth);
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const start = Math.max(top, bounds?.top ?? top);
      const end = Math.min(bottom, bounds?.bottom || bottom);
      if (rect.height && (rect.bottom <= start || rect.top >= end)) {
        hide();
        return;
      }
      const above = rect.top - start - 12;
      const below = end - rect.bottom - 12;
      const height = Math.max(box.offsetHeight, box.scrollHeight + 2);
      const fits = Math.max(above, below) >= height;
      const over = above >= height || above >= below;
      const space = over ? above : below;
      // A mouse cannot scroll the card. On a low screen it goes beside instead,
      // first on the side away from the art.
      const width = box.offsetWidth;
      const beside = [rect.left - 8 - width, rect.right + 8].find(
        (x) => x >= left + 8 && x + width <= right - 8,
      );
      // Perks stand in tall columns, so their card goes past the last one, where
      // it hides none of the other choices.
      const columns = target
        .closest(".perk-columns")
        ?.lastElementChild?.getBoundingClientRect();
      const past =
        columns?.width && columns.right + 14 + width <= right - 8
          ? columns.right + 14
          : undefined;
      const side = past ?? (fits ? undefined : beside);
      if (side != null) {
        const room = end - start - 16;
        box.style.maxHeight = Math.max(1, room) + "px";
        box.style.left = side + "px";
        box.style.top =
          Math.max(
            start + 8,
            Math.min(rect.top, end - 8 - Math.min(height, room)),
          ) + "px";
        box.dataset.side = "beside";
        return;
      }
      box.style.maxHeight = Math.max(1, space) + "px";
      box.style.left =
        Math.max(
          left + 8,
          Math.min(
            right - box.offsetWidth - 8,
            rect.left + (rect.width - box.offsetWidth) / 2,
          ),
        ) + "px";
      box.style.top =
        (over ? rect.top - 8 - box.offsetHeight : rect.bottom + 8) + "px";
      box.dataset.side = over ? "above" : "below";
    }
    function outside(event: Event) {
      const node = event.target;
      if (node instanceof Node && !target.contains(node) && !box.contains(node))
        hide();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (box.contains(document.activeElement))
        target.focus({ preventScroll: true });
      hide();
    }
    place();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(place)
        : undefined;
    observer?.observe(box);
    observer?.observe(target);
    if (scroller) observer?.observe(scroller);
    scroller?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      observer?.disconnect();
      scroller?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open, hide]);
  return (
    <>
      <button
        {...button}
        ref={anchor}
        aria-describedby={open ? id : undefined}
        data-studied={open || undefined}
        onFocus={show}
        onPointerDown={(e) => setTouch(e.pointerType === "touch")}
        // A page can open or scroll under a pointer that is not moving.
        onPointerMove={(e) => {
          if (e.pointerType === "touch" || over.current) return;
          if (!e.movementX && !e.movementY) return;
          over.current = true;
          setTouch(false);
          show();
        }}
        onPointerLeave={(e) => {
          over.current = false;
          if (e.pointerType !== "touch") hide();
        }}
        onClick={(e) => {
          show();
          onClick?.(e);
        }}
      >
        {children}
      </button>
      {open && (
        <section
          ref={card}
          id={id}
          className="effect"
          aria-label="Perk or mod details"
          // Only touch can reach the card, to scroll it or to tap it away. A
          // mouse goes through it to the choices underneath.
          data-touch={touch || undefined}
          onClick={hide}
        >
          {detail()}
        </section>
      )}
    </>
  );
}
