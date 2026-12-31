"use client";

import { Check, ChevronDown } from "lucide-react";
import { markStartup } from "@/lib/planner/startup";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flat, looks, themes, type Painted, type Theme } from "./pixel-scenes";
import { createField, type PixelField } from "./pixel-field";
import { calm } from "./pixel-shaders";
import {
  bodyOf,
  borrowEngine,
  frameView,
  middleOf,
  placeOf,
  returnEngine,
  type Engine,
} from "./pixel-gl";
import { levels } from "./pixel-quality";
import { clamp, createShatter, type Shatter } from "./pixel-shatter";
import "./horizon.css";

export type { Theme };
const [starfall] = themes;
const groups = (["Destiny 2", "Deep space", "Simple"] as const).map(
  (title) => ({
    title,
    scenes: themes.filter((t) => "group" in t && t.group === title),
  }),
);

const themeKey = "d2bp:theme";
const motionKey = "d2bp:motion";
const interactiveKey = "d2bp:interactive";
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
  if (prefersLess()) return false;
  const value = read(motionKey);
  if (value === "on" || value === "off") return value === "on";
  return undefined;
}
function subscribeMotion(update: () => void) {
  const media = window.matchMedia?.(reducedMotion);
  const unsubscribe = subscribe(update);
  media?.addEventListener("change", update);
  return () => {
    unsubscribe();
    media?.removeEventListener("change", update);
  };
}
const prefersLess = () => !!window.matchMedia?.(reducedMotion).matches;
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
  const moving = chosen ?? preference ?? (theme in looks || theme in flat);
  function toggleMotion() {
    save(motionKey, moving ? "off" : "on");
    setOverride({ moving: !moving, reduced });
  }
  return { moving, toggleMotion };
}

// Whether the pointer may break the background. The picker and the background
// both read it. Reduced motion turns it off until the player turns it on here.
let session: { on: boolean; reduced: boolean } | undefined;
const listeners = new Set<() => void>();
function savedInteractive() {
  const reduced = prefersLess();
  if (session?.reduced === reduced) return session.on;
  return !reduced && read(interactiveKey) !== "off";
}
function subscribeInteractive(update: () => void) {
  function change() {
    // A choice made under one system preference does not outlive it.
    if (session?.reduced !== prefersLess()) session = undefined;
    update();
  }
  const unsubscribe = subscribeMotion(change);
  listeners.add(update);
  return () => {
    unsubscribe();
    listeners.delete(update);
  };
}
function setInteractive(on: boolean) {
  const value = on ? "on" : "off";
  const reduced = prefersLess();
  save(interactiveKey, value);
  // Storage answers for later visits and other tabs, unless it cannot.
  session =
    reduced || read(interactiveKey) !== value ? { on, reduced } : undefined;
  listeners.forEach((f) => f());
}
export const useInteractive = () =>
  useSyncExternalStore(subscribeInteractive, savedInteractive, () => true);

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
  const interactive = useInteractive();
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
        <Picture theme={id} />
        <span>
          {label}
          {id === selected && <Check size={14} aria-hidden="true" />}
        </span>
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
        <Picture theme={selected} compact /> Themes <ChevronDown size={13} />
      </button>
      {open && (
        <div
          className="theme-panel"
          id={panel}
          role="group"
          aria-label="Background themes"
          onPointerLeave={() => setPreview(undefined)}
        >
          <button
            type="button"
            role="switch"
            className="theme-switch"
            aria-checked={interactive}
            aria-labelledby={panel + "-name"}
            aria-describedby={panel + "-about"}
            onPointerEnter={() => setPreview(undefined)}
            onFocus={() => setPreview(undefined)}
            onClick={() => setInteractive(!interactive)}
          >
            <span>
              <strong id={panel + "-name"}>Interactive</strong>
              <small id={panel + "-about"}>
                Break the pixels apart where you point, click or tap.
              </small>
            </span>
            <i aria-hidden="true" />
          </button>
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

// Pictures for the picker. Each is drawn once and kept.
const thumb = { cols: 188, rows: 84 };
const thumbPlace = (theme: Painted) => looks[theme].thumb ?? [0.86, -14];
const stills = new Map<Painted, Uint8ClampedArray<ArrayBuffer>>();
// At most one is drawn per frame, so opening the picker stays quick.
const line = new Set<() => boolean>();
let pumping = 0;
function pump() {
  pumping = 0;
  for (const draw of line)
    if (draw()) {
      line.delete(draw);
      break;
    }
  if (line.size) pumping = requestAnimationFrame(pump);
}

const isPainted = (theme: Theme): theme is Painted => theme in looks;
function Picture({ theme, compact }: { theme: Theme; compact?: boolean }) {
  return isPainted(theme) ? (
    <Thumb theme={theme} compact={compact} />
  ) : (
    <canvas
      className="pixel-thumb"
      style={{ background: flat[theme] }}
      aria-hidden="true"
    />
  );
}
function Thumb({ theme, compact }: { theme: Painted; compact?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current!;
    const { cols, rows } = thumb;
    function show(pixels: Uint8ClampedArray<ArrayBuffer>) {
      element.width = cols;
      element.height = rows;
      element
        .getContext("2d")
        ?.putImageData(new ImageData(pixels, cols, rows), 0, 0);
    }
    const kept = stills.get(theme);
    if (kept) return show(kept);
    function plain() {
      const field = createField({
        scene: looks[theme].scene,
        cols: cols / 2,
        rows: rows / 2,
        focus: cols / 4,
        unit: 1.94,
        place: thumbPlace(theme),
      });
      prepare(element, field)(0);
    }
    // Opening a WebGL context and synchronously reading pixels for the
    // small toolbar icon would block the first outfit. The open picker
    // can still generate and cache the full previews.
    if (compact) return plain();
    const engine = borrowEngine();
    function draw() {
      const state = engine!.lost ? "failed" : engine!.status(theme);
      if (state === "failed") {
        plain();
        return true;
      }
      const pixels =
        state === "ready" &&
        engine!.still(
          theme,
          {
            cols,
            rows,
            pixel: 2,
            unit: 0.97,
            focus: cols * 0.5,
            place: thumbPlace(theme),
            phone: false,
            body: [0, 0, 1],
            dim: 0,
          },
          thumbTime,
        );
      if (!pixels) return false;
      engine!.quality.hold(1000);
      stills.set(theme, pixels);
      show(pixels);
      return true;
    }
    if (!engine) return plain();
    line.add(draw);
    pumping ||= requestAnimationFrame(pump);
    return () => {
      line.delete(draw);
      returnEngine();
    };
  }, [theme, compact]);
  return <canvas ref={canvas} className="pixel-thumb" aria-hidden="true" />;
}

// Controls keep the pointer to themselves. Only open areas react to a drag.
const busy =
  "button, a, input, select, textarea, label, dialog, [role], header, footer, aside, .slot, .quickbar, .theme-panel, .stage-tools, .arsenal";
const frame = 1000 / 30;
const thumbTime = 40;
// Shared by every mount, so switching Guardian does not restart the scene.
const clock = { t: 40 };
type Stage = {
  // What the pointer breaks, and how many pixels wide its chunks are.
  field: Pick<PixelField, "push" | "burst">;
  chunk: number;
  // Whether any chunk is out of place.
  awake: () => boolean;
  // Moves everything on by some milliseconds. While paused only chunks move.
  step: (elapsed: number, paused: boolean) => void;
  // False if the scene cannot be drawn.
  draw: (fades?: boolean) => boolean;
  // Whether the last frame is still being drawn.
  busy: () => boolean;
  // Milliseconds between frames. Shorter while there is more to see.
  pace: () => number;
  // The view slides a little with the pointer, from -1 to 1.
  look: (x: number, y: number) => void;
};

function paintedStage(
  element: HTMLCanvasElement,
  theme: Painted,
  width: number,
  height: number,
): Stage {
  const phone = width <= 720;
  const block = phone ? 4 : clamp(Math.round(width / 288), 5, 9);
  const middle = width * middleOf(width);
  const [bodyX, bodyY, half] = bodyOf(width, height);
  const field = createField({
    scene: looks[theme].scene,
    cols: Math.max(1, Math.ceil(width / block)),
    rows: Math.max(1, Math.ceil(height / block)),
    focus: Math.round(middle / block),
    unit: block / 5,
    place: placeOf(width),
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
    calm: (x, y) =>
      calm *
      Math.exp(
        -(((x * block - bodyX) / half / 0.45) ** 2) -
          ((y * block - bodyY) / half / 1.2) ** 2,
      ),
  });
  element.style.width = field.cols * block + "px";
  element.style.height = field.rows * block + "px";
  const paint = prepare(element, field);
  return {
    field,
    chunk: block * field.part,
    awake: () => field.awake,
    step: (_, paused) => field.step(paused ? 0 : undefined),
    draw: () => {
      paint(clock.t);
      return true;
    },
    busy: () => false,
    pace: () => frame,
    look: () => {},
  };
}

function shaderStage(
  engine: Engine,
  theme: Painted,
  width: number,
  height: number,
  moving: boolean,
  // Rebuilds the stage at another level.
  again: () => void,
): Stage {
  const { quality } = engine;
  // A still picture is drawn once, so it can always be the best one.
  const { scale: coarse, frame } = levels[moving ? quality.level : 0];
  const { quick } = levels[quality.level];
  let waiting = false;
  const view = frameView(width, height, window.devicePixelRatio || 1, coarse);
  // Chunks are whole blocks too, so they fit the picture exactly.
  const size = clamp(width / 320, 4, 8);
  const part = Math.max(1, Math.round(size / view.pixel));
  const cols = Math.ceil(view.cols / part);
  const rows = Math.ceil(view.rows / part);
  // A change of theme or pace leaves flying chunks alone.
  const fits =
    moving && kept?.cols === cols && kept.rows === rows && kept.part === part;
  const pieces = fits ? kept! : createShatter({ cols, rows, part });
  kept = pieces;
  engine.canvas.style.width = view.cols * view.pixel + "px";
  engine.canvas.style.height = view.rows * view.pixel + "px";
  const aim = [0, 0];
  const lively = () =>
    pieces.awake ||
    engine.fading ||
    Math.hypot(aim[0] - gaze[0], aim[1] - gaze[1]) > 0.02;
  return {
    field: pieces,
    chunk: part * view.pixel,
    awake: () => pieces.awake,
    step(elapsed, paused) {
      const steps = clamp(Math.round((elapsed * 60) / 1000), 1, 8);
      for (let i = 0; i < steps; i++) pieces.step();
      if (paused) return;
      const ease = 1 - 0.94 ** steps;
      gaze[0] += (aim[0] - gaze[0]) * ease;
      gaze[1] += (aim[1] - gaze[1]) * ease;
    },
    draw(fades) {
      const drawn = engine.draw(theme, view, clock.t, gaze, pieces, fades);
      waiting = drawn && !!fades;
      return drawn;
    },
    busy() {
      if (engine.busy()) return true;
      const changed =
        waiting && quality.judge(engine.cost, lively(), engine.fair);
      waiting = false;
      if (changed) again();
      return changed;
    },
    pace: () => (lively() ? quick : frame),
    look(x, y) {
      aim[0] = x;
      aim[1] = y;
    },
  };
}
// Kept between mounts for the same reason as the clock.
const gaze: [number, number] = [0, 0];
let kept: Shatter | undefined;

type HorizonProps<T> = { theme: T; moving: boolean };
export function Horizon({
  theme,
  moving,
  pending,
}: HorizonProps<Theme> & { pending?: boolean }) {
  if (pending && isPainted(theme))
    return <div className="horizon" aria-hidden="true" data-theme={theme} />;
  return isPainted(theme) ? (
    <Scenery theme={theme} moving={moving} />
  ) : (
    <div
      className="horizon"
      aria-hidden="true"
      data-theme={theme}
      data-flat
      style={{ background: flat[theme] }}
    />
  );
}
function Scenery({ theme, moving }: HorizonProps<Painted>) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<Stage>(null);
  const interactive = useInteractive();
  const live = useRef(moving);
  const remake = useRef(() => {});

  useLayoutEffect(() => {
    live.current = moving;
    // A still picture has the best quality.
    remake.current();
  }, [moving]);

  useLayoutEffect(() => {
    const box = root.current!;
    const element = canvas.current!;
    markStartup("background");
    const engine = borrowEngine();
    let request = 0;
    let width = 0;
    let height = 0;
    let density = 0;
    let painted = false;
    function build() {
      cancelAnimationFrame(request);
      const state = !engine || engine.lost ? "failed" : engine.status(theme);
      const up = engine?.canvas.parentNode === box;
      if (engine && state === "ready") {
        const moves = live.current;
        const stage = shaderStage(engine, theme, width, height, moves, build);
        if (stage.draw(moves && up)) {
          if (!up) box.append(engine.canvas);
          element.hidden = true;
          painted = false;
          view.current = stage;
          return;
        }
      }
      if (state === "wait") {
        request = requestAnimationFrame(build);
        // The last theme plays on while the next one is prepared.
        if (up) return;
      }
      if (up) engine!.canvas.remove();
      if (painted) return;
      // Something to look at until the shaders are ready, or instead of them.
      painted = true;
      element.hidden = false;
      view.current = paintedStage(element, theme, width, height);
      view.current.draw();
    }
    function measure() {
      const now = box.getBoundingClientRect();
      const ratio = window.devicePixelRatio;
      if (now.width === width && now.height === height && ratio === density)
        return;
      if (width) engine?.quality.reset();
      ({ width, height } = now);
      density = ratio;
      painted = false;
      build();
    }
    // Another screen can have other pixels without a change of size here.
    let screen: MediaQueryList | undefined;
    function rescale() {
      screen?.removeEventListener("change", rescale);
      screen = window.matchMedia?.(
        `(resolution: ${window.devicePixelRatio}dppx)`,
      );
      screen?.addEventListener("change", rescale);
      measure();
    }
    engine?.quality.hold();
    rescale();
    remake.current = build;
    const unwatch = engine?.watch(build);
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(box);
    return () => {
      remake.current = () => {};
      cancelAnimationFrame(request);
      observer?.disconnect();
      screen?.removeEventListener("change", rescale);
      unwatch?.();
      if (engine) returnEngine();
    };
  }, [theme]);

  useEffect(() => {
    // Pausing halfway through a change of theme shows the finished picture.
    if (!moving) view.current?.draw();
    if (!interactive) view.current?.look(0, 0);
    // Pieces still flying land first.
    if (!moving && !interactive && !view.current?.awake()) return;
    let request = 0;
    let sleep: ReturnType<typeof setTimeout> | undefined;
    let before = performance.now();
    let pressed = false;
    let touched: { x: number; y: number } | undefined;
    let last: { x: number; y: number } | undefined;
    function tick(now: number) {
      request = 0;
      const stage = view.current;
      // A paused picture needs frames only while some of it is flying.
      if (moving || stage?.awake()) request = requestAnimationFrame(tick);
      // Time since the last drawn frame. Allow for timer jitter, or a 60 Hz
      // screen would sometimes skip to every third refresh.
      const elapsed = now - before;
      if (!stage || stage.busy()) return;
      const pace = stage.pace();
      if (elapsed < pace - 2) {
        // At a slow pace, sleep through the refreshes in between.
        const rest = pace - elapsed - 20;
        if (request && pace > 40 && rest > 0) {
          cancelAnimationFrame(request);
          request = 0;
          sleep = setTimeout(wake, rest);
        }
        return;
      }
      before = now;
      // An open dialog covers the background, so hold it still behind.
      if (document.querySelector("dialog[open]")) return;
      if (moving) clock.t += Math.min(elapsed, 100) / 1000;
      stage.step(elapsed, !moving);
      stage.draw(moving);
    }
    function wake() {
      clearTimeout(sleep);
      sleep = undefined;
      if (request || document.hidden) return;
      // After a rest, the time before the first frame does not count.
      if (!moving) before = performance.now();
      request = requestAnimationFrame(tick);
    }
    function rest() {
      cancelAnimationFrame(request);
      request = 0;
      clearTimeout(sleep);
      sleep = undefined;
    }
    // Browsers stop frames in a hidden tab. Do not count that time.
    function seen() {
      rest();
      if (document.hidden) return;
      before = performance.now();
      if (moving || view.current?.awake())
        request = requestAnimationFrame(tick);
    }
    const spot = (e: PointerEvent) => {
      const { chunk } = view.current!;
      const box = root.current!.getBoundingClientRect();
      return {
        x: (e.clientX - box.left) / chunk - 0.5,
        y: (e.clientY - box.top) / chunk - 0.5,
      };
    };
    // Lengths in chunks. The effect keeps its size on screen.
    const reach = (px: number) =>
      (px * clamp(window.innerWidth / 1440, 0.7, 1.6)) / view.current!.chunk;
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
      // A mouse turns the figure. A tap cannot, and on a phone the figure fills
      // most of the open space.
      if (!touched && onFigure(e)) return false;
      const { x, y } = spot(e);
      view.current!.field.burst(x, y, reach(72));
      wake();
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
      document.documentElement.toggleAttribute("data-tearing", pressed);
    }
    function move(e: PointerEvent) {
      if (e.pointerType === "touch") return;
      if (moving) {
        view.current?.look(
          (e.clientX / window.innerWidth) * 2 - 1,
          (e.clientY / window.innerHeight) * 2 - 1,
        );
        wake();
      }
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
      const r = reach(pressed ? 42 : 24);
      const n = Math.ceil(Math.hypot(dx, dy) / (r * 0.6));
      for (let i = 1; i <= n; i++)
        field.push(
          at.x - dx * (1 - i / n),
          at.y - dy * (1 - i / n),
          clamp(dx / n, -r, r),
          clamp(dy / n, -r, r),
          r,
        );
      if (n) wake();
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
      document.documentElement.removeAttribute("data-tearing");
    }
    seen();
    document.addEventListener("visibilitychange", seen);
    const quiet = () => {
      rest();
      document.removeEventListener("visibilitychange", seen);
    };
    if (!interactive) return quiet;
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    return () => {
      up();
      quiet();
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
    };
    // A new theme ends any drag in progress.
  }, [moving, interactive, theme]);

  return (
    <div
      ref={root}
      className="horizon"
      aria-hidden="true"
      data-theme={theme}
      data-moving={moving}
      data-interactive={interactive}
    >
      <canvas ref={canvas} />
    </div>
  );
}
