import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

// A small, read-only explanation. The top layer also works inside an inspector
// dialog and above the Inventory board's sticky, horizontally scrolling headers.
export function Info({
  label,
  detail,
  children,
  className,
  raised,
}: {
  label: string;
  detail?: ReactNode;
  children: ReactNode;
  className?: string;
  raised?: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null),
    card = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [mode, set] = useState<"peek" | "pinned" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  const peek = () => {
    cancel();
    set((v) => v ?? "peek");
  };
  const leave = () => {
    cancel();
    timer.current = setTimeout(
      () => set((v) => (v === "peek" ? null : v)),
      150,
    );
  };
  useEffect(() => () => clearTimeout(timer.current), [mode]);
  useLayoutEffect(() => {
    const el = card.current,
      trigger = button.current;
    if (!el || !trigger || !mode) return;
    const position = () => {
      const b = trigger.getBoundingClientRect();
      if (
        b.bottom < 0 ||
        b.top > innerHeight ||
        b.right < 0 ||
        b.left > innerWidth
      ) {
        set(null);
        return;
      }
      const x = b.left + (b.width - el.offsetWidth) / 2;
      const y = b.top - el.offsetHeight - 7;
      el.style.left =
        Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, x)) + "px";
      el.style.top =
        Math.max(
          8,
          y >= 8
            ? y
            : Math.min(innerHeight - el.offsetHeight - 8, b.bottom + 7),
        ) + "px";
    };
    el.showPopover?.();
    position();
    const outside = (e: Event) => {
      if (!trigger.contains(e.target as Node) && !el.contains(e.target as Node))
        set(null);
    };
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        set(null);
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("keydown", close, true);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      el.hidePopover?.();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [mode]);
  if (!detail)
    return (
      <div className={className} data-raised={raised || undefined}>
        {children}
      </div>
    );
  return (
    <>
      <button
        type="button"
        className={className}
        data-info=""
        data-raised={raised || undefined}
        ref={button}
        aria-label={label}
        aria-expanded={!!mode}
        aria-describedby={mode ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") peek();
        }}
        onPointerLeave={leave}
        onFocus={peek}
        onBlur={() => set(null)}
        onClick={() => {
          cancel();
          set((v) => (v === "pinned" ? null : "pinned"));
        }}
      >
        {children}
      </button>
      {mode && (
        <span
          id={id}
          className="info-pop"
          role="tooltip"
          ref={card}
          popover="manual"
          onPointerEnter={cancel}
          onPointerLeave={leave}
        >
          {detail}
        </span>
      )}
    </>
  );
}
