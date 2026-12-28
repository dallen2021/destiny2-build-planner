import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  LayoutGrid,
} from "lucide-react";
import { Select } from "./parts";
import {
  armorGroups,
  groupName,
  isArmorSort,
  parseView,
  sizes,
  sorts,
  viewKey,
  weaponGroups,
  type View,
} from "./vault-view";

// Kept here when the browser blocks storage, so it still lasts for the visit.
let unsaved: string | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
function stored() {
  if (unsaved != null) return unsaved;
  try {
    return localStorage.getItem(viewKey) ?? "";
  } catch {
    return "";
  }
}
export function useView() {
  const raw = useSyncExternalStore(subscribe, stored, () => "");
  const view = useMemo(() => parseView(raw), [raw]);
  const change = useCallback((patch: Partial<View>) => {
    const next = JSON.stringify({ ...parseView(stored()), ...patch });
    try {
      localStorage.setItem(viewKey, next);
      unsaved = undefined;
    } catch {
      unsaved = next;
    }
    listeners.forEach((l) => l());
  }, []);
  return [view, change] as const;
}

type Props = { view: View; change: (patch: Partial<View>) => void };
const optionsFor = (armor: boolean) =>
  Object.entries(sorts)
    .filter(([id]) => isArmorSort(id) === armor)
    .map(([id, { name }]) => (
      <option key={id} value={id}>
        {name}
      </option>
    ));
export function SortTools({
  view: { sort, reverse },
  change,
  label,
}: Props & { label: string }) {
  // Named by where it starts, which differs between names and numbers.
  const up = !!sorts[sort].up !== reverse;
  const Arrow = up ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  return (
    <div className="sort-tools">
      <Select
        label={label}
        value={sort}
        onChange={(sort) => change({ sort, reverse: false })}
      >
        {optionsFor(false)}
        <optgroup label="Armor">{optionsFor(true)}</optgroup>
      </Select>
      <button
        className="square ghost"
        aria-pressed={reverse}
        aria-label={label + ", reversed"}
        title={reverse ? "Back to the usual direction" : "Reverse the order"}
        onClick={() => change({ reverse: !reverse })}
      >
        <Arrow size={17} aria-hidden="true" />
      </button>
    </div>
  );
}
const sizeNames = { S: "Small", M: "Medium", L: "Large" };
export function ViewMenu({ view, change, sets }: Props & { sets: boolean }) {
  const [open, show] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const leave = useEffectEvent((e: Event) => {
    if (!box.current?.contains(e.target as Node)) show(false);
  });
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => leave(e);
    document.addEventListener("pointerdown", out);
    document.addEventListener("focusin", out);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("focusin", out);
    };
  }, [open]);
  const chips = (
    title: string,
    list: readonly string[],
    now: string,
    pick: (id: string) => void,
    name = groupName,
  ) => (
    <div role="group" aria-label={title}>
      <h3>{title}</h3>
      {list.map((id) => (
        <button
          key={id}
          className="chip"
          aria-pressed={now === id}
          onClick={() => pick(id)}
        >
          {name(id)}
        </button>
      ))}
    </div>
  );
  return (
    <div
      ref={box}
      className="view-menu"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        e.stopPropagation();
        show(false);
        toggle.current?.focus();
      }}
    >
      <button
        ref={toggle}
        className="ghost"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <LayoutGrid size={16} aria-hidden="true" />
        View
      </button>
      {open && (
        <div className="view-panel" role="group" aria-label="View options">
          {chips("Group weapons by", weaponGroups, view.weapons, (weapons) =>
            change({ weapons }),
          )}
          {chips(
            "Group armor by",
            armorGroups.filter((g) => sets || g !== "set"),
            view.armor,
            (armor) => change({ armor }),
          )}
          <div role="group" aria-label="Sort by">
            <h3>Sort by</h3>
            <SortTools view={view} change={change} label="Sort by" />
          </div>
          {chips(
            "Tile size",
            sizes,
            view.size,
            (size) => change({ size: size as View["size"] }),
            (id) => sizeNames[id as View["size"]],
          )}
          <p className="quiet">Kept on this device.</p>
        </div>
      )}
    </div>
  );
}
