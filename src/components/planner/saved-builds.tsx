import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Bookmark,
  CircleQuestionMark,
  Download,
  Eye,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { SavedBuildsProps } from "./saved-builds-props";
import type { CharacterSummary } from "@/lib/destiny/inventory";
import {
  SLOTS,
  adjustment,
  bonuses,
  modLabel,
  totals,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";
import { itemStates } from "@/lib/planner/gear";
import { ClassIcon, Icon, Modal } from "./parts";
import { BuildDiff } from "./optimize";
import { checkBuild, gearFor, type Gear, type GearState } from "./build-check";
import styles from "./saved-builds.module.css";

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
    (missing ? " (not found)" : "") +
    (item ? " · " + itemStates(item) : "");
  return (
    <li className={styles.tile} title={label}>
      {item ? (
        <Icon key={item.id} item={item} small />
      ) : (
        <span className={missing ? styles.missing : styles.empty}>
          {missing && <CircleQuestionMark aria-hidden="true" />}
        </span>
      )}
      <span className={styles.hidden}>{label}</span>
    </li>
  );
}

const place = (item: Item) =>
  item.location === "postmaster"
    ? "In the Postmaster. Collect it first."
    : "This Guardian can’t equip it right now";
const held = (item: Item, characters: CharacterSummary[]) => {
  const owner = characters.find((c) => c.id === item.characterId);
  return item.location === "vault"
    ? "In your vault"
    : item.location === "postmaster"
      ? "In the Postmaster"
      : (item.isEquipped ? "Equipped by " : "Held by ") +
        (owner ? "your " + owner.className : "another Guardian");
};

function Preview({
  entry,
  items,
  characters,
  character,
  manifestVersion,
  onOpen,
  close,
}: {
  entry: LibraryEntry;
  items: Item[];
  characters: CharacterSummary[];
  character?: CharacterSummary;
  manifestVersion: string;
  onOpen: () => void;
  close: () => void;
}) {
  const { draft, gear, subclass, changed, named } = checkBuild(
    entry,
    items,
    character,
    manifestVersion,
  );
  const equipped = items.filter(
    (i) => i.isEquipped && !!character && i.characterId === character.id,
  );
  const pieces = items.filter((i) => draft.selected[i.slotName] === i.id);
  const offset = character && adjustment(character, equipped);
  const now = offset && totals(equipped, { ...draft, mods: {} }, offset);
  const then = offset && totals(pieces, draft, offset);
  const swaps = pieces.filter((i) => !equipped.includes(i));
  const missing = named("missing");
  const noMods = named("mods");
  const unusable = gear.filter((g) => g.state === "unusable");
  const away = named("moved");
  const empty = gear
    .filter((g) => g.state === "empty")
    .map((g) => g.slot.replace(" Weapons", ""));
  const short = SLOTS.some((s) => !draft.selected[s]);
  const inserts = pieces.reduce(
    (n, i) => n + (draft.mods[i.id]?.length ?? 0),
    0,
  );
  const count = (n: number, noun: string) =>
    n + " " + noun + (n === 1 ? "" : "s");
  const steps = [
    swaps.length && count(swaps.length, "item") + " to equip",
    away.length && away.length + " to retrieve first",
    inserts && count(inserts, "mod or perk change"),
  ].filter(Boolean);
  const owned = new Map(bonuses(pieces).map((s) => [s.name, s.count]));
  const shortSets = Object.entries(draft.sets).filter(
    ([name, need]) => need > (owned.get(name) ?? 0),
  );
  const sets = bonuses(pieces).flatMap((s) =>
    s.perks
      .filter((p) => p.requiredCount <= s.count)
      .map((p) => s.name + " ×" + p.requiredCount + " · " + p.name),
  );
  const problems = !character
    ? ["This Guardian isn’t on the connected account."]
    : [
        missing.length && "Not found: " + missing.join(", ") + ".",
        noMods.length &&
          "Saved mods or perks aren’t available on " + noMods.join(", ") + ".",
        unusable.length &&
          "Can’t be equipped yet: " +
            unusable
              .map(
                ({ name, item }) =>
                  name +
                  (item?.location === "postmaster" ? " (in Postmaster)" : ""),
              )
              .join(", ") +
            ".",
        empty.length &&
          "This build is incomplete. Nothing saved for " +
            empty.join(", ") +
            ".",
      ].filter((s) => typeof s === "string");
  const notes = !character
    ? []
    : [
        changed.definitions &&
          "Game definitions changed since this build was saved. Totals use the current ones.",
        changed.subclass &&
          (entry.subclass
            ? "Saved with " + entry.subclass + ". Your current subclass is "
            : "No subclass was saved with this build. Your current one is ") +
            (subclass ?? "unknown") +
            ", so totals can differ.",
      ].filter((s) => typeof s === "string");
  const plan = steps.length
    ? steps.join(", ") + "."
    : "You already have this gear equipped.";
  return (
    <Modal title={entry.draft.name} close={close} wide>
      <p className="quiet">
        {[
          character?.className ?? "Guardian not found",
          (!character || !changed.subclass) && entry.subclass,
        ]
          .filter(Boolean)
          .join(" · ")}{" "}
        · {savedDate(entry.saved)}
      </p>
      <div className={styles.readiness}>
        {problems.length > 0 ? (
          <p className="negative">
            {character ? "Not ready. " : ""}
            {problems.join(" ")}
          </p>
        ) : notes.length > 0 ? (
          <p className="gold">Gear found, but check the stats first. {plan}</p>
        ) : (
          <p className="positive">
            {steps.length ? "All gear found. " : "Ready. "}
            {plan}
          </p>
        )}
        {notes.map((note) => (
          <p key={note} className="gold">
            {note}
          </p>
        ))}
      </div>
      {now && then && (
        <BuildDiff
          columns={[
            ["Equipped", now],
            [short ? "Build (partial)" : "Build", then],
          ]}
          targets={draft.targets}
        />
      )}
      {now && then && (
        <p className="quiet">
          Totals use your current subclass
          {subclass ? ", " + subclass : ""}. Saving a build does not save its
          subclass setup.
        </p>
      )}
      {sets.length > 0 && <p className="quiet">{sets.join(", ")}</p>}
      {shortSets.length > 0 && (
        <p className="negative">
          Required sets not met:{" "}
          {shortSets
            .map(([n, need]) => n + " " + (owned.get(n) ?? 0) + " of " + need)
            .join(", ")}
        </p>
      )}
      <div className="rule">
        <h3>Gear</h3>
        <span>Exact saved copies</span>
      </div>
      <ul className="piece-list" role="list">
        {gear.map(({ slot, name, item, state }) => {
          const text: Record<GearState, string> = {
            missing: "Not found. You choose a replacement after opening.",
            mods: "Saved mods or perks aren’t available on this copy",
            empty: "Nothing saved for this slot",
            unusable: item ? place(item) : "",
            equipped: "Equipped",
            ready: "Carried",
            found: item ? held(item, characters) : "",
            moved: item ? held(item, characters) : "",
          };
          return (
            <li
              key={slot}
              data-same={(item && !swaps.includes(item)) || undefined}
            >
              {item ? (
                <Icon item={item} small />
              ) : (
                <span className="tile-empty small" aria-hidden="true">
                  {state === "missing" ? "?" : ""}
                </span>
              )}
              <div>
                <small>{slot}</small>
                <strong>{name}</strong>
                <small
                  className={
                    ["missing", "mods", "unusable"].includes(state)
                      ? "negative"
                      : undefined
                  }
                >
                  {text[state]}
                </small>
                {item &&
                  entry.draft.mods[item.id]?.length > 0 &&
                  (draft.mods[item.id] ?? []).map((m) => (
                    <small className="ice" key={m.index}>
                      Insert {modLabel(item, m)}
                    </small>
                  ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="buttons sticky">
        <button type="button" className="ghost" onClick={close}>
          Close
        </button>
        <button
          type="button"
          className="primary"
          disabled={!character}
          onClick={onOpen}
        >
          Open in planner
        </button>
      </div>
    </Modal>
  );
}

function BuildCard({
  entry,
  gear,
  character,
  active,
  readOnly,
  onPreview,
  onOpen,
  onDelete,
  onExport,
}: {
  entry: LibraryEntry;
  gear: Gear[];
  character?: CharacterSummary;
  active: boolean;
  readOnly: boolean;
  onPreview: () => void;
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
          className={styles.preview}
          aria-label={"Preview " + name}
          onClick={onPreview}
        >
          <Eye size={16} aria-hidden="true" />
          Preview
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
  manifestVersion,
  onOpen,
  onDelete,
  onExport,
  onPlanner,
}: SavedBuildsProps) {
  const [query, setQuery] = useState("");
  const [previewId, setPreview] = useState("");
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const deleting = useRef<{ id: string; index: number } | null>(null);
  // The build behind an open preview or "Replace your draft?" dialog.
  const previewing = useRef<{ id: string; index: number } | null>(null);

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
  const preview = builds.find((b) => b.entry.id === previewId);
  const shown = builds.filter((b) => terms.every((t) => b.text.includes(t)));
  const previewIndex = shown.findIndex((b) => b.entry.id === previewId);
  // Another tab can delete the build behind an open preview.
  if (previewId && !preview) setPreview("");

  // The confirmation dialog belongs to the parent. When it closes, or the build
  // in a preview is gone, focus can fall back to the page. Return it to the card
  // or its nearest neighbor.
  useEffect(() => {
    const target = deleting.current ?? previewing.current;
    if (!target || document.querySelector("dialog")) return;
    deleting.current = null;
    previewing.current = null;
    // A button that was just disabled can still be the active element.
    const active = document.activeElement;
    if (active !== document.body && !active?.matches(":disabled")) return;
    const cards = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-build]") ?? [],
    );
    const card = cards.find((c) => c.dataset.build === target.id);
    const next =
      card?.querySelector<HTMLElement>("[data-delete]:not(:disabled)") ??
      card ??
      cards[Math.min(target.index, cards.length - 1)] ??
      heading.current;
    next?.focus();
  });

  return (
    <section className={styles.library} ref={root} aria-label="Saved builds">
      <div className={styles.top}>
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {sample ? "Sample library" : "Account library"}
          </h2>
          <p>Saved on this device only. Your in-game loadouts don’t change.</p>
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
              onPreview={() => {
                previewing.current = { id: entry.id, index };
                setPreview(entry.id);
              }}
              onOpen={() => {
                // Without its Guardian, a build opens no dialog to return from.
                if (character) previewing.current = { id: entry.id, index };
                onOpen(entry);
              }}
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
      {preview && (
        <Preview
          entry={preview.entry}
          items={items}
          characters={characters}
          manifestVersion={manifestVersion}
          character={preview.character}
          onOpen={() => {
            previewing.current = { id: previewId, index: previewIndex };
            setPreview("");
            onOpen(preview.entry);
          }}
          close={() => setPreview("")}
        />
      )}
    </section>
  );
}
