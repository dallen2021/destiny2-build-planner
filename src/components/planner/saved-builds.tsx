import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Bookmark,
  CircleQuestionMark,
  Download,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { CharacterSummary } from "@/lib/destiny/inventory";
import {
  SLOTS,
  WEAPONS,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";
import { ClassIcon, Icon } from "./parts";
import styles from "./saved-builds.module.css";

// Matches SavedBuildsProps in saved-builds-props.ts. Import that type instead
// once the file is on this branch.
type SavedBuildsProps = {
  entries: LibraryEntry[];
  items: Item[];
  characters: CharacterSummary[];
  activeId: string;
  sample: boolean;
  readOnly: boolean;
  onOpen: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
  onExport: (entry: LibraryEntry) => void;
  onPlanner: () => void;
};

type Gear = { slot: string; name: string; item?: Item; missing: boolean };

// Preview only. Opening a build still runs the full restore and validation.
function gearFor(entry: LibraryEntry, items: Map<string, Item>): Gear[] {
  return [...WEAPONS, ...SLOTS].map((slot) => {
    const id = entry.draft.selected[slot];
    if (!id) return { slot, name: "Empty", missing: false };
    const found = items.get(id);
    const item =
      found?.itemHash === entry.hashes[id] && found.slotName === slot
        ? found
        : undefined;
    return {
      slot,
      item,
      name: item?.name ?? entry.names[id] ?? "Unknown item",
      missing: !item,
    };
  });
}

// Phones type curly apostrophes; item names use straight ones.
function searchable(text: string) {
  return text.toLowerCase().replace(/[‘’]/g, "'");
}

function savedDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Save date unknown"
    : "Saved " + date.toLocaleDateString([], { dateStyle: "medium" });
}

function Emblem({ path }: { path: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Image
      unoptimized
      className={styles.emblem}
      width={474}
      height={96}
      alt=""
      src={"https://www.bungie.net" + path}
      onError={() => setFailed(true)}
    />
  );
}

function GearTile({ gear }: { gear: Gear }) {
  const { slot, name, item, missing } = gear;
  const label =
    slot.replace(" Weapons", "") +
    ": " +
    name +
    (missing ? " (not found)" : "");
  return (
    <li className={styles.tile} title={label}>
      {item ? (
        <Icon key={item.id} item={item} />
      ) : (
        <span className={missing ? styles.missing : styles.empty}>
          {missing && <CircleQuestionMark aria-hidden="true" />}
        </span>
      )}
      <span className={styles.hidden}>{label}</span>
    </li>
  );
}

function BuildCard({
  entry,
  gear,
  character,
  active,
  readOnly,
  onOpen,
  onDelete,
  onExport,
}: {
  entry: LibraryEntry;
  gear: Gear[];
  character?: CharacterSummary;
  active: boolean;
  readOnly: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onExport: () => void;
}) {
  const title = useId();
  const name = entry.draft.name;
  const missing = gear.filter((g) => g.missing);
  return (
    <li
      className={styles.card}
      data-build={entry.id}
      data-active={active || undefined}
      aria-labelledby={title}
      tabIndex={-1}
    >
      <div className={styles.guardian}>
        {character?.emblemBackgroundPath && (
          <Emblem
            key={character.emblemBackgroundPath}
            path={character.emblemBackgroundPath}
          />
        )}
        <span className={styles.crest}>
          {character ? (
            <ClassIcon cls={character.classType} />
          ) : (
            <CircleQuestionMark size={22} aria-hidden="true" />
          )}
        </span>
        <span className={styles.who}>
          <b>{character?.className ?? "Guardian not found"}</b>
          {entry.subclass && <small>{entry.subclass}</small>}
        </span>
        {active && <span className={styles.badge}>In planner</span>}
      </div>

      <div className={styles.heading}>
        <h3 id={title}>{name}</h3>
        <small>{savedDate(entry.saved)}</small>
      </div>

      <ul className={styles.gear} role="list" aria-label="Saved gear">
        {gear.map((g) => (
          <GearTile key={g.slot} gear={g} />
        ))}
      </ul>

      {missing.length > 0 && (
        <p className={styles.warning}>
          <TriangleAlert size={16} aria-hidden="true" />
          <span>
            <b>
              {missing.length} {missing.length === 1 ? "item" : "items"} not
              found:
            </b>{" "}
            {missing.map((g) => g.name).join(", ")}
          </span>
        </p>
      )}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.open}
          aria-label={"Open " + name}
          onClick={onOpen}
        >
          Open
          <ArrowRight size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.tool}
          aria-label={"Export " + name}
          title="Export build"
          onClick={onExport}
        >
          <Download size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.tool}
          aria-label={"Delete " + name}
          title={readOnly ? "Saved builds can’t be changed" : "Delete build"}
          data-delete=""
          disabled={readOnly}
          onClick={onDelete}
        >
          <Trash2 size={17} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

export function SavedBuilds({
  entries,
  items,
  characters,
  activeId,
  sample,
  readOnly,
  onOpen,
  onDelete,
  onExport,
  onPlanner,
}: SavedBuildsProps) {
  const [query, setQuery] = useState("");
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const deleting = useRef<{ id: string; index: number } | null>(null);

  const builds = useMemo(() => {
    const byId = new Map(items.map((i) => [i.id, i]));
    return entries.map((entry) => {
      const character = characters.find((c) => c.id === entry.character);
      const gear = gearFor(entry, byId);
      return {
        entry,
        character,
        gear,
        text: searchable(
          [
            entry.draft.name,
            character?.className,
            entry.subclass,
            ...gear.filter((g) => g.item || g.missing).map((g) => g.name),
          ].join(" "),
        ),
      };
    });
  }, [entries, items, characters]);
  const terms = searchable(query).split(/\s+/).filter(Boolean);
  const shown = builds.filter((b) => terms.every((t) => b.text.includes(t)));

  // The confirmation dialog belongs to the parent. When it closes, focus can
  // fall back to the page, so return it to the card or its nearest neighbor.
  useEffect(() => {
    const target = deleting.current;
    if (!target || document.querySelector("dialog")) return;
    deleting.current = null;
    if (document.activeElement !== document.body) return;
    const cards = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-build]") ?? [],
    );
    const card = cards.find((c) => c.dataset.build === target.id);
    const next =
      card?.querySelector<HTMLElement>("[data-delete]") ??
      cards[Math.min(target.index, cards.length - 1)] ??
      heading.current;
    next?.focus();
  });

  return (
    <section className={styles.library} ref={root} aria-label="Saved builds">
      <div className={styles.top}>
        <div>
          <h2 ref={heading} tabIndex={-1}>
            Saved builds
          </h2>
          <p>
            {sample ? "Sample library" : "Account library"} · Saved on this
            device
          </p>
        </div>
        {entries.length > 0 && (
          <div className={styles.find}>
            <label className={styles.search}>
              <Search size={16} aria-hidden="true" />
              <input
                ref={search}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search builds, Guardians, gear…"
                aria-label="Search saved builds"
              />
            </label>
            <span className={styles.count} role="status">
              {terms.length > 0 && shown.length + " of "}
              {entries.length} {entries.length === 1 ? "build" : "builds"}
            </span>
          </div>
        )}
      </div>

      {readOnly && entries.length > 0 && (
        <p className={styles.note}>
          Saved builds can’t be changed right now. You can still open and export
          them.
        </p>
      )}

      {shown.length > 0 ? (
        <ul className={styles.grid} role="list">
          {shown.map(({ entry, character, gear }, index) => (
            <BuildCard
              key={entry.id}
              entry={entry}
              gear={gear}
              character={character}
              active={entry.id === activeId}
              readOnly={readOnly}
              onOpen={() => onOpen(entry)}
              onDelete={() => {
                deleting.current = { id: entry.id, index };
                onDelete(entry);
              }}
              onExport={() => onExport(entry)}
            />
          ))}
        </ul>
      ) : entries.length > 0 ? (
        <div className={styles.blank}>
          <Search size={26} aria-hidden="true" />
          <h3>No matching builds</h3>
          <p>Try a build name, Guardian class or piece of gear.</p>
          <button
            type="button"
            className={styles.open}
            onClick={() => {
              setQuery("");
              search.current?.focus();
            }}
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className={styles.blank}>
          <Bookmark size={26} aria-hidden="true" />
          <h3>
            {readOnly ? "Saved builds are unavailable" : "No saved builds yet"}
          </h3>
          <p>
            {readOnly
              ? "This device’s library can’t be read or changed right now. You can keep planning without saving."
              : "Save a draft in the planner to keep its gear and targets here."}
          </p>
          <button type="button" className={styles.open} onClick={onPlanner}>
            Back to planner
          </button>
        </div>
      )}
    </section>
  );
}
