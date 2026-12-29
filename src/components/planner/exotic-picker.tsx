import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { armorPool } from "@/lib/planner/armor-pool";
import { SLOTS } from "@/lib/planner/model";
import { GameImage, useEscape } from "./parts";

export type ExoticChoice = ReturnType<typeof armorPool>["exotics"][number];
export const ownedText = ({ owned, collections }: ExoticChoice) =>
  [
    owned && owned + (owned === 1 ? " copy" : " copies"),
    collections && "In Collections",
  ]
    .filter(Boolean)
    .join(" · ");
const plain = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'");

export function Face({
  icon,
  rarity,
}: {
  icon: string | null;
  rarity?: string | null;
}) {
  return (
    <span className="tile-icon small" data-rarity={rarity?.toLowerCase()}>
      <GameImage path={icon} className="tile-face" lazy />
    </span>
  );
}

export function ExoticPicker({
  exotics,
  value,
  onChange,
}: {
  exotics: ExoticChoice[];
  value?: number;
  onChange: (hash?: number) => void;
}) {
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const toggle = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const list = useId();
  // It opens below its button, which can be near the foot of a short dialog.
  useEffect(() => {
    if (open) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  useEscape(open, () => {
    // Only what goes away has to hand its focus on.
    if (box.current?.contains(document.activeElement)) toggle.current?.focus();
    show(false);
  });
  // It covers the fields below, so it closes once the player moves on to those.
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (!section.current?.contains(e.target as Node)) show(false);
    };
    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, [open]);
  const chosen = exotics.find((e) => e.itemHash === value);
  const missing = value !== undefined && !chosen;
  const found = exotics
    .filter((e) => plain(e.name + " " + e.slotName).includes(plain(query)))
    .sort(
      (a, b) =>
        SLOTS.indexOf(a.slotName) - SLOTS.indexOf(b.slotName) ||
        a.name.localeCompare(b.name),
    );
  function pick(hash?: number) {
    onChange(hash);
    show(false);
    search("");
    toggle.current?.focus();
  }
  return (
    <section
      ref={section}
      onBlur={(e) => {
        // Tab leaves through the list, or goes up from the button, where the list
        // hides nothing. Nothing gets the focus when the whole window loses it.
        if (
          e.target !== toggle.current &&
          e.relatedTarget &&
          !e.currentTarget.contains(e.relatedTarget)
        )
          show(false);
      }}
      className="exotic-pick"
      aria-label="Required Exotic"
      data-chosen={value !== undefined || undefined}
    >
      <h4 aria-hidden="true">Required Exotic</h4>
      <div className="exotic-now" data-missing={missing || undefined}>
        <button
          ref={toggle}
          type="button"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          onClick={() => show(!open)}
        >
          {chosen ? (
            <Face icon={chosen.icon} rarity="exotic" />
          ) : (
            <span className="tile-empty small" aria-hidden="true">
              {missing ? "?" : ""}
            </span>
          )}
          <span>
            <strong data-exotic={chosen ? true : undefined}>
              {chosen?.name ??
                (missing ? "Exotic not found" : "No requirement")}
            </strong>
            <small>
              {chosen
                ? chosen.slotName + " · " + ownedText(chosen)
                : missing
                  ? "No copy this Guardian can use. Item " + value
                  : exotics.length
                    ? "Results can use any Exotic, or none"
                    : "No Exotic armor found for this Guardian"}
            </small>
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
        {value !== undefined && (
          <button
            type="button"
            className="subtle square"
            aria-label="Clear required Exotic"
            title="Clear required Exotic"
            onClick={() => pick()}
          >
            <X size={17} />
          </button>
        )}
      </div>
      {open && (
        <div id={list} className="exotic-list" ref={box}>
          {exotics.length > 8 && (
            <label className="finder">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search Exotic armor"
                placeholder="Search Exotics"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          )}
          <p className="quiet">Any copy you own of the one you pick counts.</p>
          <ul role="list">
            {!query && (
              <li>
                <button
                  type="button"
                  aria-pressed={value === undefined}
                  onClick={() => pick()}
                >
                  <span className="tile-empty small" aria-hidden="true" />
                  <span>
                    <strong>No requirement</strong>
                    <small>Any Exotic, or none</small>
                  </span>
                </button>
              </li>
            )}
            {found.map((e) => (
              <li key={e.itemHash}>
                <button
                  type="button"
                  aria-pressed={e.itemHash === value}
                  onClick={() => pick(e.itemHash)}
                >
                  <Face icon={e.icon} rarity="exotic" />
                  <span>
                    <strong>{e.name}</strong>
                    <small>
                      {e.slotName} · {ownedText(e)}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!found.length && (
            <p className="quiet" role="status">
              No Exotic here matches “{query}”.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
