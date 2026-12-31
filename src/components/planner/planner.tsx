"use client";

import Image from "next/image";
import { markStartup } from "@/lib/planner/startup";
import { Stage3D } from "./stage3d";
import {
  MoreMenu,
  QuickStats,
  SlotGlyph,
  SlotGlyphFilter,
} from "./planner-view";
import { GlyphFilter } from "./type-icon";
import { Themes, useBackground } from "./horizon";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  Archive,
  BookOpen,
  Bookmark,
  Check,
  ChevronRight,
  CircleAlert,
  Copy,
  Grid2X2,
  Layers,
  Link2,
  LogOut,
  Pencil,
  RefreshCw,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Undo2,
} from "lucide-react";
import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import {
  inventoryHeaders,
  reconcileInventory,
  type InventorySync,
} from "@/lib/destiny/reconcile-inventory";
import { powerReports } from "@/lib/destiny/power";
import { sameSearch } from "@/lib/planner/solver-input";
import type { DestinyMembership } from "@/lib/session/session";
import { useItemTags } from "../destiny/use-item-tags";
import { SAMPLE } from "@/lib/planner/sample";
import {
  armorBaseline,
  armorGoalStatus,
  armorProjection,
  baseDraft,
  bonuses,
  deficits,
  modLabel,
  SLOTS,
  STATS,
  swapIssue,
  totals,
  WEAPONS,
  type Draft,
  type Item,
  type LibraryEntry,
  type Mod,
} from "@/lib/planner/model";
import {
  checkBuildSave,
  loadLibrary,
  reconcileBuild,
  sameDraft,
  snapshot,
} from "@/lib/planner/library";
import type { Request, Match } from "@/lib/planner/search";
import {
  GameImage,
  Icon,
  Modal,
  ClassIcon,
  PowerIcon,
  GearSlot,
  StatBar,
  Subclass,
} from "./parts";
import { Inventory, defaults, type Browse } from "./inventory";
import { Board, tileKeys } from "./board";
import { ItemPopup, MoveNote, useSheet } from "./item-popup";
import {
  canPair,
  champion,
  ChampionIcon,
  isGear,
  TagMark,
  tagOrder,
  Tier,
  totalPower,
} from "./marks";
import { newer, useMoves, useWait, type Moves } from "./moves";
import { Inspector } from "./inspection";
import {
  CheckAgain,
  comparable,
  comparableToEquipped,
  estimateNote,
  namedStats,
  provenTargets,
  StatEvidence,
  unproven,
} from "./stat-check";
import { SavedBuilds } from "./saved-builds";
import { libraryFile } from "./library-file";
import { useAbilityChunk } from "./use-abilities";
import { useDraftCopies, useVaultDrafts, type Trouble } from "./draft-copies";
import { workingId, type Working } from "./draft-record";
import {
  attach,
  attached,
  sameAbilities,
  undo as undoAbilities,
  type Abilities,
  type AbilityPlans,
  type AbilityTab,
} from "./ability-state";
import {
  abilitySearchStatus,
  type AbilitySource,
} from "@/lib/planner/abilities/search-status";
import { readAbilityDraft } from "@/lib/planner/abilities/records";
import { CollectionsPart, useCollections } from "./collections";
import { goalSentence, hasRanks } from "./stat-ranks";
import { Database } from "./database";
import { readLocal } from "@/lib/planner/storage";
import {
  changedBuilds,
  LibraryNotSynced,
  writeLibrary,
  type LibraryChange,
} from "@/lib/planner/library-write";
import { order } from "@/lib/planner/gear";
import { BuildDiff, Goals, Results, type FormView } from "./optimize";
import {
  applyMatch,
  detach,
  outstanding,
  place,
  unsaved,
  undoStep,
  withSearchGoals,
  type Step,
} from "./draft-changes";
import {
  activeSubclass,
  drift,
  explain,
  newSource,
  prune,
  reasonNote,
  remember,
  saveBlocks,
  waiting,
} from "./build-check";
import "./theme.css";
import "./shell.css";
import "./guardian.css";
import "./gear.css";
import "./board.css";
import "./inspect.css";
import "./build.css";
import "./goals.css";

type Account = {
  signedIn: boolean;
  auth?: string;
  view?: string;
  theme?: string;
  membership?: string;
  accounts: DestinyMembership[];
};
type Data = Pick<
  DestinyInventoryApiPayload,
  | "items"
  | "characters"
  | "membershipId"
  | "membershipType"
  | "manifestVersion"
  | "manifestMissingDefinitionCount"
  | "partial"
  | "loadoutItems"
  | "fetchedAt"
  | "itemActions"
  | "mintedAt"
  | "itemSpace"
> &
  // The sample has none.
  Partial<Pick<DestinyInventoryApiPayload, "currencies" | "vaultSummary">> & {
    snapshot?: "older" | "repeated";
    checkedAt?: string;
  };
const authErrors: Record<string, string> = {
  config:
    "Bungie sign-in isn’t configured for this address. You can still plan with the sample.",
  state:
    "Sign-in expired or returned to another address. Start a new connection from this page.",
  denied: "Bungie sign-in was canceled. No changes were made.",
  exchange: "Bungie couldn’t finish sign-in. Please reconnect.",
  membership: "No Destiny profile was found for this Bungie account.",
};

// Why the unsaved build won’t be there on the next visit.
function copyTrouble({ kind, other, revised, latest }: Trouble, mine: Draft) {
  if (kind === "changed") {
    const theirs = latest?.entry.draft;
    const message = revised
      ? "Another tab changed the unsaved build again. Nothing was replaced. Review the latest change before choosing again."
      : "Another tab changed the unsaved build for this Guardian. Yours is still here, but not kept for your next visit.";
    if (!theirs)
      return (
        message +
        (other === "unreadable"
          ? " The stored copy can’t be read."
          : " The other tab removed its copy.")
      );
    const differences = STATS.flatMap((name, i) =>
      mine.targets[i] === theirs.targets[i]
        ? []
        : [
            name +
              " minimum " +
              (mine.targets[i] || "None") +
              " here, " +
              (theirs.targets[i] || "None") +
              " there",
          ],
    );
    const slots = [...WEAPONS, ...SLOTS].filter(
      (slot) => mine.selected[slot] !== theirs.selected[slot],
    );
    if (slots.length) differences.push("Different gear in " + slots.join(", "));
    if (mine.name !== theirs.name)
      differences.push("Other build “" + theirs.name + "”");
    if (JSON.stringify(mine.abilities) !== JSON.stringify(theirs.abilities))
      differences.push("Different ability plans");
    if (JSON.stringify(mine.mods) !== JSON.stringify(theirs.mods))
      differences.push("Different socket choices");
    return (
      message + (differences.length ? " " + differences.join(". ") + "." : "")
    );
  }
  if (kind === "unreadable")
    return "An older unsaved build on this device can’t be read, so this one isn’t kept for your next visit.";
  return [
    kind === "full"
      ? "This browser’s storage is full, so your unsaved build isn’t kept for your next visit."
      : kind === "invalid"
        ? "This build can’t be stored, so it isn’t kept for your next visit."
        : "This browser’s storage isn’t available, so your unsaved build isn’t kept for your next visit.",
    other === "changed" && "The other tab’s build is still stored.",
    other === "unreadable" && "The older build is still stored.",
    kind === "full" && "Delete a saved build to make room.",
  ]
    .filter(Boolean)
    .join(" ");
}

// A Guardian’s draft, and the saved build it edits.
type Work = {
  draft: Draft;
  id: string;
  history: Step[];
  source: LibraryEntry;
  // Left with only the equipped gear. A later sync can change that gear, which
  // must not make this look like the player's own work.
  clean?: boolean;
};

export function Planner(account: Account) {
  const [live, setLive] = useState<Data>();
  const planner = useRef<HTMLDivElement>(null);
  const restoreRefresh = useRef(false);
  const [announcement, announce] = useState("");
  // The inventory on screen. A move is checked against this same one.
  const accepted = useRef<InventorySync>(undefined);
  const [membership, setMembership] = useState(account.membership);
  const [busy, setBusy] = useState(!!account.membership);
  const [error, setError] = useState(
    account.auth ? authErrors[account.auth] : "",
  );
  const [stale, setStale] = useState(false);
  // Kept here so that they outlast a view, a Guardian and a sync.
  const [abilities, planAbilities] = useState<AbilityPlans>({});
  const calm = useWait();
  const { left, hold } = calm;
  const reload = useCallback(async (): Promise<Data | undefined> => {
    if (!membership) return;
    if (left()) {
      setError(
        "Bungie is busy. Retry in " + Math.ceil(left() / 1000) + " seconds.",
      );
      return;
    }
    setBusy(true);
    setError("");
    announce("");
    try {
      // A concurrent refresh may finish first. Resolve page references against
      // the snapshot whose keys went out with this exact request.
      const previous =
        accepted.current?.data.membershipId === membership
          ? accepted.current
          : undefined;
      markStartup("inventory-request");
      const res = await fetch(
        "/api/destiny/inventory?membership=" + encodeURIComponent(membership),
        { cache: "no-store", headers: inventoryHeaders(previous) },
      );
      if (res.status === 429)
        hold(1000 * (Number(res.headers.get("Retry-After")) || 30));
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Inventory unavailable");
      const received = reconcileInventory(payload, previous);
      const json = received.data;
      if (!json.characters.length)
        throw new Error("No Guardians found on this account.");
      // Bungie can answer with an older copy than the one on screen. Whether
      // moves are allowed comes from our own server, so that part is new.
      const last = accepted.current;
      const same =
        last &&
        last.data.membershipId === json.membershipId &&
        last.data.membershipType === json.membershipType;
      const older = same && newer(last.data.mintedAt, json.mintedAt);
      const repeated =
        same &&
        last.data.mintedAt &&
        json.mintedAt &&
        !older &&
        !newer(json.mintedAt, last.data.mintedAt);
      const next = older
        ? { ...last, data: { ...last.data, itemActions: json.itemActions } }
        : received;
      // Reference keys belong to the accepted gear. Freshness labels are
      // local to this view and never enter the page reuse protocol.
      accepted.current = next;
      markStartup("inventory-accepted");
      setLive(
        older || repeated
          ? {
              ...next.data,
              snapshot: older ? "older" : "repeated",
              checkedAt: json.fetchedAt,
            }
          : next.data,
      );
      setStale(false);
      if (restoreRefresh.current) announce("Inventory refresh complete.");
      return next.data;
    } catch (e) {
      setStale(true);
      setError(
        e instanceof Error ? e.message : "Could not refresh your inventory.",
      );
    } finally {
      setBusy(false);
    }
  }, [membership, left, hold]);
  useEffect(() => {
    markStartup("hydrated");
    if (!membership) return;
    const id = setTimeout(() => void reload(), 0);
    return () => clearTimeout(id);
  }, [membership, reload]);
  useEffect(() => {
    if (busy) return;
    markStartup("controls");
    if (!restoreRefresh.current) return;
    restoreRefresh.current = false;
    if (document.activeElement === document.body)
      planner.current
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Refresh inventory"]',
        )
        ?.focus({ preventScroll: true });
  }, [busy, live, error]);
  const moves = useMoves(live, reload, calm, busy);
  const moving = /^(sending|checking)$/.test(moves.move?.state ?? "");

  return (
    <div className="planner" ref={planner}>
      <span className="sr-only" role="status">
        {announcement}
      </span>
      {account.signedIn && !membership && (
        <div className="notice choose-profile">
          <span>Choose a linked profile</span>
          {account.accounts.map((a) => (
            <button
              className="ghost"
              key={a.membershipId}
              onClick={() => setMembership(a.membershipId)}
            >
              <span className="clip">{a.displayName ?? "Destiny profile"}</span>
              <small>Platform {a.membershipType}</small>
            </button>
          ))}
        </div>
      )}
      {error && (
        <div className="notice" role="alert">
          <CircleAlert size={17} aria-hidden="true" />
          <span>
            {live ? "Showing your last sync. " : ""}
            {error}
          </span>
          <a href="/api/auth/login">Reconnect</a>
          <button onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      {busy && !live ? (
        <div className="loading-plan" role="status">
          <RefreshCw className="spinning" aria-hidden="true" />
          Loading your Guardians and gear…
        </div>
      ) : (
        <Workbench
          key={live?.membershipId ?? "sample"}
          signedIn={account.signedIn}
          player={
            live &&
            account.accounts.find((a) => a.membershipId === live.membershipId)
              ?.displayName
          }
          stale={stale}
          data={live ?? SAMPLE}
          initial={account.view}
          theme={account.theme}
          sample={!live}
          busy={busy || moving}
          reload={
            moves.move?.state === "unsure"
              ? moves.again
              : (keyboard) => {
                  restoreRefresh.current = keyboard === true && !left();
                  void reload();
                }
          }
          moves={moves}
          abilities={abilities}
          planAbilities={planAbilities}
        />
      )}
    </div>
  );
}

const views = [
  ["planner", "Planner"],
  ["inventory", "Inventory"],
  ["catalog", "Database"],
  ["library", "Saved builds"],
  ["vault-clean", "Vault Clean"],
];
const viewIcons = [Grid2X2, Layers, BookOpen, Bookmark, Archive];
type Props = {
  data: Data;
  sample: boolean;
  busy: boolean;
  reload: (keyboard?: boolean) => void;
  moves: Moves;
  initial?: string;
  theme?: string;
  signedIn: boolean;
  player?: string;
  stale: boolean;
  abilities: AbilityPlans;
  planAbilities: Dispatch<SetStateAction<AbilityPlans>>;
};
type Panel =
  | "goals"
  | "results"
  | "save"
  | "rename"
  | "inspect"
  | "compare"
  | "subclass"
  | "sets"
  | "reset"
  | "delete"
  | "replace"
  | null;

// Already says what to do, so the general notice is left out after it.

// guardian.css puts the stats bar above the gear at this width. The markup
// follows, so Tab moves down the page.
const phoneWidth = "(max-width: 720px)";
function usePhone() {
  return useSyncExternalStore(
    (update) => {
      const media = window.matchMedia(phoneWidth);
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    },
    () => window.matchMedia(phoneWidth).matches,
    () => false,
  );
}

function Workbench({
  data,
  sample,
  busy,
  reload,
  moves,
  initial,
  signedIn,
  theme,
  player,
  stale,
  abilities,
  planAbilities,
}: Props) {
  const background = useBackground(theme);
  // The stage remounts on Guardian switches. Only delay the very first sky.
  const [firstOutfit, setFirstOutfit] = useState(true);
  const showSky = useCallback(() => setFirstOutfit(false), []);
  const phone = usePhone();
  const { items, characters } = data;
  const [hero, selectHero] = useState(characters[0].id);
  const character = characters.find((c) => c.id === hero) ?? characters[0];
  const equipped = useMemo(
    () => items.filter((i) => i.isEquipped && i.characterId === character.id),
    [items, character],
  );
  const baseline = useMemo(
    () => baseDraft(items, character, sample),
    [items, character, sample],
  );
  const [stored, replace] = useState(baseline);
  const [openId, open] = useState("");
  // The build this draft came from. It identifies the exact copies, also after
  // the draft stops updating that build.
  const [source, follow] = useState(() =>
    remember(newSource(hero, baseline), baseline, items),
  );
  const result = useMemo(
    () => reconcileBuild(source, data, stored),
    [source, data, stored],
  );
  // Edits start from the plan. The draft is the plan as shown.
  const { plan, gear: checked, issues } = result;
  const draft = useMemo(() => outstanding(result, items), [result, items]);
  const [history, setHistory] = useState<Step[]>([]);
  // A new draft follows two changes in game. Another subclass renames it if it
  // still has the default name, and gear that a first partial sync left out
  // fills its empty slots until the user edits it.
  const [began, begin] = useState(baseline);
  if (began !== baseline) {
    begin(baseline);
    if (!openId) {
      const next = {
        ...stored,
        name: stored.name === began.name ? baseline.name : stored.name,
        // A saved build keeps its empty slots, also once it is detached.
        selected:
          history.length || source.id
            ? stored.selected
            : { ...baseline.selected, ...stored.selected },
      };
      replace(next);
      follow(remember(source, next, items, stored));
    }
  }
  const [view, setView] = useState(
    views.some(([id]) => id === initial) ? initial! : "planner",
  );
  const [panel, setPanel] = useState<Panel>(
    initial === "optimizer" ? "goals" : null,
  );
  const [abilityTab, setAbilityTab] = useState<AbilityTab>("subclass");
  const [catalogQuery, searchCatalog] = useState("");
  const [comparison, setComparison] = useState<string>();
  const [browsers, setBrowsers] = useState<
    Record<string, Browse & { slot: string }>
  >({});
  // The inventory shows every Guardian, so its search outlives a switch.
  const browserKey = view === "inventory" ? view : view + ":" + hero;
  const browse = browsers[browserKey] ?? {
    ...defaults,
    slot: view === "planner" ? "Helmet" : "",
  };
  const slot = browse.slot;
  function updateBrowser(change: Partial<typeof browse>) {
    // Perks tried in the popup last as long as its comparison.
    if (change.pair && !change.pair.includes(rival?.id ?? ""))
      compareWith(undefined);
    setBrowsers((all) => ({
      ...all,
      [browserKey]: { ...(all[browserKey] ?? browse), ...change },
    }));
  }
  function setSlot(slot: string) {
    updateBrowser({ slot });
  }
  const [focus, focusItem] = useState<Item>();
  const [preview, peek] = useState<Item>();
  // The item popup, and the tile or slot it belongs to.
  const [card, setCard] = useState<{ id: string; anchor: HTMLElement }>();
  const keys = useMemo(() => tileKeys(items), [items]);
  // The first copy of a comparison, with the perks tried on it.
  const [rival, setRival] = useState<{ id: string; picks: Mod[] }>();
  const compareWith = (item?: Item, picks: Mod[] = []) =>
    setRival(item && { id: item.id, picks });
  // What the popup hands to the full page.
  const [startPicks, startWith] = useState<Mod[]>([]);
  const [request, setRequest] = useState<Request>();
  const [searched, seen] = useState<Data>();
  const [name, edit] = useState("");
  const [note, notify] = useState("");
  const [warning, warn] = useState("");
  // Why the last drop in the inventory did nothing.
  const [refusal, refuse] = useState<{ name: string; why: string }>();
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [ready, libraryReady] = useState(false);
  const [savingDisabled, disableSave] = useState(false);
  const [cachedDrafts, cacheDrafts] = useState<Record<string, Draft>>({});
  const local = useRef<ReturnType<typeof readLocal> | null>(null);
  const [writing, setWriting] = useState(false);
  const writer = useRef<AbortController | null>(null);
  // An abandoned dialog or an old inventory must not commit a delayed save.
  useLayoutEffect(
    () => () => writer.current?.abort(),
    [hero, view, panel, data, stored],
  );
  const [removeId, remove] = useState("");
  const [incoming, queue] = useState<LibraryEntry>();

  // Counts the player's edits. A sync or opening a page is none, and only an
  // edit changes the copy that is kept for the next visit.
  const [edits, count] = useState(0);
  const [returned, welcome] = useState(false);
  // Other Guardians with an unsaved build from an earlier visit.
  const [elsewhere, remind] = useState<string[]>([]);
  function touch() {
    count((n) => n + 1);
    welcome(false);
  }
  const stash = useRef(new Map<string, Work>());
  // What the stash holds, for the unsaved builds in the library.
  const [opened, showOpened] = useState<Record<string, Work>>({});
  const listOpened = () =>
    showOpened(
      Object.fromEntries([...stash.current].filter(([, work]) => !work.clean)),
    );
  const storage =
    "d2bp:builds:v1:" + data.membershipType + ":" + data.membershipId;
  const {
    tagMap,
    toggleTag,
    ready: tagsReady,
    storageError: tagError,
  } = useItemTags(data);
  // Detaches drafts from a changed or deleted entry, so the next save cannot
  // recreate or overwrite it. If the player did it here, those drafts are kept
  // like after an edit, because no saved build holds them now.
  function release(altered: (id: string) => boolean, here = false) {
    if (altered(openId)) {
      open("");
      if (here) touch();
    }
    setHistory((steps) => detach(steps, altered));
    for (const [id, cached] of stash.current) {
      cached.history = detach(cached.history, altered);
      if (!altered(cached.id)) continue;
      cached.id = "";
      if (here && id !== hero && characters.some((c) => c.id === id))
        kept.keep(id, isUnsaved(cached) ? asWorking(cached) : null);
    }
    listOpened();
  }
  // A library refresh never replaces a draft in progress.
  const refreshLibrary = useEffectEvent((external: boolean) => {
    try {
      local.current = readLocal(localStorage, storage);
      const latest = loadLibrary(local.current.initial);
      if (external) {
        // A queued storage event may describe a revision our own save already
        // incorporated. Never dismiss an unrelated editor or a pending save.
        if (
          !savingDisabled &&
          JSON.stringify(library) === JSON.stringify(latest)
        )
          return latest;
        const altered = changedBuilds(library, latest);
        release(altered);
        if (!writer.current) {
          if (
            (panel === "save" && altered(openId)) ||
            (panel === "delete" && altered(removeId)) ||
            (panel === "replace" && incoming && altered(incoming.id))
          )
            setPanel(null);
          notify(
            "Saved builds updated from another tab. Your draft is unchanged.",
          );
        }
      }
      setLibrary(latest);
      disableSave(false);
      libraryReady(true);
      return latest;
    } catch {
      writer.current?.abort();
      if (panel === "delete" || panel === "save" || panel === "replace")
        setPanel(null);
      disableSave(true);
      warn("Local saves are unavailable. Existing data has been left intact.");
    }
  });
  const bringBack = useEffectEvent((saved?: LibraryEntry[]) => {
    // What other Guardians still need is protected before they are opened. That
    // includes a build they wear now, because its copy stays until an edit.
    const found = characters.flatMap((c) => {
      const left = c.id !== hero && kept.left(c.id, wearing(c.id));
      return left ? [{ id: c.id, work: reopen(left, saved) }] : [];
    });
    cacheDrafts((map) => ({
      ...Object.fromEntries(found.map(({ id, work }) => [id, work.draft])),
      ...map,
    }));
    remind(
      found.filter(({ work }) => isUnsaved(work, saved)).map(({ id }) => id),
    );
    if (openId || history.length) return;
    const work = startWork(hero, saved);
    replace(work.draft);
    follow(work.source);
    open(work.id);
    welcome(isUnsaved(work, saved));
  });
  useEffect(() => {
    const timer = setTimeout(() => bringBack(refreshLibrary(false)), 0);
    function changed(e: StorageEvent) {
      if (
        !e.key ||
        e.key === storage ||
        e.key === storage.replace(":v1:", ":v2:")
      )
        refreshLibrary(true);
    }
    window.addEventListener("storage", changed);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", changed);
    };
  }, [storage]);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => notify(""), 3300);
    return () => clearTimeout(id);
  }, [note]);
  useEffect(() => {
    if (!refusal) return;
    const id = setTimeout(() => refuse(undefined), 4000);
    return () => clearTimeout(id);
  }, [refusal]);
  const pool = useMemo(
    () =>
      items.filter(
        (i) =>
          (i.kind === "weapon" || i.kind === "armor") &&
          (i.classType === character.classType ||
            i.classType === 3 ||
            i.kind === "weapon"),
      ),
    [character, items],
  );
  // The gear on screen, including pieces that can't be used yet. Only checked
  // gear counts in totals, set bonuses and searches.
  const selected = useMemo(
    () =>
      pool.filter(
        (i) =>
          plan.selected[i.slotName] === i.id &&
          !issues.some(
            ({ id, reason }) =>
              id === i.id && (reason === "identity" || reason === "ambiguous"),
          ),
      ),
    [pool, plan, issues],
  );
  const armor = useMemo(
    () => selected.filter((i) => i.kind === "armor"),
    [selected],
  );
  const subclass = equipped.find((i) => i.bucketHash === 3284755031);
  // Gear the current Guardian could wear.
  const inPool = (id: string) => pool.some((i) => i.id === id);
  const comparing = rival && items.find((i) => i.id === rival.id);
  // A sync can drop it. The comparison must not come back by itself later.
  if (rival && !comparing) setRival(undefined);
  const statBaseline = useMemo(
    () => armorBaseline(character, items),
    [character, items],
  );
  const { offset } = statBaseline;
  const original = totals(equipped, baseline, offset);
  const abilityKey = (sample ? "sample" : data.membershipId) + ":" + hero;
  const { chunk: abilityChunk, failed: abilityError } = useAbilityChunk(
    view === "planner",
    panel === "subclass" || plan.abilities !== undefined,
  );
  // The draft holds the planned abilities. The rest is the editor's own undo.
  const abilityPlan = useMemo(
    () => attached(plan, abilities[abilityKey]),
    [plan, abilities, abilityKey],
  );
  const abilityDraft = useMemo(() => readAbilityDraft(plan), [plan]);
  const allArmor = useMemo(
    () => items.filter((i) => i.kind === "armor"),
    [items],
  );
  // Keep the last equipment for review. The optimizer must not use a
  // rejected or failed sync to verify an artifact that the editor can't.
  const unverified = stale || data.snapshot === "older" || !!data.partial;
  const abilityData = useMemo(
    () =>
      unverified
        ? {
            ...data,
            characters: data.characters.map((c) => ({
              ...c,
              artifactProgress: undefined,
            })),
          }
        : data,
    [data, unverified],
  );
  const planSource = useMemo(
    () => abilityChunk?.abilitySource(abilityData, hero, plan),
    [abilityChunk, abilityData, hero, plan],
  );
  // The equipped fragments are in every total already, so this only adds what
  // the plan changes. Without proof the totals leave the plan out and say so.
  const planned = useMemo(
    () =>
      abilitySearchStatus({
        items: allArmor,
        draft: plan,
        cls: character.classType,
        character: hero,
        offset,
        excluded: [],
        abilitySource: planSource,
      }),
    [allArmor, plan, character, hero, offset, planSource],
  );
  const planOffset = "error" in planned ? offset : planned.offset;
  const abilityProblem =
    abilityBlock(planSource) ??
    ("error" in planned ? planned.error : undefined);
  function abilityBlock(source?: AbilitySource) {
    if (abilityDraft.status === "none") return;
    if (abilityDraft.status === "unreadable")
      return "This build’s ability plan can’t be read. Remove it or plan the abilities again.";
    if (!abilityChunk)
      return abilityError
        ? "The ability planner didn’t load, so planned abilities can’t be counted."
        : "Loading your planned abilities…";
    if (source && "error" in source)
      // The code in brackets is for developers. The form says what to fix.
      return source.error.replace(/ \([a-z-]+\)\.$/, ".");
    if (!source)
      return "Refresh your inventory to check your equipped subclass.";
  }
  // Uncommitted settings carried back from abilities or a search preview.
  const [openGoals, keepGoals] = useState<{ draft: Draft; view?: FormView }>();
  const resume = useRef(false);
  // Suggestions follow the targets being edited, less any that can't be read.
  const edited = panel === "subclass" ? openGoals?.draft : undefined;
  const abilityGoals = edited
    ? {
        ...edited,
        targets: edited.targets.map((n) => (n >= 0 && n <= 200 ? n | 0 : 0)),
      }
    : draft;
  const collections = useCollections(hero, data, signedIn && !sample);
  const canPreview =
    preview &&
    !panel &&
    view === "planner" &&
    preview.kind === "armor" &&
    !swapIssue(preview, selected, character.classType, draft, character.id) &&
    !selected.includes(preview);
  const shown = canPreview
    ? [...selected.filter((i) => i.slotName !== preview.slotName), preview]
    : selected;
  const counted = canPreview
    ? [...checked.filter((i) => i.slotName !== preview.slotName), preview]
    : checked;
  const projection = armorProjection(statBaseline, counted);
  const statRows = projection.rows;
  const goalStatus = armorGoalStatus(projection, draft);
  const verified = totals(checked, result.active, planOffset);
  const points = canPreview ? totals(counted, draft, planOffset) : verified;
  const known = canPreview
    ? comparable(checked, counted)
    : comparableToEquipped(statRows, equipped, counted);
  const sets = bonuses(counted);
  const misses = deficits(points, provenTargets(draft.targets, statRows));
  const used = useMemo(
    () => new Set(library.flatMap((e) => Object.values(e.draft.selected))),
    [library],
  );
  const incomplete = SLOTS.filter((s) => result.emptySlots.includes(s));
  const changes = checked.filter(
    (i) => baseline.selected[i.slotName] !== i.id || draft.mods[i.id]?.length,
  );
  const unfilled = result.emptySlots;
  // Slots the draft leaves out, unlike the equipped gear.
  const emptied = unfilled.filter((s) => baseline.selected[s]);
  const changeCount = changes.length + emptied.length;
  const openDraft = savedPlan(openId);
  const dirty = unsaved(result, openDraft, baseline, items);
  // Old sample builds name mods by numbers that opening translates.
  function savedPlan(id: string, saved = library) {
    const entry = saved.find((e) => e.id === id);
    return entry && reconcileBuild(entry, data).plan;
  }
  const working = dirty ? asWorking({ draft: plan, id: openId, source }) : null;
  const kept = useDraftCopies(data, hero, working);
  const others = characters.filter((c) => elsewhere.includes(c.id));
  const keepCopy = useEffectEvent(() => kept.keep(hero, working));
  // Before the page is painted, so closing it right after loses nothing.
  useLayoutEffect(() => {
    if (edits) keepCopy();
  }, [edits]);
  function asWorking({
    draft,
    id,
    source,
  }: Pick<Work, "draft" | "id" | "source">): Working {
    return {
      entry: { ...source, id: workingId, draft },
      build: library.find((e) => e.id === id),
    };
  }
  // The saved build stays open only while it is what the draft was made from.
  // Otherwise the next save could overwrite a change nobody has seen.
  function reopen({ entry, build }: Working, saved = library): Work {
    const known =
      build && saved.some((e) => JSON.stringify(e) === JSON.stringify(build));
    return {
      draft: entry.draft,
      id: known ? build.id : "",
      history: [],
      source: entry,
    };
  }
  function wearing(id: string) {
    const c = characters.find((c) => c.id === id)!;
    const gear = baseDraft(items, c, sample);
    return remember(newSource(id, gear), gear, items);
  }
  // Where a Guardian starts: with the draft left here, or the equipped gear.
  function startWork(id: string, saved?: LibraryEntry[]): Work {
    const entry = wearing(id);
    return reopen(kept.recall(id, entry) ?? { entry }, saved);
  }
  function isUnsaved(work: Work, saved?: LibraryEntry[]) {
    const c = characters.find((c) => c.id === work.source.character)!;
    return unsaved(
      reconcileBuild(work.source, data, work.draft),
      savedPlan(work.id, saved),
      baseDraft(items, c, sample),
      items,
    );
  }
  const storageFull =
    "This browser’s storage is full, so nothing was saved. Delete a build to make room.";
  const storageError =
    "Couldn’t write local storage. Check available space and browser settings.";
  const syncFailure =
    "This tab couldn’t verify the latest saved builds. Nothing was written. Wait for other tabs to finish and try again.";
  const conflict =
    "Another tab changed your saved builds. Nothing was written. Review the latest builds and try again.";
  async function persist(
    change: LibraryChange,
    request = new AbortController(),
  ) {
    if (!ready || savingDisabled || !local.current || writer.current)
      return false;
    writer.current = request;
    setWriting(true);
    try {
      if (!navigator.locks?.request) {
        disableSave(true);
        warn(
          "This browser can’t coordinate saves across tabs. Use a browser with Web Locks on a secure connection. Your builds are unchanged.",
        );
        return false;
      }
      const { latest, saved } = await writeLibrary(
        localStorage,
        storage,
        library,
        change,
        request.signal,
      );
      // A navigation can land after setItem while IndexedDB is finishing.
      // Never apply the completed edit to a different open draft.
      if (request.signal.aborted) {
        setLibrary(saved ?? latest);
        return false;
      }
      // Storage events can arrive after the lock was granted. Detach any
      // drafts based on externally changed entries before applying this edit.
      if (JSON.stringify(library) !== JSON.stringify(latest))
        release(changedBuilds(library, latest));
      setLibrary(saved ?? latest);
      if (!saved) {
        warn(conflict);
        return false;
      }
      warn((now) =>
        now === storageFull || now === conflict || now === syncFailure ? "" : now,
      );
      return true;
    } catch (error) {
      if (request.signal.aborted) return false;
      if (error instanceof LibraryNotSynced) {
        warn(syncFailure);
        return false;
      }
      if (error instanceof DOMException && /quota/i.test(error.name)) {
        warn(storageFull);
        return false;
      }
      disableSave(true);
      warn(storageError + " Reload if another tab changed your builds.");
      return false;
    } finally {
      writer.current = null;
      setWriting(false);
      if (!request.signal.aborted && (panel === "save" || panel === "delete"))
        setPanel(null);
    }
  }
  // Pass the whole plan, never the draft as shown. Pass an id when the step also
  // changes which saved build is open, and the items the user picked by hand.
  function update(
    next: Draft,
    {
      id,
      picked,
      from = remember(source, next, items, plan, picked),
    }: { id?: string; picked?: string[]; from?: LibraryEntry } = {},
  ) {
    setHistory((h) => [
      ...h.slice(-29),
      { draft: plan, source, ...(id != null && { id: openId }) },
    ]);
    follow(from);
    replace(next);
    touch();
    if (id != null) open(id);
    peek(undefined);
  }
  function changeAbilities(change: (from: Abilities) => Abilities) {
    const next = change(abilityPlan);
    const last = history[history.length - 1];
    const to = attach(plan, next.setup);
    planAbilities((all) => ({ ...all, [abilityKey]: next }));
    if (sameAbilities(plan, to)) return;
    // Undo in the editor takes back the step in the draft, too.
    if (
      next.past.length < abilityPlan.past.length &&
      last?.id === undefined &&
      last &&
      sameDraft(last.draft, to)
    ) {
      setHistory(history.slice(0, -1));
      replace(to);
      touch();
    } else if (next.typing && next.past === abilityPlan.past) {
      replace(to);
      touch();
    } else update(to);
  }
  // Another build's plans must not come back through the editor's Undo.
  function forgetAbilities(id: string) {
    const key = (sample ? "sample" : data.membershipId) + ":" + id;
    planAbilities((all) =>
      Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)),
    );
  }
  function undo() {
    if (!history.length) return;
    const last = history[history.length - 1].draft;
    if (!sameAbilities(last, plan)) {
      planAbilities((all) => {
        const memory = all[abilityKey];
        return memory ? { ...all, [abilityKey]: undoAbilities(memory) } : all;
      });
    }
    touch();
    const step = undoStep(history[history.length - 1], openId, library);
    replace(step.draft);
    follow((from) => history[history.length - 1].source ?? from);
    open(step.id);
    setHistory(history.slice(0, -1));
    peek(undefined);
  }
  // Socket choices in item detail that were never applied to the draft.
  const pending = useRef(false);
  // Going back takes a moment, and a second press must not go back again.
  const leaving = useRef(false);
  function leave() {
    if (leaving.current) return;
    leaving.current = true;
    window.history.back();
  }
  // Focus would fall to the page body when a view or dialog that held it goes.
  function keepFocus() {
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        document
          .getElementById("planner-content")
          ?.focus({ preventScroll: true });
    });
  }
  useEffect(() => {
    const pop = () => {
      leaving.current = false;
      if (pending.current)
        notify("Preview discarded. Your draft is unchanged.");
      pending.current = false;
      keepFocus();
      const v = new URLSearchParams(location.search).get("view") || "planner";
      setView(views.some(([k]) => k === v) ? v : "planner");
      peek(undefined);
      setPanel(resume.current ? "goals" : null);
      resume.current = false;
      setCard(undefined);
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  // Item detail adds a history entry, so leave through it or Back goes dead.
  function closePanel() {
    if (window.history.state?.gearDetail) leave();
    else setPanel(null);
  }
  function inspect(i: Item, other?: string, picks: Mod[] = []) {
    startWith(picks);
    if (!covered) spend();
    // The full page takes the place of the sheet it was opened from.
    window.history[
      window.history.state?.gearCard ? "replaceState" : "pushState"
    ](
      { ...window.history.state, gearDetail: true, gearCard: false },
      "",
      location.href,
    );
    setCard(undefined);
    setComparison(other);
    peek(undefined);
    focusItem(i);
    setPanel("inspect");
  }
  // On a phone the popup covers the page, so Back closes it. That starts when
  // an open popup turns into a sheet, too.
  const covered = useSheet() && !!card;
  useEffect(() => {
    if (covered && !window.history.state?.gearCard)
      window.history.pushState(
        { ...window.history.state, gearCard: true },
        "",
        location.href,
      );
  }, [covered]);
  // A sheet that widened into a window leaves its entry behind. Going back
  // through that later would also bring back the scroll position it had.
  function spend() {
    if (window.history.state?.gearCard)
      window.history.replaceState(
        { ...window.history.state, gearCard: false },
        "",
        location.href,
      );
  }
  // The planner's tray keeps its own pair, so one item picked there counts too.
  const first =
    view !== "planner"
      ? comparing
      : browse.pair.length === 1
        ? pool.find((i) => i.id === browse.pair[0])
        : undefined;
  const picksFor = (id?: string) => (rival?.id === id ? rival?.picks : []);
  function openCard(item: Item, anchor: HTMLElement) {
    if (first && canPair(first, item)) {
      compareWith(undefined);
      if (view === "planner") updateBrowser({ pair: [] });
      if (first.id !== item.id) inspect(first, item.id, picksFor(first.id));
      return;
    }
    if (card && !covered) spend();
    setCard({ id: keys.get(item)!, anchor });
  }
  function closeCard() {
    if (covered && window.history.state?.gearCard) leave();
    else {
      spend();
      keepFocus();
      setCard(undefined);
    }
  }
  function comparePicked(item: Item, picks: Mod[]) {
    const sheet = covered;
    closeCard();
    if (view === "planner") {
      updateBrowser({ slot: item.slotName, pair: [item.id] });
      // Going back from a sheet restores the scroll position first.
      if (sheet)
        window.addEventListener("popstate", () => setTimeout(pickNext, 60), {
          once: true,
        });
      else requestAnimationFrame(pickNext);
    }
    compareWith(item, picks);
  }
  function nav(id: string) {
    pending.current = false;
    resume.current = false;
    keepFocus();
    setView(id);
    peek(undefined);
    setPanel(null);
    setCard(undefined);
    compareWith(undefined);
    const { gearDetail, gearCard } = window.history.state ?? {};
    window.history[
      gearDetail || gearCard || view === id ? "replaceState" : "pushState"
    ](
      {
        ...window.history.state,
        gearDetail: false,
        gearCard: false,
        armory: false,
      },
      "",
      id === "planner" ? "/" : "/?view=" + id,
    );
    window.scrollTo(0, 0);
  }
  function switchHero(id: string) {
    if (id === hero) return;
    const clean = !dirty && !openId;
    // With nothing to undo either, coming back starts from the gear worn then.
    if (clean && !history.length) stash.current.delete(hero);
    else
      stash.current.set(hero, {
        draft: plan,
        id: openId,
        history,
        source,
        clean,
      });
    listOpened();
    cacheDrafts((map) => ({ ...map, [hero]: plan }));
    selectHero(id);
    const left = stash.current.get(id);
    const work = left ?? startWork(id);
    replace(work.draft);
    follow(work.source);
    open(work.id);
    setHistory(work.history);
    welcome(!left && isUnsaved(work));
    remind((ids) => ids.filter((other) => other !== id));
    warn("");
    peek(undefined);
    spend();
    setCard(undefined);
    setPanel(null);
  }
  // While viewing results, only the search owns the temporary settings.
  // Rebase them on the current full plan if an inventory sync lands.
  const searchPlan =
    panel === "results" && request
      ? withSearchGoals(plan, request.draft)
      : plan;
  function editGoals() {
    keepGoals(panel === "results" ? { draft: searchPlan } : undefined);
    resume.current = false;
    setPanel("goals");
  }
  // Fills the screen, so Back should close it like item detail.
  function openAbilities(tab: AbilityTab, from?: typeof openGoals) {
    setAbilityTab(tab);
    if (panel === "subclass") return;
    keepGoals(from);
    resume.current = !!from;
    window.history.pushState(
      { ...window.history.state, gearDetail: true, gearCard: false },
      "",
      location.href,
    );
    peek(undefined);
    setPanel("subclass");
  }
  function pick(s: string) {
    setSlot(s);
    peek(undefined);
    showTray();
  }
  // The other half of a comparison is picked in the tray, so Tab goes on there.
  function pickNext() {
    showTray();
    document
      .querySelector<HTMLElement>('.arsenal .open-gear[tabindex="0"]')
      ?.focus({ preventScroll: true });
  }
  function showTray() {
    const inventory = document.querySelector(".arsenal");
    if (
      inventory &&
      inventory.getBoundingClientRect().top > window.innerHeight - 215
    ) {
      inventory.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
  }
  // Everything the solver gets to see.
  function ask(d: Draft, tryId?: string): Request {
    const { active, issues } = reconcileBuild(
      remember(source, d, items, plan),
      data,
      d,
    );
    // Retain equipment for baseline checks. Neither a pin nor an automatic
    // result can confirm a changed or ambiguous copy on the user's behalf.
    const blocked = new Set(d.pins.filter((id) => !active.pins.includes(id)));
    for (const { id, reason } of issues)
      if (reason === "identity" || reason === "ambiguous") blocked.add(id);
    return {
      // All of it, so the pool can say what is left out and why.
      items: allArmor,
      // A pin on gear that could not be checked stops the search, which is
      // better than ignoring it.
      draft: {
        ...active,
        // A verified weapon stays pinned on the build but is outside the
        // armor pool. Missing or changed copies still stop the search.
        pins: d.pins.filter(
          (id) =>
            blocked.has(id) ||
            !items.some((i) => i.id === id && i.kind === "weapon"),
        ),
      },
      cls: character.classType,
      character: hero,
      offset,
      excluded: allArmor
        .filter((i) => blocked.has(i.id) || tagMap[i.id]?.includes("slop"))
        .map((i) => i.id),
      tryId,
      ...(abilityDraft.status !== "none" && {
        abilitySource: abilityChunk?.abilitySource(abilityData, hero, d),
      }),
      ...(collections.source && {
        manifestVersion: data.manifestVersion,
        collections: collections.source,
      }),
    };
  }
  function run(d: Draft, tryId?: string) {
    // The solver only gets numbers, so it can't tell an unknown adjustment from
    // zero. The targets say what is missing and stay editable.
    const next = ask(d, tryId);
    if (
      !armorGoalStatus(statBaseline, d).canOptimize ||
      abilityProblem ||
      "error" in abilitySearchStatus(next)
    ) {
      editGoals();
      return;
    }
    setRequest(next);
    seen(data);
    setPanel("results");
  }
  // A sync can land behind open results. They hold only while the same search
  // would still be allowed and ask the same question.
  function outdated() {
    return (
      !!request &&
      searched !== data &&
      (!armorGoalStatus(statBaseline, searchPlan).canOptimize ||
        !sameSearch(ask(searchPlan, request.tryId), request))
    );
  }
  function apply(m: Match) {
    // A preview from Collections isn't gear yet.
    if (m.collectionRolls?.length) return;
    if (outdated() || !m.ids.every((id) => pool.some((i) => i.id === id))) {
      closePanel();
      notify("Your inventory changed during the search. Optimize again.");
      return;
    }
    update(applyMatch(searchPlan, m, pool), { picked: m.ids });
    nav("planner");
    notify("Armor added to your draft");
  }
  function prepare(copy: boolean) {
    const current = copy
      ? undefined
      : library.find((e) => e.id === openId && e.character === hero);
    // The whole plan, including mods that are in game already.
    const next = { ...plan, name: name.trim() };
    const check = checkBuildSave(next, checked, hero, current);
    return { current, next, check };
  }
  async function save(copy = false) {
    // A refresh can land while the dialog is open.
    if (!name.trim() || problem) return;
    const { current, next, check } = prepare(copy);
    if (!check.ok) return;
    const id = current?.id ?? crypto.randomUUID();
    let entry: LibraryEntry;
    try {
      entry = snapshot(
        id,
        next,
        checked,
        hero,
        data.manifestVersion,
        subclass?.name,
      );
    } catch {
      // Not a storage failure, so saving stays on.
      notify("This build couldn’t be saved. Your draft is unchanged.");
      return;
    }
    if (await persist({ kind: "save", entry })) {
      replace(next);
      follow(entry);
      open(id);
      // The build holds the draft now, so the copy goes.
      touch();
      notify("Build saved on this device");
    }
  }
  function exportFile(body: string | Blob, file: string) {
    const url = URL.createObjectURL(
      new Blob([body], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function load(entry: LibraryEntry, replaceDraft = false) {
    const c = characters.find((c) => c.id === entry.character);
    if (!c) {
      warn("This Guardian isn’t available.");
      return;
    }
    // Kept from here on, so the copy that is replaced is the one asked about.
    if (c.id !== hero && !stash.current.has(c.id)) {
      stash.current.set(c.id, startWork(c.id));
      listOpened();
    }
    const work = stash.current.get(c.id);
    if (
      !replaceDraft &&
      (c.id === hero ? dirty : work && !work.clean && isUnsaved(work))
    ) {
      queue(entry);
      setPanel("replace");
      return;
    }
    switchHero(c.id);
    const now = activeSubclass(items, c.id);
    const changed = drift(entry, data.manifestVersion, now);
    warn(
      [
        changed.definitions &&
          "Game definitions changed since this build was saved.",
        // Planned abilities count as planned, whatever is equipped.
        changed.subclass &&
          readAbilityDraft(entry.draft).status === "none" &&
          "Stats use your current subclass" +
            (now ? ", " + now : "") +
            (entry.subclass ? ". Saved with " + entry.subclass : "") +
            ".",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setHistory([]);
    // The whole plan. Anything unavailable now is recovered by a later sync.
    follow(entry);
    replace(reconcileBuild(entry, data).plan);
    forgetAbilities(c.id);
    open(entry.id);
    touch();
    nav("planner");
  }
  function renderSlot(s: string) {
    const item = shown.find((i) => i.slotName === s);
    const issue = issues.find(
      (i) => i.slot === s && (!item || item.id === i.id),
    );
    return (
      <GearSlot
        key={s}
        item={item}
        slot={s}
        active={slot === s}
        glyph={<SlotGlyph slot={s} item={item} />}
        worn={!!item && baseline.selected[s] === item.id}
        pinned={!!item && draft.pins.includes(item.id)}
        tags={item && tagOrder(tagMap[item.id])}
        marks={
          item && {
            champion: champion(item),
            tier: <Tier item={item} />,
            line: (
              <>
                <ChampionIcon type={champion(item)} />
                <TagMark tags={tagMap[item.id]} size={14} />
              </>
            ),
          }
        }
        status={
          !item
            ? undefined
            : draft.selected[s] !== item.id
              ? "Preview"
              : baseline.selected[s] !== item.id || draft.mods[item.id]?.length
                ? "Draft"
                : undefined
        }
        issue={issue && { name: issue.name, note: reasonNote[issue.reason] }}
        openId={card?.id}
        onOpen={(from) => {
          if (!item) return;
          setSlot(s);
          openCard(item, from);
        }}
        onPick={() => pick(s)}
      />
    );
  }
  // Item detail can show two copies, so every action names the one it changes.
  function itemActions(i: Item) {
    // Choices tried on the inspected item go unless they are applied with it.
    const discarded = () => (pending.current ? ". Preview discarded" : "");
    return {
      issue: items.some((x) => x.id === i.id)
        ? swapIssue(i, selected, character.classType, draft, character.id)
        : "Not in your latest inventory",
      tags: tagMap[i.id] ?? [],
      toggle: tagsReady
        ? (t: Parameters<typeof toggleTag>[1]) => toggleTag(i.id, t)
        : undefined,
      swap: (picks: Mod[]) => {
        update(place(plan, i, picks, openDraft), { picked: [i.id] });
        notify(
          i.name + " added to draft" + (i.id === focus?.id ? "" : discarded()),
        );
        nav("planner");
        setSlot(i.slotName);
      },
      pin: () => {
        const pinned = draft.pins.includes(i.id);
        const next =
          pinned || draft.selected[i.slotName] === i.id
            ? plan
            : place(plan, i, [], openDraft);
        update({
          ...next,
          pins: pinned
            ? next.pins.filter((id) => id !== i.id)
            : [...next.pins, i.id],
          excluded: next.excluded.filter((id) => id !== i.id),
        });
        notify(
          i.name + (pinned ? " unpinned" : " pinned to draft") + discarded(),
        );
        pending.current = false;
        closePanel();
      },
      exclude:
        inPool(i.id) || draft.excluded.includes(i.id)
          ? () => {
              const excluded = draft.excluded.includes(i.id);
              update({
                ...plan,
                excluded: excluded
                  ? draft.excluded.filter((id) => id !== i.id)
                  : [...draft.excluded, i.id],
                pins: draft.pins.filter((id) => id !== i.id),
              });
              notify(
                i.name +
                  (excluded ? " back in" : " left out of") +
                  " optimizer results" +
                  discarded(),
              );
              pending.current = false;
              closePanel();
            }
          : undefined,
      tryPiece: () => {
        if (pending.current) notify("Preview discarded");
        pending.current = false;
        run(plan, i.id);
      },
    };
  }
  const kit = {
    classType: character.classType,
    subclass,
    manifestVersion: data.manifestVersion,
    progress: unverified ? undefined : character.artifactProgress,
    lastKnown:
      unverified && !data.partial ? character.artifactProgress : undefined,
    syncNote: sample
      ? "Sample session · no synced artifact."
      : stale
        ? "Refresh failed. Last known picks are unverified."
        : data.snapshot === "older"
          ? "Bungie returned an older snapshot. Refresh to verify your artifact."
          : data.partial
            ? "Incomplete inventory or outdated definitions. Refresh to verify your artifact."
            : !character.artifactProgress
              ? "No verified artifact sockets from Bungie. Refresh or choose a template."
              : data.mintedAt
                ? (data.snapshot === "repeated"
                    ? "Bungie repeated this snapshot · "
                    : "Bungie snapshot · ") +
                  new Date(data.mintedAt).toLocaleString()
                : "Bungie snapshot time unavailable.",
    gear: checked,
    mods: result.active.mods,
    state: abilityPlan,
  };
  // Keyed, so crossing the phone width moves these and keeps focus.
  const stage = (
    <div key="stage" className="stage">
      <GlyphFilter />
      <SlotGlyphFilter />
      <Stage3D
        key={hero}
        theme={background.active}
        onFirstFrame={firstOutfit ? showSky : undefined}
        armor={armor}
        female={character.genderType === 1}
        poster={
          sample &&
          armor.length === 5 &&
          armor.every((i) => i.isEquipped && i.characterId === hero)
            ? character.className.toLowerCase()
            : undefined
        }
      />
      <section className="rail weapons" aria-label="Weapons in draft">
        <Subclass
          item={subclass}
          planned={
            abilityPlan.setup
              ? abilityChunk?.subclassInfo(abilityPlan.setup.plan.subclassHash)
              : undefined
          }
          onPick={() => openAbilities("subclass")}
        >
          {abilityChunk && <abilityChunk.SubclassKit {...kit} />}
        </Subclass>
        <h2>Weapons</h2>
        {WEAPONS.map(renderSlot)}
      </section>
      <section className="rail armors" aria-label="Armor in draft">
        <h2>Armor</h2>
        {SLOTS.map(renderSlot)}
      </section>
    </div>
  );
  const quickbar = (
    <div key="quickbar" className="quickbar">
      <QuickStats stats={points} targets={draft.targets} rows={statRows} />
      <button className="primary" onClick={() => run(plan)}>
        <Sparkles size={16} aria-hidden="true" />
        Optimize
      </button>
    </div>
  );
  // Totals for the draft itself, also while the gear list previews a swap.
  const verifiedRows = canPreview
    ? armorProjection(statBaseline, checked).rows
    : statRows;
  const abilityStatus = abilityError ? (
    <p className="quiet" role="alert">
      The ability planner didn’t load.{" "}
      <button className="text-link" onClick={() => window.location.reload()}>
        Reload the page
      </button>{" "}
      to try again. Save your build first.
    </p>
  ) : (
    <p className="quiet" role="status">
      Loading abilities and build advice…
    </p>
  );
  const recheck = signedIn && !sample && (
    <CheckAgain busy={busy} failed={stale} reload={reload} />
  );
  // The tried piece can be gone when the search is repeated.
  const lostTry =
    request?.tryId && !pool.some((i) => i.id === request.tryId)
      ? request.items.find((i) => i.id === request.tryId)
      : undefined;
  const removeAbilities = (
    <button
      type="button"
      className="text-link"
      onClick={() => update(attach(plan, null))}
    >
      Remove the ability plan
    </button>
  );
  const abilityView =
    abilityDraft.status === "none" ? undefined : abilityDraft.status ===
        "stored" && abilityChunk ? (
      <abilityChunk.AbilitySummary
        value={abilityDraft.value}
        context={{
          characterClass: character.classType as 0 | 1 | 2,
          equipped: subclass && {
            item: subclass,
            manifestVersion: data.manifestVersion,
          },
          artifactProgress: kit.progress,
        }}
        delta={"error" in planned ? undefined : planned.adjustmentDelta}
        problem={abilityProblem}
        remove={removeAbilities}
      />
    ) : (
      <p className="quiet" role="status">
        {abilityProblem}{" "}
        {abilityDraft.status === "unreadable" && removeAbilities}
      </p>
    );
  // Compared with the equipped pieces, not with the game's own number. That can
  // come from an earlier sync.
  const power = totalPower(shown);
  const worn = totalPower(equipped);
  const powerChange =
    power !== null &&
    worn !== null &&
    shown.some((i) => baseline.selected[i.slotName] !== i.id)
      ? power - worn
      : null;
  const isVault = view === "vault-clean";
  const activeSets = sets.filter((s) =>
    s.perks.some((p) => p.requiredCount <= s.count),
  );
  const partial = SLOTS.some((s) => !counted.some((i) => i.slotName === s));
  const problem = incomplete.length > 0 || issues.length > 0;
  const problems = explain(issues);
  if (incomplete.length)
    problems.push("Nothing chosen for " + incomplete.join(", ") + ".");
  const missedSets = Object.entries(draft.sets).filter(
    ([n, count]) => (sets.find((s) => s.name === n)?.count ?? 0) < count,
  );
  const focused = focus && selected.find((i) => i.slotName === focus.slotName);
  const storedDrafts = useVaultDrafts(data, isVault, edits);
  const verifiedPower =
    isVault && !unverified && !data.manifestMissingDefinitionCount;
  const maxima = useMemo(
    () => (verifiedPower ? powerReports(items, characters) : undefined),
    [verifiedPower, items, characters],
  );
  const protectedBy = useMemo(() => {
    const reasons = new Map<string, string[]>();
    if (!isVault) return reasons;
    function protect(id: string, why: string) {
      const list = reasons.get(id);
      if (list) list.push(why);
      else reasons.set(id, [why]);
    }
    function protectDraft(d: Draft, why: string) {
      for (const id of Object.values(d.selected)) protect(id, why);
      for (const id of d.pins) protect(id, "Pinned");
    }
    for (const id of data.loadoutItems ?? []) protect(id, "In-game loadout");
    for (const e of library) protectDraft(e.draft, "Saved · " + e.draft.name);
    for (const [owner, d] of Object.entries({ ...cachedDrafts, [hero]: plan }))
      protectDraft(d, owner === hero ? "In draft" : "Other draft");
    for (const e of storedDrafts?.entries ?? []) {
      if (e.character !== hero) protectDraft(e.draft, "Other draft");
      else {
        for (const [slot, id] of Object.entries(e.draft.selected))
          if (plan.selected[slot] !== id) protect(id, "Stored draft");
        for (const id of e.draft.pins) protect(id, "Pinned");
      }
    }
    // Use one actual winning outfit per Guardian. The account calculation
    // can use two Exotics or gear from another class, so keep it separate.
    if (maxima) {
      const { accountPower, powers } = maxima;
      if (accountPower.power !== null)
        for (const { item } of accountPower.slots)
          if (item) protect(item.id, "Account Power");
      for (const c of characters) {
        const best = powers.get(c.id);
        if (best?.power == null) continue;
        for (const { item } of best.slots)
          if (item) protect(item.id, "Max equippable · " + c.className);
      }
    }
    return reasons;
  }, [
    isVault,
    data.loadoutItems,
    library,
    cachedDrafts,
    hero,
    plan,
    storedDrafts,
    maxima,
    characters,
  ]);
  // A filter can ask about every copy on each keystroke. Number them in
  // inventory order once, independently of search, sorting or active Guardian.
  const identify = useMemo(() => {
    const totals = new Map<number, number>();
    const positions = new Map<Item, number>();
    for (const i of items) {
      if (!isGear(i)) continue;
      const position = (totals.get(i.itemHash) ?? 0) + 1;
      totals.set(i.itemHash, position);
      positions.set(i, position);
    }
    return (i: Item) => {
      if (i.location === "account") return "Account";
      const owner =
        characters.find((c) => c.id === i.characterId)?.className ??
        (i.location === "vault" ? "Vault" : i.className);
      const number = positions.get(i);
      return number && (totals.get(i.itemHash) ?? 0) > 1
        ? owner + " · Copy " + number
        : owner;
    };
  }, [items, characters]);
  const savedIn = (id: string) =>
    library
      .filter((e) => Object.values(e.draft.selected).includes(id))
      .map((e) => e.draft.name);
  const shownCard = card && items.find((i) => keys.get(i) === card.id);
  // A sync can drop the item. Its popup must not come back by itself later.
  const lostCard = !!card && !shownCard;
  const dropCard = useEffectEvent(closeCard);
  useEffect(() => {
    if (!lostCard) return;
    const frame = requestAnimationFrame(() => dropCard());
    return () => cancelAnimationFrame(frame);
  }, [lostCard]);
  const popup = card && shownCard && (
    <ItemPopup
      key={card.id}
      item={shownCard}
      tile={card.id}
      anchor={card.anchor}
      characters={characters}
      character={character.classType}
      active={character.id}
      roll={draft.mods[shownCard.id] ?? []}
      inDraft={selected.some((i) => i.id === shownCard.id)}
      standing={
        draft.pins.includes(shownCard.id)
          ? "Pinned"
          : draft.excluded.includes(shownCard.id)
            ? "Excluded"
            : undefined
      }
      buildName={draft.name}
      identify={identify}
      actions={itemActions}
      data={data}
      moves={moves}
      fuel={items
        .filter(
          (i) =>
            isGear(i) &&
            i.slotName === shownCard.slotName &&
            (i.kind === "weapon" || i.classType === shownCard.classType) &&
            shownCard.power != null &&
            i.power != null &&
            i.power > shownCard.power,
        )
        .sort((a, b) => (b.power ?? 0) - (a.power ?? 0))}
      used={savedIn(shownCard.id)}
      close={closeCard}
      compare={(picks) => comparePicked(shownCard, picks)}
      inspect={(picks) => inspect(shownCard, undefined, picks)}
      show={(i) => setCard({ id: keys.get(i)!, anchor: card.anchor })}
    />
  );
  const board = view === "inventory" && (
    <Board
      data={data}
      moves={moves}
      keys={keys}
      guardian={hero}
      currencies={data.currencies ?? []}
      tags={tagMap}
      draft={draft}
      selected={selected}
      used={used}
      browse={browse}
      update={updateBrowser}
      identify={identify}
      open={openCard}
      dismiss={() => card && closeCard()}
      openId={shownCard && card.id}
      comparing={comparing}
      compare={compareWith}
      find={(q) => {
        searchCatalog(q);
        nav("catalog");
      }}
      refuse={refuse}
    >
      {popup}
    </Board>
  );
  const gear = (
    <Inventory
      key={view + hero}
      items={pool}
      inspect={(i, other) => inspect(i, other, picksFor(i.id))}
      open={isVault ? undefined : openCard}
      openId={card?.id}
      selected={selected}
      choose={setSlot}
      slot={slot}
      tags={tagMap}
      draft={draft}
      peek={peek}
      used={used}
      identify={identify}
      protectedBy={protectedBy}
      incomplete={
        (!sample && !data.loadoutItems) ||
        (isVault && (!storedDrafts || storedDrafts.incomplete)) ||
        unverified ||
        data.manifestMissingDefinitionCount > 0 ||
        !ready ||
        savingDisabled ||
        !tagsReady
      }
      browse={browse}
      update={updateBrowser}
      find={(q) => {
        searchCatalog(q);
        nav("catalog");
      }}
      vault={isVault}
    />
  );
  // What stops the open save dialog, worked out again on every sync.
  const saving = prepare(false).check;
  const blocked = [...problems, ...saveBlocks(saving, issues)];
  // A modal makes the underlying page inert. Give Database details the
  // same live header, with the current tab returning to the existing list.
  const topBar = (backToResults?: () => void) => (
    <header className="planner-top">
      <div className="planner-wrap top-row">
        <button className="wordmark" onClick={() => nav("planner")}>
          <Image src="/icon.svg" width={34} height={34} alt="" />
          <span>
            D2 <b>Build Planner</b>
          </span>
        </button>
        <nav aria-label="Main">
          {views.map(([id, label], i) => {
            const Glyph = viewIcons[i];
            return (
              <button
                key={id}
                onClick={
                  id === "catalog" && backToResults
                    ? backToResults
                    : () => nav(id)
                }
                aria-current={view === id ? "page" : undefined}
              >
                <Glyph size={17} aria-hidden="true" />
                <span className="long">{label}</span>
              </button>
            );
          })}
        </nav>
        <div className="account-tools">
          {signedIn ? (
            <>
              {player && (
                <span className="player" title={player}>
                  {player}
                </span>
              )}
              <button
                title="Refresh inventory"
                aria-label="Refresh inventory"
                className="square subtle"
                onClick={(event) => reload(event.detail === 0)}
                disabled={busy}
              >
                <RefreshCw className={busy ? "spinning" : ""} size={17} />
              </button>
              <form method="post" action="/api/auth/logout">
                <button className="ghost" aria-label="Sign out">
                  <LogOut size={15} />
                  <span className="long">Sign out</span>
                </button>
              </form>
            </>
          ) : (
            <a className="ghost connect" href="/api/auth/login">
              <Link2 size={17} aria-hidden="true" />
              <span>
                <span>
                  Connect<span className="long"> Bungie</span>
                </span>
              </span>
            </a>
          )}
        </div>
      </div>
    </header>
  );
  // On a phone the title keeps two lines. The rest waits in one menu, and the
  // sync comes back out when something is wrong that no notice says.
  const syncTone = sample
    ? "sample"
    : unverified || data.snapshot
      ? "warn"
      : "good";
  const syncOut =
    sample ||
    stale ||
    !!data.snapshot ||
    (data.partial && (problem || !!warning));
  const snapshotTime = data.mintedAt ? new Date(data.mintedAt) : null;
  const snapshotLabel =
    data.snapshot === "older"
      ? "Older snapshot"
      : data.snapshot === "repeated"
        ? "Repeated snapshot"
        : undefined;
  const syncLabel = sample
    ? "Sample data"
    : busy
      ? "Refreshing…"
      : stale
        ? "Last sync"
        : data.partial
          ? "Partial sync" + (snapshotLabel ? " · " + data.snapshot : "")
          : (snapshotLabel ?? "Synced");
  const sync = (
    <span
      className="sync"
      data-tone={syncTone}
      aria-live="polite"
      title={
        sample || busy
          ? undefined
          : [
              data.snapshot === "older" &&
                "Older response ignored. Showing the last accepted inventory.",
              data.snapshot === "repeated" &&
                "Bungie returned the same snapshot time.",
              snapshotTime
                ? "Bungie snapshot " + snapshotTime.toLocaleString()
                : "Bungie snapshot time unavailable.",
              "Inventory checked " +
                new Date(data.checkedAt ?? data.fetchedAt).toLocaleString(),
            ]
              .filter(Boolean)
              .join(" ")
      }
    >
      {syncLabel}
      {!sample && !busy && (
        <span className={stale ? undefined : "long"}>
          {snapshotTime
            ? snapshotTime.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "Time unknown"}
        </span>
      )}
    </span>
  );
  const changeBadge = changeCount > 0 && (
    <span className="count">{changeCount}</span>
  );
  const compareLabel =
    "Compare build with equipped" +
    (changeCount ? " · " + changeCount + " changed" : "");
  const saveButton = (
    <button
      className="ghost save"
      disabled={!ready || savingDisabled || problem}
      onClick={() => {
        edit(draft.name);
        setPanel("save");
      }}
    >
      <Bookmark size={16} aria-hidden="true" />
      <span>
        Save<span className="long"> build</span>
      </span>
    </button>
  );
  const titleActions = (
    <div className="title-actions">
      {phone ? (
        <MoreMenu>
          {(pick) => (
            <>
              <button
                aria-disabled={!history.length}
                onClick={history.length ? pick(undo) : undefined}
              >
                <Undo2 size={18} aria-hidden="true" />
                Undo
              </button>
              <button onClick={pick(() => setPanel("reset"))}>
                <RotateCcw size={17} aria-hidden="true" />
                Reset build
              </button>
              <button
                aria-label={compareLabel}
                onClick={pick(() => setPanel("compare"))}
              >
                <Scale size={16} aria-hidden="true" />
                Compare build
                {changeBadge}
              </button>
              <Themes {...background} />
              {sync}
            </>
          )}
        </MoreMenu>
      ) : (
        <>
          <button
            className="subtle square"
            title="Undo"
            aria-label="Undo"
            aria-disabled={!history.length}
            onClick={undo}
          >
            <Undo2 size={18} />
          </button>
          <button
            className="subtle square"
            title="Reset build"
            aria-label="Reset build"
            onClick={() => setPanel("reset")}
          >
            <RotateCcw size={17} />
          </button>
          <button
            className="ghost"
            aria-label={compareLabel}
            onClick={() => setPanel("compare")}
          >
            <Scale size={16} aria-hidden="true" />
            <span>
              Compare<span className="long"> build</span>
            </span>
            {changeBadge}
          </button>
        </>
      )}
      {saveButton}
    </div>
  );
  return (
    <>
      <a className="skip" href="#planner-content">
        Skip to content
      </a>
      {topBar()}
      <div
        className="planner-wrap planner-body"
        data-view={view}
        id="planner-content"
        tabIndex={-1}
      >
        <div className={view === "planner" ? "observatory" : "desk"}>
          {/* The Database has a title of its own. */}
          <div className="title-row" hidden={view === "catalog"}>
            <div className="title-block">
              <div className="meta">
                {view !== "library" && (
                  <div className="guardians" role="group" aria-label="Guardian">
                    {characters.map((c) => (
                      <button
                        key={c.id}
                        aria-pressed={c.id === hero}
                        title={c.className + " · " + c.light + " Power"}
                        onClick={() => switchHero(c.id)}
                      >
                        <ClassIcon cls={c.classType} />
                        <span>{c.className}</span>
                        {characters.some(
                          (o) => o !== c && o.className === c.className,
                        ) && <small>{c.light}</small>}
                      </button>
                    ))}
                  </div>
                )}
                {!(phone && view === "planner") && sync}
                {view === "planner" &&
                  (phone ? titleActions : <Themes {...background} />)}
              </div>
              {view === "planner" ? (
                <div className="build-title">
                  <button
                    className="project-name"
                    data-long={draft.name.length > 26 || undefined}
                    title={"Rename build · " + draft.name}
                    onClick={() => {
                      edit(draft.name);
                      setPanel("rename");
                    }}
                  >
                    <h1>{draft.name}</h1>
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <span
                    className="draft-state"
                    data-dirty={dirty || undefined}
                    data-missing={issues.length > 0 || undefined}
                  >
                    {issues.length > 0
                      ? waiting(issues)
                        ? "Waiting for sync"
                        : issues.some((i) => i.reason === "missing")
                          ? "Gear missing"
                          : "Needs attention"
                      : dirty
                        ? "Unsaved draft"
                        : openId
                          ? "Saved"
                          : unfilled.length > 0
                            ? "Incomplete gear"
                            : "Equipped gear"}
                  </span>
                  {phone && syncOut && sync}
                  {power !== null && (
                    <span
                      className="total-power"
                      title={
                        "Average Power of the eight pieces in this build, rounded down." +
                        (worn !== null ? " Equipped now: " + worn + "." : "")
                      }
                    >
                      <PowerIcon />
                      <b>{power}</b>
                      <span>
                        <small>Total Power</small>
                        {powerChange !== null && (
                          <small
                            data-change={Math.sign(powerChange) || undefined}
                          >
                            {powerChange
                              ? (powerChange > 0 ? "+" : "−") +
                                Math.abs(powerChange)
                              : "Same"}
                            <span className="long">
                              {powerChange
                                ? " from " + worn + " equipped"
                                : " as equipped"}
                            </span>
                          </small>
                        )}
                      </span>
                    </span>
                  )}
                </div>
              ) : (
                <h1>{views.find(([id]) => id === view)?.[1]}</h1>
              )}
            </div>
            {view === "planner" && !phone && titleActions}
          </div>
          {tagError && (
            <div className="notice">Tags cannot be saved on this device.</div>
          )}
          {(warning ||
            data.partial ||
            data.manifestMissingDefinitionCount > 0 ||
            problem) && (
            <div className="notice" role="status">
              <CircleAlert size={17} aria-hidden="true" />
              <span>
                {warning && warning + " "}
                {problem
                  ? problems.join(" ") +
                    (waiting(issues) && !incomplete.length
                      ? " Refresh to look again, or choose a replacement. Saving is off until then, so no saved item is lost."
                      : (signedIn
                          ? " Refresh to look again, choose"
                          : " Choose") +
                        " a replacement, or reset. Saving is off until then, so no saved item is lost.")
                  : !warning &&
                    "Partial inventory or stale definitions. Check Bungie before relying on these results."}
              </span>
              {savingDisabled && (
                <button
                  onClick={() => {
                    const raw = local.current?.initial;
                    if (raw != null) exportFile(raw, "builds-recovery.json");
                  }}
                >
                  Export original
                </button>
              )}
              {warning && <button onClick={() => warn("")}>Dismiss</button>}
            </div>
          )}
          {view === "planner" && (returned || others.length > 0) && (
            <div className="notice" data-tone="good" role="status">
              <RotateCcw size={17} aria-hidden="true" />
              <span>
                {[
                  returned && "Your unsaved build is back.",
                  ...others.map(
                    (c) => "Your " + c.className + " has an unsaved build.",
                  ),
                ]
                  .filter(Boolean)
                  .join(" ")}
              </span>
              {returned && (
                <button onClick={() => setPanel("reset")}>Reset</button>
              )}
              {others.map((c) => (
                <button key={c.id} onClick={() => switchHero(c.id)}>
                  Show {c.className}
                </button>
              ))}
              <button
                onClick={() => {
                  welcome(false);
                  remind([]);
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          {view === "planner" && kept.trouble && (
            <div className="notice" role="status">
              <CircleAlert size={17} aria-hidden="true" />
              <span>{copyTrouble(kept.trouble, plan)}</span>
              {kept.trouble.other === "changed" && (
                <button
                  onClick={() => {
                    const other = kept.take();
                    if (!other) return;
                    const { draft, id, source } = reopen(other);
                    update(draft, { id, from: source });
                  }}
                >
                  Use the other tab’s build
                </button>
              )}
              {kept.trouble.kind !== "invalid" && (
                <button onClick={kept.replace}>
                  {kept.trouble.other === "unreadable"
                    ? "Replace it"
                    : kept.trouble.other === "changed" ||
                        kept.trouble.kind === "changed"
                      ? "Keep mine"
                      : "Try again"}
                </button>
              )}
              <button onClick={kept.dismiss}>Dismiss</button>
            </div>
          )}
          {view === "planner" && (
            <div className="workspace">
              {phone ? [quickbar, stage] : [stage, quickbar]}
              <aside className="stats-pane" aria-label="Armor stats">
                <div className="rule">
                  <h2>Armor stats</h2>
                  <button className="text-link" onClick={editGoals}>
                    <SlidersHorizontal size={15} aria-hidden="true" />
                    Edit targets
                  </button>
                </div>
                <StatBar
                  stats={points}
                  base={(canPreview ? verified : original).map((n, i) =>
                    known[i] ? n : null,
                  )}
                  rows={statRows}
                  targets={draft.targets}
                  priorities={draft.priorities}
                  edit={editGoals}
                />
                <div
                  className="stat-status"
                  aria-live="polite"
                  data-tone={
                    canPreview
                      ? "preview"
                      : partial || misses.length || missedSets.length
                        ? "short"
                        : !goalStatus.canVerifyTargets
                          ? "unknown"
                          : undefined
                  }
                >
                  {abilityProblem && "Planned abilities not counted · "}
                  {canPreview ? (
                    "Preview · " + preview.name
                  ) : partial ? (
                    "Partial totals"
                  ) : misses.length ||
                    missedSets.length ||
                    !goalStatus.canVerifyTargets ? (
                    [
                      ...misses,
                      ...missedSets.map(([n, c]) => n + " ×" + c + " needed"),
                      ...goalStatus.unverifiedTargets.map(
                        (n) => n + " not verified",
                      ),
                    ].join(" · ")
                  ) : draft.targets.some(Boolean) ||
                    Object.values(draft.sets).some(Boolean) ? (
                    <>
                      <Check size={14} aria-hidden="true" /> Targets met
                    </>
                  ) : hasRanks(draft) ? (
                    goalSentence(draft).slice(0, -1)
                  ) : (
                    "Set targets and ranks to guide the search"
                  )}
                  {points.some((n, i) => n > 200 && !unproven(statRows, i)) &&
                    " · Over cap"}
                  {!sample && " · Estimated"}
                </div>
                {!projection.complete && (
                  <div className="stat-proof">
                    <p>
                      Can’t verify{" "}
                      {namedStats(
                        order
                          .filter((i) => unproven(statRows, i))
                          .map((i) => STATS[i]),
                      )}{" "}
                      yet. {estimateNote(statRows)}
                    </p>
                    <button
                      className="text-link"
                      onClick={() => openAbilities("stats")}
                    >
                      What’s missing
                    </button>
                    {recheck}
                  </div>
                )}
                <button className="primary optimize" onClick={() => run(plan)}>
                  <Sparkles size={17} aria-hidden="true" />
                  Optimize armor
                </button>
                <div className="rule">
                  <h2>Set bonuses</h2>
                  <button
                    className="text-link"
                    onClick={() => setPanel("sets")}
                  >
                    Details
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </div>
                <div className="set-lines">
                  {activeSets.length ? (
                    activeSets.map((s) => (
                      <button key={s.name} onClick={() => setPanel("sets")}>
                        <GameImage path={s.perks[0]?.icon} />
                        <span>
                          <strong>{s.name}</strong>
                          <small>
                            {s.perks
                              .filter((p) => p.requiredCount <= s.count)
                              .map((p) => p.name)
                              .join(" · ")}
                          </small>
                        </span>
                        <b>{s.count} pieces</b>
                      </button>
                    ))
                  ) : (
                    <span className="quiet">No set bonuses active</span>
                  )}
                </div>
              </aside>
            </div>
          )}
        </div>
        {abilityChunk ? (
          <abilityChunk.Abilities
            key={abilityKey}
            {...kit}
            band={view === "planner"}
            totals={{
              points: totals(checked, result.active, offset),
              rows: verifiedRows,
              gear: checked,
            }}
            goals={abilityGoals}
            problem={abilityProblem}
            change={changeAbilities}
            tab={panel === "subclass" ? abilityTab : null}
            open={openAbilities}
            close={closePanel}
            editGoals={() => (resume.current ? closePanel() : editGoals())}
            recheck={recheck}
          />
        ) : (
          view === "planner" && (
            <section className="intel-wait" aria-label="Abilities and advice">
              {abilityStatus}
            </section>
          )
        )}
        {view === "catalog" ? (
          <Database
            key={catalogQuery}
            topBar={topBar}
            draft={draft}
            gear={checked}
            items={items}
            complete={
              !sample &&
              !unverified &&
              data.manifestMissingDefinitionCount === 0
            }
            identify={identify}
            initial={catalogQuery}
            owned={(i) => {
              nav("inventory");
              inspect(i);
            }}
          />
        ) : view === "library" ? (
          ready || savingDisabled ? (
            <SavedBuilds
              drafts={characters.flatMap((c) => {
                if (c.id === hero) return working ?? [];
                const left = kept.left(c.id, wearing(c.id));
                const work = opened[c.id] ?? (left && reopen(left));
                if (!work || !isUnsaved(work)) return [];
                return opened[c.id] ? asWorking(work) : left!;
              })}
              activeGuardian={hero}
              onResume={(id) => {
                switchHero(id);
                nav("planner");
              }}
              entries={library}
              items={items}
              characters={characters}
              partial={data.partial}
              manifestMissingDefinitionCount={
                data.manifestMissingDefinitionCount
              }
              activeId={openId}
              sample={sample}
              readOnly={savingDisabled}
              manifestVersion={data.manifestVersion}
              onOpen={load}
              onExport={(entry) =>
                exportFile(JSON.stringify(entry, null, 2), "d2-build.json")
              }
              onExportAll={() =>
                exportFile(
                  libraryFile(library),
                  "d2-builds-" +
                    new Date().toLocaleDateString("en-CA") +
                    ".json",
                )
              }
              onImport={async ({ entries, written, count }, request) => {
                if (!(await persist({ kind: "import", entries }, request)))
                  return;
                release((id) => written.includes(id), true);
                notify(
                  count + (count === 1 ? " build" : " builds") + " imported",
                );
              }}
              onDelete={(entry) => {
                remove(entry.id);
                setPanel("delete");
              }}
              onPlanner={() => nav("planner")}
            />
          ) : (
            <p role="status">Reading saved builds…</p>
          )
        ) : (
          board || gear
        )}
        {view === "planner" && popup}
        <footer>
          Independent Destiny 2 companion · Game data and icons © Bungie
          <span>
            {sample
              ? "Sample rolls · 3D appearance is approximate"
              : (data.itemActions === "off" ? "Read-only · " : "") +
                "Estimated totals and appearance"}
          </span>
        </footer>
      </div>
      <div className="foot-notes">
        {note && (
          <div className="toast" role="status">
            <Check size={16} />
            {note}
          </div>
        )}
        {/* Gear tells it in its popup. A dialog would cover it. */}
        <div role="status" className="move-bar">
          {refusal && (
            <p className="move-note" data-tone="warn">
              <span>
                <strong>{refusal.name} · </strong>
                {refusal.why}
              </span>
            </p>
          )}
          {moves.move && !panel && !(shownCard && isGear(shownCard)) && (
            <MoveNote moves={moves} characters={characters} named />
          )}
        </div>
      </div>
      {panel === "inspect" && focus && (
        <Inspector
          key={focus.id}
          item={items.find((i) => i.id === focus.id) ?? focus}
          compareId={comparison}
          identify={identify}
          characters={characters}
          baseline={inPool(focus.id) ? statBaseline : undefined}
          close={closePanel}
          onPreview={(changed) => {
            pending.current = changed;
          }}
          current={focused}
          draft={draft}
          gear={checked}
          start={startPicks}
          all={
            inPool(focus.id) && (!comparison || inPool(comparison))
              ? pool
              : items.filter((i) => canPair(i, focus))
          }
          used={savedIn(focus.id)}
          actions={itemActions}
        />
      )}
      {panel &&
        panel !== "inspect" &&
        !(panel === "subclass" && abilityChunk) && (
          <Modal
            key={panel}
            title={
              {
                goals: "Armor targets",
                results: request?.tryId
                  ? "Try this piece"
                  : "Armor combinations",
                save: "Save build",
                rename: "Rename build",

                compare: "Equipped vs draft",

                subclass: "Plan abilities",
                sets: "Set bonuses",
                reset: "Reset build?",
                delete: "Delete saved build?",
                replace: "Replace your unsaved draft?",
              }[panel]
            }
            close={closePanel}
            wide={/^(goals|results|compare)$/.test(panel)}
          >
            {writing && (panel === "save" || panel === "delete") && (
              <p role="status">Waiting to save changes…</p>
            )}
            {(panel === "save" || panel === "rename") && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (panel === "save") save();
                  else {
                    update({ ...plan, name: name.trim() });
                    setPanel(null);
                  }
                }}
              >
                <label className="field">
                  Build name
                  <input
                    required
                    maxLength={52}
                    value={name}
                    readOnly={writing}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
                {panel === "save" && (
                  <p className="quiet">
                    Stored on this device in your{" "}
                    {sample ? "sample" : "account"} library. Your in-game
                    loadouts won’t change.
                    {abilityPlan.setup &&
                      " Your planned abilities and artifact perks are saved with it."}
                  </p>
                )}
                {panel === "save" && blocked.length > 0 && (
                  <p className="negative" role="alert">
                    {blocked.join(" ")} Your draft is unchanged.{" "}
                    {(saving.orphanedPins || saving.orphanedMods) && (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => update(prune(plan))}
                      >
                        Remove them
                      </button>
                    )}
                    {saving.abilityError && removeAbilities}
                  </p>
                )}
                <div className="buttons">
                  {panel === "save" && openId && (
                    <button
                      type="button"
                      className="ghost"
                      disabled={
                        writing ||
                        !name.trim() ||
                        problem ||
                        !prepare(true).check.ok
                      }
                      onClick={() => save(true)}
                    >
                      <Copy size={16} />
                      Save copy
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={
                      !name.trim() ||
                      (panel === "save" && (writing || problem || !saving.ok))
                    }
                  >
                    {panel === "rename"
                      ? "Rename"
                      : openId
                        ? "Update build"
                        : "Save build"}
                  </button>
                </div>
              </form>
            )}
            {panel === "replace" && incoming && (
              <>
                <p>
                  Opening “{incoming.draft.name}” replaces the draft you haven’t
                  saved for{" "}
                  {
                    characters.find((c) => c.id === incoming.character)
                      ?.className
                  }
                  .
                </p>
                <div className="buttons">
                  <button className="ghost" onClick={() => setPanel(null)}>
                    Keep my draft
                  </button>
                  <button
                    className="primary"
                    onClick={() => load(incoming, true)}
                  >
                    Open saved build
                  </button>
                </div>
              </>
            )}
            {panel === "delete" && (
              <>
                <p>
                  Remove “{library.find((e) => e.id === removeId)?.draft.name}”
                  from this device? Your in-game loadouts stay unchanged.
                </p>
                <div className="buttons">
                  <button className="ghost" onClick={() => setPanel(null)}>
                    Cancel
                  </button>
                  <button
                    className="primary"
                    disabled={writing}
                    onClick={async () => {
                      if (await persist({ kind: "delete", id: removeId })) {
                        release((id) => id === removeId, true);
                        notify("Local copy removed");
                      }
                    }}
                  >
                    Delete copy
                  </button>
                </div>
              </>
            )}
            {panel === "reset" && (
              <>
                <p>
                  Restore equipped gear and clear your targets, ranks, planned
                  abilities, exclusions and pins? Saved builds stay in your
                  library.
                </p>
                <div className="buttons">
                  <button className="ghost" onClick={() => setPanel(null)}>
                    Cancel
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      // Start over with the gear as it is now. The Guardian of
                      // the last build can be gone.
                      selectHero(character.id);
                      update(baseline, {
                        id: "",
                        from: remember(
                          newSource(character.id, baseline),
                          baseline,
                          items,
                        ),
                      });
                      forgetAbilities(character.id);
                      warn("");
                      setPanel(null);
                    }}
                  >
                    Reset draft
                  </button>
                </div>
              </>
            )}
            {panel === "goals" && (
              <Goals
                // The form copies its draft, and one can return behind it.
                key={source.id}
                draft={draft}
                start={openGoals?.draft}
                syncedAt={data.mintedAt ?? undefined}
                view={openGoals?.view}
                plan={plan}
                current={verified}
                draftRows={statRows}
                items={pool}
                baseline={statBaseline}
                recheck={recheck}
                ask={ask}
                identify={identify}
                partial={unverified || data.manifestMissingDefinitionCount > 0}
                abilities={{ view: abilityView, problem: abilityProblem }}
                editAbilities={(draft, view) =>
                  openAbilities("subclass", { draft, view })
                }
                collections={
                  <CollectionsPart collections={collections} reload={reload} />
                }
                onSave={(d, search) => {
                  const next = withSearchGoals(plan, d);
                  if (search) run(next);
                  else {
                    update(next);
                    closePanel();
                  }
                }}
              />
            )}
            {panel === "results" && request && outdated() && (
              <>
                <p role="status">
                  Your inventory changed after this search, so its results no
                  longer apply.
                  {lostTry &&
                    " " + lostTry.name + " isn’t in your inventory anymore."}
                </p>
                <div className="buttons">
                  <button className="ghost" onClick={closePanel}>
                    Close
                  </button>
                  <button
                    className="primary"
                    autoFocus
                    onClick={() =>
                      run(searchPlan, lostTry ? undefined : request.tryId)
                    }
                  >
                    Search again
                  </button>
                </div>
              </>
            )}
            {panel === "results" && request && !outdated() && (
              <Results
                request={request}
                equipped={original}
                current={verified}
                draft={plan}
                verified={checked}
                baseline={statBaseline}
                selected={armor}
                issues={issues}
                close={closePanel}
                identify={identify}
                partial={unverified || data.manifestMissingDefinitionCount > 0}
                again={() => run(searchPlan, request.tryId)}
                edit={editGoals}
                apply={apply}
              />
            )}
            {panel === "subclass" && (
              <>
                {abilityStatus}
                <h3>{subclass?.name ?? "Unknown subclass"}</h3>
                <p className="quiet">
                  Drafts keep the difference between your equipped armor and
                  your character’s totals. It can come from several sources, not
                  only your subclass.
                </p>
                <StatEvidence rows={statRows}>{recheck}</StatEvidence>
              </>
            )}
            {panel === "compare" && (
              <BuildDiff
                columns={[
                  ["Equipped", original],
                  ["Draft", verified],
                ]}
                targets={draft.targets}
                priorities={draft.priorities}
                rows={statRows}
                known={comparableToEquipped(statRows, equipped, checked)}
              >
                <div className="rule">
                  <h3>Changes to make in game</h3>
                  <span>
                    {changeCount ||
                      (issues.length || unfilled.length ? "Unknown" : "None")}
                  </span>
                </div>
                {issues.length > 0 && (
                  <p className="negative">
                    {explain(issues).join(" ")} This list and these totals leave
                    that gear out.
                  </p>
                )}
                {unfilled.length > 0 && (
                  <p className="negative">
                    Nothing chosen for{" "}
                    {unfilled.map((s) => s.replace(" Weapons", "")).join(", ")}.
                    This draft is incomplete.
                  </p>
                )}
                {!changes.length ? (
                  !issues.length &&
                  !unfilled.length && (
                    <p className="quiet">
                      Your draft matches your equipped gear.
                    </p>
                  )
                ) : (
                  <ul className="piece-list" role="list">
                    {changes.map((i) => {
                      const was = equipped.find(
                        (e) => e.slotName === i.slotName,
                      );
                      return (
                        <li key={i.id}>
                          <Icon item={i} small />
                          <div>
                            <small>{i.slotName}</small>
                            <strong>{i.name}</strong>
                            <small>
                              {was && was.id !== i.id
                                ? "Replaces " + was.name + " · "
                                : "Equipped · "}
                              {identify(i)}
                              {i.location === "postmaster" &&
                                " · Collect from the Postmaster first"}
                            </small>
                            {draft.mods[i.id]?.map((m) => (
                              <small className="ice" key={m.index}>
                                Insert {modLabel(i, m)}
                              </small>
                            ))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="quiet">Draft only. No gear has moved.</p>
              </BuildDiff>
            )}

            {panel === "sets" && (
              <>
                {!sets.length && (
                  <p className="quiet">No armor sets in this draft.</p>
                )}
                {sets.map((s) => (
                  <section key={s.name}>
                    <div className="rule">
                      <h3>{s.name}</h3>
                      <span>{s.count} pieces</span>
                    </div>
                    {s.perks.map((p) => {
                      const on = s.count >= p.requiredCount;
                      return (
                        <div
                          key={p.requiredCount}
                          className="set-effect"
                          data-on={on || undefined}
                        >
                          <GameImage path={p.icon} />
                          <p>
                            <strong>
                              {p.requiredCount} pieces · {p.name}
                              {on
                                ? " · Active"
                                : " · " + (p.requiredCount - s.count) + " more"}
                            </strong>
                            {p.description}
                          </p>
                        </div>
                      );
                    })}
                  </section>
                ))}
                <div className="buttons">
                  <button className="ghost" onClick={editGoals}>
                    Require a set
                  </button>
                </div>
              </>
            )}
          </Modal>
        )}
    </>
  );
}
