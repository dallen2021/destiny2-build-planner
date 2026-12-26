"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const destinations = [
  { id: "last-city", label: "The Last City" },
  { id: "europa", label: "Europa" },
  { id: "dreaming-city", label: "Dreaming City" },
  { id: "nessus", label: "Nessus" },
] as const;
const landscapes = [
  { id: "blue-hour", label: "Blue Hour" },
  { id: "red-sands", label: "Red Sands" },
  { id: "city-lights", label: "City Lights" },
  { id: "low-orbit", label: "Low Orbit" },
] as const;
const groups = [
  { title: "Destiny 2", scenes: destinations },
  { title: "Landscapes", scenes: landscapes },
];
const themes = [...destinations, ...landscapes];
export type Theme = (typeof themes)[number]["id"];

const themeKey = "d2bp:theme";
const motionKey = "d2bp:motion";
const art = (theme: Theme) => ({
  backgroundImage: "url(/planner/" + theme + ".webp)",
});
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
const savedMotion = () =>
  read(motionKey) === "on" && !window.matchMedia(reducedMotion).matches;
function subscribeMotion(update: () => void) {
  const media = window.matchMedia(reducedMotion);
  const unsubscribe = subscribe(update);
  media.addEventListener("change", update);
  return () => {
    unsubscribe();
    media.removeEventListener("change", update);
  };
}
export function useSkyMotion() {
  const preference = useSyncExternalStore(
    subscribeMotion,
    savedMotion,
    () => false,
  );
  const [override, setOverride] = useState<boolean>();
  const moving = override ?? preference;
  function toggleMotion() {
    save(motionKey, moving ? "off" : "on");
    setOverride(!moving);
  }
  return { moving, toggleMotion };
}

// A shared preview link never changes the recipient's saved background.
// Only an explicit choice in the picker is persisted.
export function useBackground(requested?: string) {
  const local = useSyncExternalStore(subscribe, savedTheme, () => undefined);
  const [choice, setChoice] = useState<Theme>();
  const [preview, setPreview] = useState<Theme>();
  const selected = choice ?? validTheme(requested) ?? local ?? "blue-hour";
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
        <span style={art(selected)} aria-hidden="true" /> Themes{" "}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div
          className="theme-panel"
          id={panel}
          role="group"
          aria-label="Background themes"
          onPointerLeave={() => setPreview(undefined)}
        >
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
              {scenes.map(({ id, label }) => (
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
                  <span style={art(id)} aria-hidden="true" />
                  {label}
                  {id === selected && <Check size={14} aria-hidden="true" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Horizon({ theme, moving }: { theme: Theme; moving: boolean }) {
  return (
    <div className="horizon" aria-hidden="true" data-theme={theme}>
      <div className="horizon-sky" style={art(theme)}>
        {moving && (
          <>
            <i />
            <i />
            <i />
            <i />
          </>
        )}
      </div>
    </div>
  );
}
