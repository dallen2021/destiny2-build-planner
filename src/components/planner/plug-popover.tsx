import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

// Sibling markup keeps Preview next in the tab order and inside the native
// dialog. Share the open ID across both columns or across the entire board.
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
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(leave.current);
  const show = () => {
    cancel();
    setActive(id);
  };
  const hide = useCallback(() => {
    setActive((current) => (current === id ? undefined : current));
  }, [id, setActive]);
  function depart(e: React.PointerEvent) {
    if (!open || e.pointerType === "touch") return;
    cancel();
    // Allow crossing the small gap to the action, even diagonally.
    leave.current = setTimeout(() => {
      if (!card.current?.contains(document.activeElement)) hide();
    }, 150);
  }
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
      const over = above >= height || above >= below;
      const space = over ? above : below;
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
      cancel();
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
        onPointerEnter={(e) => {
          if (e.pointerType !== "touch") show();
        }}
        onPointerLeave={depart}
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
          onPointerEnter={cancel}
          onPointerLeave={depart}
          onFocus={cancel}
          onClick={(e) => {
            if ((e.target as Element).closest("button"))
              anchor.current?.focus({ preventScroll: true });
          }}
        >
          {detail()}
        </section>
      )}
    </>
  );
}
