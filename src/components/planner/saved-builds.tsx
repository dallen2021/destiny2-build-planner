import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowDown,
  ArrowRight,
  Bookmark,
  CircleQuestionMark,
  Download,
  Ellipsis,
  Eye,
  FileUp,
  Search,
  Trash2,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import type { SavedBuildsProps } from "./saved-builds-props";
import type { CharacterSummary } from "@/lib/destiny/inventory";
import {
  SLOTS,
  WEAPONS,
  armorBaseline,
  armorGoalStatus,
  armorProjection,
  bonuses,
  modLabel,
  totals,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";
import { itemStates } from "@/lib/planner/gear";
import { ClassIcon, GameImage, Icon, Modal } from "./parts";
import { comparableToEquipped, listed } from "./stat-check";
import { readAbilityDraft } from "@/lib/planner/abilities/records";
import { BuildDiff } from "./optimize";
import { goalSentence, hasRanks } from "./stat-ranks";
import {
  checkBuild,
  explain,
  reasonNote,
  waiting,
  type Gear,
  type GearState,
} from "./build-check";
import {
  allEquipped,
  editedBuild,
  gearSummary,
  goalSummary,
  savedSubclass,
  splitGear,
} from "./build-signature";
import { useAbilityChunk } from "./use-abilities";
import { ImportBuilds, type ImportFile } from "./import-builds";
import { MAX_FILE, readBuilds, type BuildFile } from "./library-file";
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

// Deleting is one step away from the everyday actions. The popover is in the top
// layer, so the card doesn’t clip it. Its words stay in the page either way.
function CardMenu({
  name,
  readOnly,
  onDelete,
}: {
  name: string;
  readOnly: boolean;
  onDelete: () => void;
}) {
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const place = () => {
    const at = toggle.current!.getBoundingClientRect();
    const { style, dataset } = panel.current!;
    const below = at.top < 160;
    dataset.below = String(below);
    style.top = scrollY + (below ? at.bottom + 6 : at.top - 6) + "px";
    style.right = document.documentElement.clientWidth - at.right + "px";
  };
  useEffect(() => {
    if (!open) return;
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [open]);
  return (
    <>
      <button
        ref={toggle}
        type="button"
        className={styles.tool}
        aria-label={"More for " + name}
        title={readOnly ? "Saved builds can’t be changed" : "More"}
        data-more=""
        disabled={readOnly}
        popoverTarget={id}
      >
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className={styles.menu}
        onBeforeToggle={(e) => {
          setOpen(e.newState === "open");
          if (e.newState === "open") place();
        }}
      >
        <button
          type="button"
          disabled={readOnly}
          onClick={() => {
            // Gives focus back to the card, where the dialog returns it.
            panel.current?.hidePopover?.();
            onDelete();
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
          <span>Delete {name}</span>
        </button>
      </div>
    </>
  );
}

const noteFor = (state: GearState) =>
  (reasonNote as Partial<Record<GearState, string>>)[state];

function GearTile({ gear, lead }: { gear: Gear; lead?: boolean }) {
  const { slot, name, item, state } = gear;
  const missing = !item && state !== "empty";
  const note = noteFor(state);
  const label =
    slot.replace(" Weapons", "") +
    ": " +
    name +
    (note ? " (" + note.toLowerCase() + ")" : "") +
    (item ? " · " + itemStates(item) : "");
  return (
    <li
      className={lead ? styles.lead : styles.tile}
      data-weapon={WEAPONS.includes(slot) || undefined}
      title={label}
    >
      {item ? (
        <Icon key={item.id} item={item} small />
      ) : (
        <span className={missing ? styles.missing : styles.empty}>
          {missing && <CircleQuestionMark aria-hidden="true" />}
        </span>
      )}
      {lead && (
        <span className={styles.named} aria-hidden="true">
          <strong>{name}</strong>
          <small>{slot.replace(" Weapons", "")}</small>
        </span>
      )}
      <span className={styles.hidden}>{label}</span>
    </li>
  );
}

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
  planned,
  build,
  inventoryPartial,
  items,
  characters,
  onOpen,
  close,
}: {
  entry: LibraryEntry;
  // The subclass on the card.
  planned?: string;
  build: ReturnType<typeof checkBuild>;
  inventoryPartial?: boolean;
  items: Item[];
  characters: CharacterSummary[];
  onOpen: () => void;
  close: () => void;
}) {
  const { active, character, gear, issues, pieces, subclass, changed } = build;
  const equipped = items.filter(
    (i) => i.isEquipped && !!character && i.characterId === character.id,
  );
  // This build's own Guardian, also when the planner shows another one.
  const baseline =
    character && armorProjection(armorBaseline(character, items), pieces);
  const offset = baseline?.offset;
  const unverified = baseline
    ? armorGoalStatus(baseline, build.plan).unverifiedTargets
    : [];
  const now = offset && totals(equipped, { ...active, mods: {} }, offset);
  const then = offset && totals(pieces, active, offset);
  const swaps = pieces.filter((i) => !equipped.some((e) => e.id === i.id));
  const away = gear.filter((g) => g.state === "moved");
  const empty = gear
    .filter((g) => g.state === "empty")
    .map((g) => g.slot.replace(" Weapons", ""));
  const short = SLOTS.some((s) => !active.selected[s]);
  const inserts = pieces.reduce(
    (n, i) => n + (active.mods[i.id]?.length ?? 0),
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
  const shortSets = Object.entries(active.sets).filter(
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
        ...explain(issues),
        empty.length &&
          "This build is incomplete. Nothing saved for " +
            empty.join(", ") +
            ".",
      ].filter((s) => typeof s === "string");
  const pending = waiting(issues) && !empty.length;
  const notes = !character
    ? []
    : [
        build.partial &&
          (inventoryPartial
            ? "Bungie hasn’t sent everything yet"
            : "Some game definitions are missing") +
            ", so totals can change. Refresh to check again.",
        unverified.length &&
          "Can’t check the " +
            listed(unverified) +
            " target" +
            (unverified.length > 1 ? "s" : "") +
            " yet. Refresh to look again.",
        changed.definitions &&
          "Game definitions changed since this build was saved. Totals use the current ones.",
        changed.subclass &&
          (entry.subclass
            ? "Saved with " + entry.subclass + ". Your current subclass is "
            : "No subclass was saved with this build. Your current one is ") +
            (subclass ?? "unknown") +
            ", so totals can differ.",
      ].filter((s) => typeof s === "string");
  const abilities = readAbilityDraft(entry.draft);
  const plan = steps.length
    ? steps.join(", ") + "."
    : "You already have this gear equipped.";
  return (
    <Modal title={entry.draft.name} close={close} wide>
      <p className="quiet">
        {[character?.className ?? "Guardian not found", planned]
          .filter(Boolean)
          .join(" · ")}{" "}
        · {savedDate(entry.saved)}
      </p>
      <div className={styles.readiness}>
        {problems.length > 0 ? (
          <p className={pending ? "gold" : "negative"}>
            {!character ? "" : pending ? "Not ready yet. " : "Not ready. "}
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
      {now && then && baseline && (
        <BuildDiff
          columns={[
            ["Equipped", now],
            [short ? "Build (partial)" : "Build", then],
          ]}
          targets={active.targets}
          priorities={active.priorities}
          rows={baseline.rows}
          known={comparableToEquipped(baseline.rows, equipped, pieces)}
        />
      )}
      {now && then && (
        <p className="quiet">
          Totals use your current subclass
          {subclass ? ", " + subclass : ""}.{" "}
          {abilities.status === "none"
            ? "No planned abilities were saved with this build."
            : abilities.status === "stored"
              ? "It also has planned abilities. Open it to count their fragments."
              : "Its ability plan can’t be read by this version. Opening the build keeps it."}
        </p>
      )}
      {(hasRanks(active) || active.exoticHash !== undefined) && (
        <p className="quiet">
          {hasRanks(active) && "Optimizer order: " + goalSentence(active)}{" "}
          {active.exoticHash !== undefined &&
            "Required Exotic: " +
              (items.find((i) => i.itemHash === active.exoticHash)?.name ??
                "not in your inventory") +
              "."}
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
            ...reasonNote,
            missing: "Not found. You can choose a replacement after opening.",
            pending: "Waiting for sync. Refresh to look again.",
            mods: "Saved mods or perks aren’t available on this copy",
            postmaster: "In the Postmaster. Collect it first.",
            unusable: "This Guardian can’t equip it right now",
            empty: "Nothing saved for this slot",
            equipped: "Equipped",
            ready: "Carried",
            found: item ? held(item, characters) : "",
            moved: item ? held(item, characters) : "",
          };
          return (
            <li
              key={slot}
              data-same={
                (item && equipped.some((i) => i.id === item.id)) || undefined
              }
            >
              {item ? (
                <Icon item={item} small />
              ) : (
                <span className="tile-empty small" aria-hidden="true">
                  {state === "empty" ? "" : "?"}
                </span>
              )}
              <div>
                <small>{slot}</small>
                <strong>{name}</strong>
                <small
                  className={
                    state === "pending"
                      ? "gold"
                      : state in reasonNote
                        ? "negative"
                        : undefined
                  }
                >
                  {text[state]}
                </small>
                {item &&
                  (active.mods[item.id] ?? []).map((m) => (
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

type Card = {
  entry: LibraryEntry;
  gear: Gear[];
  exotics: Gear[];
  rest: Gear[];
  subclass: ReturnType<typeof savedSubclass>;
  character?: CharacterSummary;
};

const here = "In planner";

// What a build is, for its card. The title labels the card.
function BuildFace({
  card: { entry, gear, exotics, rest, subclass, character },
  title,
  tags,
  note,
}: {
  card: Card;
  title: string;
  tags: (string | false)[];
  note?: string;
}) {
  const late = gear.filter((g) => g.state === "pending");
  const missing = gear.filter((g) => g.state === "missing");
  // The header says when the Guardian is gone.
  const other = gear.filter(
    (g) =>
      noteFor(g.state) && !["pending", "missing", "guardian"].includes(g.state),
  );
  return (
    <>
      <div className={styles.guardian}>
        {character?.emblemBackgroundPath && (
          <Emblem
            key={character.emblemBackgroundPath}
            path={character.emblemBackgroundPath}
          />
        )}
        <span className={styles.symbol} aria-hidden="true">
          <GameImage
            path={subclass.icon}
            fallback={
              character ? (
                <ClassIcon cls={character.classType} />
              ) : (
                <CircleQuestionMark size={24} />
              )
            }
          />
        </span>
        <div className={styles.who}>
          <h3 id={title}>{entry.draft.name}</h3>
          <small>
            {[character?.className ?? "Guardian not found", subclass.name]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
      </div>

      <p className={styles.meta}>
        {[...tags, allEquipped(gear) && "Gear equipped"].map(
          (tag) =>
            tag && (
              <b key={tag} data-here={tag === here || undefined}>
                {tag}
              </b>
            ),
        )}
        {note && <span>{note}</span>}
      </p>

      {exotics.length > 0 && (
        <ul className={styles.leads} role="list" aria-label="Exotics">
          {exotics.map((g) => (
            <GearTile key={g.slot} gear={g} lead />
          ))}
        </ul>
      )}
      <ul
        className={styles.gear}
        role="list"
        aria-label={exotics.length > 0 ? "Other saved gear" : "Saved gear"}
      >
        {rest.map((g) => (
          <GearTile key={g.slot} gear={g} />
        ))}
      </ul>

      <p className={styles.summary}>
        <span>{goalSummary(entry.draft)}</span> <span>{gearSummary(gear)}</span>
      </p>

      {late.length > 0 && (
        <p className={styles.warning} data-pending="">
          <RefreshCw size={16} aria-hidden="true" />
          <span>
            <b>Waiting for sync:</b> {late.map((g) => g.name).join(", ")}
          </span>
        </p>
      )}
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
      {other.length > 0 && (
        <p className={styles.warning}>
          <TriangleAlert size={16} aria-hidden="true" />
          <span>
            <b>Needs attention:</b>{" "}
            {other
              .map((g) => g.name + " (" + noteFor(g.state)!.toLowerCase() + ")")
              .join(", ")}
          </span>
        </p>
      )}
    </>
  );
}

function BuildCard({
  card,
  active,
  edited,
  readOnly,
  onPreview,
  onOpen,
  onDelete,
  onExport,
}: {
  card: Card;
  active: boolean;
  // An unsaved build has changes to this one.
  edited: boolean;
  readOnly: boolean;
  onPreview: () => void;
  onOpen: () => void;
  onDelete: () => void;
  onExport: () => void;
}) {
  const title = useId();
  // The unsaved build is what the planner shows then.
  const open = active && !edited;
  const { id, draft } = card.entry;
  const { name } = draft;
  return (
    <li
      className={styles.card}
      data-build={id}
      data-active={open || undefined}
      aria-labelledby={title}
      tabIndex={-1}
    >
      <BuildFace
        card={card}
        title={title}
        tags={[open && here, edited && "Unsaved changes"]}
        note={savedDate(card.entry.saved)}
      />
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
        <CardMenu name={name} readOnly={readOnly} onDelete={onDelete} />
      </div>
    </li>
  );
}

function DraftCard({
  card,
  active,
  note,
  onResume,
}: {
  card: Card;
  active: boolean;
  note?: string;
  onResume: () => void;
}) {
  const title = useId();
  return (
    <li
      className={styles.card + " " + styles.draft}
      data-draft={card.entry.character}
      data-active={active || undefined}
      aria-labelledby={title}
    >
      <BuildFace
        card={card}
        title={title}
        tags={["Unsaved", active && here]}
        note={note}
      />
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.open}
          aria-label={
            "Keep editing " +
            card.entry.draft.name +
            " on your " +
            card.character?.className
          }
          onClick={onResume}
        >
          Keep editing
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

import { GameLoadouts } from "./game-loadouts";

export function SavedBuilds({
  entries,
  items,
  characters,
  partial,
  manifestMissingDefinitionCount,
  activeId,
  sample,
  readOnly,
  manifestVersion,
  onOpen,
  onDelete,
  onExport,
  onExportAll,
  onImport,
  onPlanner,
  drafts: working,
  onResume,
  activeGuardian,
}: SavedBuildsProps) {
  const drafts = onResume && working;
  // Without the library, nothing says what is in it.
  const unread = readOnly && !entries.length;
  const [query, setQuery] = useState("");
  const [previewId, setPreview] = useState("");
  const [file, setFile] = useState<ImportFile>();
  const picker = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const inGame = useRef<HTMLDetailsElement>(null);
  const deleting = useRef<{ id: string; index: number } | null>(null);
  // The build behind an open preview or "Replace your draft?" dialog.
  const previewing = useRef<{ id: string; index: number } | null>(null);

  const inventory = useMemo(
    () => ({ items, characters, partial, manifestMissingDefinitionCount }),
    [items, characters, partial, manifestMissingDefinitionCount],
  );
  // Only for planned subclasses that the inventory doesn’t have.
  const unnamed = useMemo(
    () =>
      [...entries, ...(drafts ?? []).map((d) => d.entry)].some(
        (e) => savedSubclass(e, items).unknown,
      ),
    [entries, drafts, items],
  );
  const { chunk } = useAbilityChunk(unnamed);
  const [builds, unsaved] = useMemo(() => {
    const describe = (entry: LibraryEntry) => {
      const build = checkBuild(entry, inventory, manifestVersion);
      const { character, gear } = build;
      const subclass = savedSubclass(entry, items, chunk?.subclassInfo);
      return {
        entry,
        build,
        character,
        gear,
        subclass,
        ...splitGear(gear, entry, items),
        text: searchable(
          [
            entry.draft.name,
            character?.className,
            entry.subclass,
            subclass.name,
            ...gear.filter((g) => g.state !== "empty").map((g) => g.name),
          ].join(" "),
        ),
      };
    };
    return [
      entries.map(describe),
      (drafts ?? [])
        .map((d) => {
          const edits = editedBuild(d, entries);
          return {
            ...describe(d.entry),
            edits,
            note: edits
              ? "Changes to " + edits.draft.name
              : !unread
                ? "Not in your saved builds"
                : d.build && "Started from " + d.build.draft.name,
          };
        })
        .filter((d) => d.character),
    ];
  }, [entries, drafts, unread, items, inventory, manifestVersion, chunk]);
  const terms = searchable(query).split(/\s+/).filter(Boolean);
  const preview = builds.find((b) => b.entry.id === previewId);
  const shown = builds.filter((b) => terms.every((t) => b.text.includes(t)));
  // Without builds to search, the search is gone but its text can remain.
  const left = unsaved.filter(
    (d) => !entries.length || terms.every((t) => d.text.includes(t)),
  );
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
      card?.querySelector<HTMLElement>("[data-more]:not(:disabled)") ??
      card ??
      cards[Math.min(target.index, cards.length - 1)] ??
      heading.current;
    next?.focus();
  });

  async function read(picked: File) {
    // A slow file must not come back over a newer one or a closed dialog.
    const pending: ImportFile = { name: picked.name };
    setFile(pending);
    let builds: BuildFile | string | null;
    try {
      builds =
        picked.size > MAX_FILE
          ? "This file is too large to be a build backup."
          : readBuilds(await picked.text());
    } catch {
      builds = "This file couldn’t be opened. Try choosing it again.";
    }
    builds ??=
      "This isn’t a build file, or it’s damaged. Choose a .json file exported from Saved builds.";
    const done = { ...pending, builds };
    setFile((now) => (now === pending ? done : now));
  }

  return (
    <section className={styles.library} ref={root} aria-label="Saved builds">
      <div className={styles.top}>
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {sample ? "Sample library" : "Account library"}
          </h2>
          <p>Saved on this device only. Your in-game loadouts don’t change.</p>
          {!sample && entries.length > 0 && (
            <button
              type="button"
              className={styles.jump}
              onClick={() => {
                const loadouts = inGame.current!;
                loadouts.open = true;
                loadouts.scrollIntoView?.({ block: "start" });
                loadouts
                  .querySelector("summary")!
                  .focus({ preventScroll: true });
              }}
            >
              In-game loadouts
              <ArrowDown size={14} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className={styles.files}>
          <input
            ref={picker}
            type="file"
            hidden
            accept=".json,application/json"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) void read(picked);
              // Lets the same file be chosen again.
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className={styles.preview}
            disabled={readOnly}
            onClick={() => picker.current?.click()}
          >
            <FileUp size={16} aria-hidden="true" />
            Import
          </button>
          {entries.length > 0 && (
            <button
              type="button"
              className={styles.preview}
              onClick={onExportAll}
            >
              <Download size={16} aria-hidden="true" />
              Export all
            </button>
          )}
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
              {entries.length}{" "}
              {unsaved.length > 0
                ? "saved, " + left.length + " unsaved"
                : entries.length === 1
                  ? "build"
                  : "builds"}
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

      {onResume && left.length > 0 && (
        <section className={styles.drafts} aria-label="Unsaved builds">
          <h3>Unsaved builds</h3>
          <ul className={styles.grid} role="list">
            {left.map((d) => (
              <DraftCard
                key={d.entry.character}
                card={d}
                active={d.entry.character === activeGuardian}
                note={d.note}
                onResume={() => onResume(d.entry.character)}
              />
            ))}
          </ul>
        </section>
      )}
      {onResume && left.length > 0 && (
        <h3 className={styles.saved}>Saved builds</h3>
      )}

      {shown.length > 0 ? (
        <ul className={styles.grid} role="list">
          {shown.map((card, index) => {
            const { entry } = card;
            return (
              <BuildCard
                key={entry.id}
                card={card}
                active={entry.id === activeId}
                edited={unsaved.some((d) => d.edits === entry)}
                readOnly={readOnly}
                onPreview={() => {
                  previewing.current = { id: entry.id, index };
                  setPreview(entry.id);
                }}
                onOpen={() => {
                  // Without its Guardian, a build opens no dialog to return from.
                  if (card.character)
                    previewing.current = { id: entry.id, index };
                  onOpen(entry);
                }}
                onDelete={() => {
                  deleting.current = { id: entry.id, index };
                  onDelete(entry);
                }}
                onExport={() => onExport(entry)}
              />
            );
          })}
        </ul>
      ) : entries.length > 0 ? (
        <div className={styles.blank}>
          <Search size={26} aria-hidden="true" />
          <h3>No matching {left.length > 0 && "saved "}builds</h3>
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
              : "Save a draft in the planner to keep its gear and targets here, or import builds you exported before."}
          </p>
          <button type="button" className={styles.open} onClick={onPlanner}>
            Back to planner
          </button>
        </div>
      )}
      {!sample && (
        <details className="saved-game-loadouts" ref={inGame}>
          <summary>In-game loadouts · Read only</summary>
          <GameLoadouts
            characters={characters}
            items={items}
            partial={partial}
          />
        </details>
      )}
      {file && !readOnly && (
        <ImportBuilds
          file={file}
          library={entries}
          inventory={inventory}
          version={manifestVersion}
          sample={sample}
          onChoose={() => picker.current?.click()}
          onImport={async (result, request) => {
            // Import turns off when storage fails. Focus the heading then.
            previewing.current = { id: "", index: -1 };
            await onImport(result, request);
            if (request.signal.aborted) return;
            setFile(undefined);
            setQuery("");
          }}
          close={() => setFile(undefined)}
        />
      )}
      {preview && (
        <Preview
          entry={preview.entry}
          planned={preview.subclass.name}
          build={preview.build}
          inventoryPartial={partial}
          items={items}
          characters={characters}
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
