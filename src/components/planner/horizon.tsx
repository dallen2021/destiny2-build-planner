"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { scenes, themes, type Theme } from "./pixel-scenes";
import { clamp, createField, type PixelField } from "./pixel-field";
import "./horizon.css";

export type { Theme };
const [starfall] = themes;
const groups = [
  { title: "Destiny 2", scenes: themes.slice(1, 5) },
  { title: "Landscapes", scenes: themes.slice(5) },
];

const themeKey = "d2bp:theme";
const motionKey = "d2bp:motion";
const validTheme = (value: unknown) => themes.find((t) => t.id === value)?.id;

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep the in-memory selection if device storage is blocked. */
  }
}
function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}
const savedTheme = () => validTheme(read(themeKey));
const reducedMotion = "(prefers-reduced-motion: reduce)";
function savedMotion() {
  if (window.matchMedia(reducedMotion).matches) return false;
  const value = read(motionKey);
  if (value === "on" || value === "off") return value === "on";
  return undefined;
}
function subscribeMotion(update: () => void) {
  const media = window.matchMedia(reducedMotion);
  const unsubscribe = subscribe(update);
  media.addEventListener("change", update);
  return () => {
    unsubscribe();
    media.removeEventListener("change", update);
  };
}
const prefersLess = () => window.matchMedia(reducedMotion).matches;
// The theme stays in the signature because the stage calls it that way.
export function useSkyMotion(theme: Theme) {
  const preference = useSyncExternalStore(
    subscribeMotion,
    savedMotion,
    () => false,
  );
  const reduced = useSyncExternalStore(
    subscribeMotion,
    prefersLess,
    () => false,
  );
  // A choice made here holds until the system preference changes.
  const [override, setOverride] = useState<{
    moving: boolean;
    reduced: boolean;
  }>();
  if (override && override.reduced !== reduced) setOverride(undefined);
  const chosen = override?.reduced === reduced ? override.moving : undefined;
  const moving = chosen ?? preference ?? theme in scenes;
  function toggleMotion() {
    save(motionKey, moving ? "off" : "on");
    setOverride({ moving: !moving, reduced });
  }
  return { moving, toggleMotion };
}

// A shared preview link never changes the recipient's saved background.
// Only an explicit choice in the picker is persisted.
export function useBackground(requested?: string) {
  const local = useSyncExternalStore(subscribe, savedTheme, () => undefined);
  const [choice, setChoice] = useState<Theme>();
  const [preview, setPreview] = useState<Theme>();
  const selected = choice ?? validTheme(requested) ?? local ?? starfall.id;
  function choose(theme: Theme) {
    setChoice(theme);
    save(themeKey, theme);
    const url = new URL(window.location.href);
    url.searchParams.set("theme", theme);
    window.history.replaceState(window.history.state, "", url);
  }
  return { selected, active: preview ?? selected, choose, setPreview };
}

export function Themes({
  selected,
  choose,
  setPreview,
}: ReturnType<typeof useBackground>) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      setPreview(undefined);
    };
  }, [open, setPreview]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function tile({ id, label }: (typeof themes)[number]) {
    return (
      <button
        type="button"
        key={id}
        aria-pressed={selected === id}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") setPreview(id);
        }}
        onFocus={() => setPreview(id)}
        onClick={() => {
          choose(id);
          close();
        }}
      >
        <Thumb theme={id} />
        {label}
        {id === selected && <Check size={14} aria-hidden="true" />}
      </button>
    );
  }
  return (
    <div
      className="theme-picker"
      ref={root}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="theme-toggle"
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={() => setOpen(!open)}
      >
        <Thumb theme={selected} /> Themes <ChevronDown size={13} />
      </button>
      {open && (
        <div
          className="theme-panel"
          id={panel}
          role="group"
          aria-label="Background themes"
          onPointerLeave={() => setPreview(undefined)}
        >
          {tile(starfall)}
          {groups.map(({ title, scenes }) => (
            <div
              key={title}
              className="theme-group"
              role="group"
              aria-label={title}
            >
              <span className="theme-heading" aria-hidden="true">
                {title}
              </span>
              {scenes.map(tile)}
            </div>
          ))}
          <p>
            While the background is playing, move the mouse to push the pixels.
            Press and drag to stretch them.
          </p>
        </div>
      )}
    </div>
  );
}

function prepare(canvas: HTMLCanvasElement, field: PixelField) {
  canvas.width = field.cols;
  canvas.height = field.rows;
  const context = canvas.getContext("2d");
  if (!context) return () => {};
  const image = context.createImageData(field.cols, field.rows);
  const pixels = new Uint32Array(image.data.buffer);
  return (t: number) => {
    field.paint(pixels, t);
    context.putImageData(image, 0, 0);
  };
}

function Thumb({ theme }: { theme: Theme }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const field = createField({
      scene: scenes[theme],
      cols: 76,
      rows: 34,
      focus: 38,
      unit: 1.9,
    });
    prepare(canvas.current!, field)(0);
  }, [theme]);
  return <canvas ref={canvas} className="pixel-thumb" aria-hidden="true" />;
}

// Controls keep the pointer to themselves. Only open areas react to a drag.
const busy =
  "button, a, input, select, textarea, label, dialog, [role], header, footer, aside, .slot, .quickbar, .theme-panel, .stage-tools, .arsenal";
const frame = 1000 / 30;
// Shared by every mount, so switching Guardian does not restart the scene.
const clock = { t: 40 };

export function Horizon({ theme, moving }: { theme: Theme; moving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<{ field: PixelField; block: number; draw: () => void }>(
    null,
  );

  useLayoutEffect(() => {
    const element = canvas.current!;
    let width = 0;
    let height = 0;
    function build() {
      const box = element.parentElement!.getBoundingClientRect();
      if (box.width === width && box.height === height) return;
      ({ width, height } = box);
      const phone = width <= 720;
      const wide = width > 1100;
      const block = phone ? 4 : clamp(Math.round(width / 288), 5, 9);
      const middle = width * (phone ? 0.2 : wide ? 0.37 : 0.5);
      const field = createField({
        scene: scenes[theme],
        cols: Math.max(1, Math.ceil(width / block)),
        rows: Math.max(1, Math.ceil(height / block)),
        focus: Math.round(middle / block),
        unit: block / 5,
        // Brightest around the Guardian, quiet behind titles and gear.
        light: (x, y) => {
          const px = x * block;
          const py = y * block;
          const side = Math.abs(px - middle) / (phone ? 190 : 300);
          const top = clamp((py - 90) / 130, 0, 1);
          return (
            (1 - 0.45 * clamp(side * side, 0, 1)) *
            (phone ? 0.74 : 0.82) *
            (0.75 + 0.25 * top)
          );
        },
      });
      element.style.width = field.cols * block + "px";
      element.style.height = field.rows * block + "px";
      const draw = prepare(element, field);
      view.current = { field, block, draw: () => draw(clock.t) };
      view.current.draw();
    }
    build();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(build);
    observer.observe(element.parentElement!);
    return () => observer.disconnect();
  }, [theme]);

  useEffect(() => {
    if (!moving) return;
    let request = 0;
    let before = performance.now();
    let pressed = false;
    let touched: { x: number; y: number } | undefined;
    let last: { x: number; y: number } | undefined;
    function tick(now: number) {
      request = requestAnimationFrame(tick);
      // Time since the last drawn frame. Allow for timer jitter, or a 60 Hz
      // screen would sometimes skip to every third refresh.
      const elapsed = now - before;
      if (elapsed < frame - 2) return;
      before = now;
      // An open dialog covers the background, so hold it still behind.
      if (document.querySelector("dialog[open]")) return;
      clock.t += Math.min(elapsed, 100) / 1000;
      view.current?.field.step();
      view.current?.draw();
    }
    const spot = (e: PointerEvent) => {
      const { block } = view.current!;
      const box = canvas.current!.getBoundingClientRect();
      return {
        x: (e.clientX - box.left) / block,
        y: (e.clientY - box.top) / block,
      };
    };
    function open(e: PointerEvent) {
      return (
        view.current &&
        e.target instanceof Element &&
        e.target.closest(".planner") &&
        !e.target.closest(busy)
      );
    }
    // The 3D view is wider than the figure. The figure only turns. The space
    // beside it belongs to the background too.
    function onFigure(e: PointerEvent) {
      const model = (e.target as Element).closest("canvas");
      if (!model) return false;
      const { left, width, height } = model.getBoundingClientRect();
      return Math.abs(e.clientX - left - width / 2) <= height * 0.2;
    }
    function press(e: PointerEvent) {
      if (onFigure(e)) return false;
      const { x, y } = spot(e);
      view.current!.field.burst(x, y, 7);
      return true;
    }
    function down(e: PointerEvent) {
      // A finger may be starting a scroll or turning the Guardian. Wait until
      // it lifts.
      touched =
        e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : undefined;
      // Control click opens a menu that hides the matching pointerup.
      if (e.button || e.ctrlKey || touched || !open(e)) return;
      pressed = press(e);
      document.documentElement.toggleAttribute("data-stretching", pressed);
    }
    function move(e: PointerEvent) {
      if (e.pointerType === "touch") return;
      if (pressed && !e.buttons) up();
      // A held button that did not start here belongs to something else, such
      // as turning the Guardian.
      if (!pressed && (e.buttons || !open(e))) {
        last = undefined;
        return;
      }
      const { field } = view.current!;
      const at = spot(e);
      const from = last ?? at;
      const dx = clamp(at.x - from.x, -60, 60);
      const dy = clamp(at.y - from.y, -60, 60);
      // Fast moves arrive as long jumps, so fill in the path between.
      const n = Math.ceil(Math.hypot(dx, dy) / 3);
      const pull = (pressed ? 1.15 : 0.5) / Math.max(1, n);
      for (let i = 1; i <= n; i++)
        field.push(
          at.x - dx * (1 - i / n),
          at.y - dy * (1 - i / n),
          dx * pull,
          dy * pull,
          pressed ? 20 : 11,
        );
      last = at;
    }
    function lift(e: PointerEvent) {
      if (
        touched &&
        Math.hypot(e.clientX - touched.x, e.clientY - touched.y) < 10 &&
        open(e)
      )
        press(e);
      up();
    }
    function up() {
      touched = undefined;
      pressed = false;
      document.documentElement.removeAttribute("data-stretching");
    }
    request = requestAnimationFrame(tick);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    return () => {
      up();
      cancelAnimationFrame(request);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
    };
    // A new theme starts with a fresh field, so drop any stretch in progress.
  }, [moving, theme]);

  return (
    <div
      className="horizon"
      aria-hidden="true"
      data-theme={theme}
      data-moving={moving}
    >
      <canvas ref={canvas} />
    </div>
  );
}
