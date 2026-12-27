"use client";

import Image from "next/image";
import { Stage3D } from "./stage3d";
import { Themes, useBackground } from "./horizon";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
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
import type { DestinyMembership } from "@/lib/session/session";
import { useItemTags } from "../destiny/use-item-tags";
import { SAMPLE } from "@/lib/planner/sample";
import {
  adjustment,
  baseDraft,
  bonuses,
  deficits,
  modLabel,
  SLOTS,
  STATS,
  swapIssue,
  totals,
  WEAPONS,
  selectedOption,
  type Draft,
  type Item,
  type LibraryEntry,
  type Mod,
} from "@/lib/planner/model";
import { loadLibrary, snapshot } from "@/lib/planner/library";
import type { Request, Match } from "@/lib/planner/search";
import {
  GameImage,
  Icon,
  StatIcon,
  Modal,
  ClassIcon,
  GearSlot,
  StatBar,
  Subclass,
} from "./parts";
import { Inventory, defaults, type Browse } from "./inventory";
import { Inspector } from "./inspection";
import { SavedBuilds } from "./saved-builds";
import { Armory } from "./armory";
import { readLocal } from "@/lib/planner/storage";
import { order } from "@/lib/planner/gear";
import { BuildDiff, Goals, Results } from "./optimize";
import {
  applyMatch,
  detach,
  exoticClash,
  settle,
  place,
  unsaved,
  undoStep,
  unresolved,
  weaponMods,
  type Step,
} from "./draft-changes";
import { activeSubclass, drift, openBuild } from "./build-check";
import "./theme.css";
import "./shell.css";
import "./guardian.css";
import "./gear.css";
import "./inspect.css";
import "./build.css";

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
>;
const authErrors: Record<string, string> = {
  config:
    "Bungie sign-in isn’t configured for this address. You can still plan with the sample.",
  state:
    "Sign-in expired or returned to another address. Start a new connection from this page.",
  denied: "Bungie sign-in was canceled. No changes were made.",
  exchange: "Bungie couldn’t finish sign-in. Please reconnect.",
  membership: "No Destiny profile was found for this Bungie account.",
};

export function Planner(account: Account) {
  const [live, setLive] = useState<Data>();
  const [membership, setMembership] = useState(account.membership);
  const [busy, setBusy] = useState(!!account.membership);
  const [error, setError] = useState(
    account.auth ? authErrors[account.auth] : "",
  );
  const [stale, setStale] = useState(false);
  const retryAt = useRef(0);
  const reload = useCallback(async () => {
    if (!membership) return;
    if (Date.now() < retryAt.current) {
      setError(
        "Bungie is busy. Retry in " +
          Math.ceil((retryAt.current - Date.now()) / 1000) +
          " seconds.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        "/api/destiny/inventory?membership=" + encodeURIComponent(membership),
        { cache: "no-store" },
      );
      if (res.status === 429)
        retryAt.current =
          Date.now() + 1000 * (Number(res.headers.get("Retry-After")) || 30);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Inventory unavailable");
      if (!json.characters.length)
        throw new Error("No Guardians found on this account.");
      setLive(json);
      setStale(false);
    } catch (e) {
      setStale(true);
      setError(
        e instanceof Error ? e.message : "Could not refresh your inventory.",
      );
    } finally {
      setBusy(false);
    }
  }, [membership]);
  useEffect(() => {
    if (!membership) return;
    const id = setTimeout(() => void reload(), 0);
    return () => clearTimeout(id);
  }, [membership, reload]);

  return (
    <div className="planner">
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
          busy={busy}
          reload={reload}
        />
      )}
    </div>
  );
}

// Short labels fit five tabs across a 320 px phone.
const views = [
  ["planner", "Planner", "Planner"],
  ["inventory", "Inventory", "Gear"],
  ["catalog", "Armory", "Armory"],
  ["library", "Saved builds", "Builds"],
  ["vault-clean", "Vault Clean", "Clean"],
];
const viewIcons = [Grid2X2, Layers, BookOpen, Bookmark, Archive];
type Props = {
  data: Data;
  sample: boolean;
  busy: boolean;
  reload: () => void;
  initial?: string;
  theme?: string;
  signedIn: boolean;
  player?: string;
  stale: boolean;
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
const replacements = "Choose replacements for unavailable items or mods: ";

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
  initial,
  signedIn,
  theme,
  player,
  stale,
}: Props) {
  const background = useBackground(theme);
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
  const draft = useMemo(() => settle(stored, items), [stored, items]);
  // Another subclass in game renames a draft that still has the default name.
  const [named, nameAs] = useState(baseline.name);
  if (named !== baseline.name) {
    nameAs(baseline.name);
    if (!openId && stored.name === named)
      replace({ ...stored, name: baseline.name });
  }
  const [history, setHistory] = useState<Step[]>([]);
  const [view, setView] = useState(
    views.some(([id]) => id === initial) ? initial! : "planner",
  );
  const [panel, setPanel] = useState<Panel>(
    initial === "optimizer" ? "goals" : null,
  );
  const [catalogQuery, searchCatalog] = useState("");
  const [comparison, setComparison] = useState<string>();
  const [browsers, setBrowsers] = useState<
    Record<string, Browse & { slot: string }>
  >({});
  const browserKey = view + ":" + hero;
  const browse = browsers[browserKey] ?? {
    ...defaults,
    slot: view === "planner" ? "Helmet" : "",
  };
  const slot = browse.slot;
  function updateBrowser(change: Partial<typeof browse>) {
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
  const [request, setRequest] = useState<Request>();
  const [name, edit] = useState("");
  const [note, notify] = useState("");
  const [warning, warn] = useState("");
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [ready, libraryReady] = useState(false);
  const [savingDisabled, disableSave] = useState(false);
  const [cachedDrafts, cacheDrafts] = useState<Record<string, Draft>>({});
  const local = useRef<ReturnType<typeof readLocal> | null>(null);
  const [removeId, remove] = useState("");
  const [incoming, queue] = useState<LibraryEntry>();

  const stash = useRef(
    new Map<string, { draft: Draft; id: string; history: Step[] }>(),
  );
  const storage =
    "d2bp:builds:v1:" + data.membershipType + ":" + data.membershipId;
  const {
    tagMap,
    toggleTag,
    ready: tagsReady,
    storageError: tagError,
  } = useItemTags(data);
  // A library refresh never replaces a draft in progress. Detach a changed
  // or deleted entry so the next save cannot recreate or overwrite it.
  const refreshLibrary = useEffectEvent((external: boolean) => {
    if (external)
      setPanel((current) =>
        current === "delete" || current === "save" || current === "replace"
          ? null
          : current,
      );
    try {
      local.current = readLocal(localStorage, storage);
      const latest = loadLibrary(local.current.initial);
      if (external) {
        const altered = (id: string) =>
          !!id &&
          JSON.stringify(library.find((e) => e.id === id)) !==
            JSON.stringify(latest.find((e) => e.id === id));
        if (altered(openId)) open("");
        setHistory((steps) => detach(steps, altered));
        for (const cached of stash.current.values()) {
          if (altered(cached.id)) cached.id = "";
          cached.history = detach(cached.history, altered);
        }
        notify(
          "Saved builds updated from another tab. Your draft is unchanged.",
        );
      }
      setLibrary(latest);
      disableSave(false);
      libraryReady(true);
    } catch {
      disableSave(true);
      warn("Local saves are unavailable. Existing data has been left intact.");
    }
  });
  useEffect(() => {
    const timer = setTimeout(() => refreshLibrary(false), 0);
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
  const selected = useMemo(
    () => pool.filter((i) => draft.selected[i.slotName] === i.id),
    [pool, draft],
  );
  const armor = useMemo(
    () => selected.filter((i) => i.kind === "armor"),
    [selected],
  );
  const subclass = equipped.find((i) => i.bucketHash === 3284755031);
  const offset = adjustment(character, equipped);
  const original = totals(equipped, baseline, offset);
  const canPreview =
    preview &&
    !panel &&
    view === "planner" &&
    preview.kind === "armor" &&
    !swapIssue(preview, selected, character.classType, draft) &&
    !selected.includes(preview);
  const shown = canPreview
    ? [...selected.filter((i) => i.slotName !== preview.slotName), preview]
    : selected;
  const points = totals(shown, draft, offset);
  const sets = bonuses(shown);
  const misses = deficits(points, draft.targets);
  const used = new Set(library.flatMap((e) => Object.values(e.draft.selected)));
  const incomplete = SLOTS.filter((s) => !armor.some((i) => i.slotName === s));
  const missing = unresolved(draft, pool, library);
  const changes = selected.filter(
    (i) => baseline.selected[i.slotName] !== i.id || draft.mods[i.id]?.length,
  );
  const unfilled = [...WEAPONS, ...SLOTS].filter((s) => !draft.selected[s]);
  // Slots the draft leaves out, unlike the equipped gear.
  const emptied = unfilled.filter((s) => baseline.selected[s]);
  const changeCount = changes.length + emptied.length;
  const clash = exoticClash(selected);
  const openDraft = savedPlan(openId);
  const dirty = unsaved(stored, openDraft, baseline, items);
  const staleMods = selected.some((i) => !selectedOption(i, draft.mods[i.id]));
  // Old sample builds name mods by numbers that opening translates. Compare with
  // what opening gives, unless something is missing.
  function savedPlan(id: string) {
    const entry = library.find((e) => e.id === id);
    if (!entry) return;
    const { draft, missing } = openBuild(entry, items);
    return missing.length ? entry.draft : draft;
  }
  const storageError =
    "Couldn’t write local storage. Check available space and browser settings.";
  function persist(entries: LibraryEntry[]) {
    try {
      if (!ready || savingDisabled || !local.current) return false;
      // Keep exactly what a later read returns, so comparing the two in
      // refreshLibrary finds real changes only.
      const clean = loadLibrary(JSON.stringify(entries));
      local.current.save(clean);
      setLibrary(clean);
      return true;
    } catch {
      disableSave(true);
      warn(storageError + " Reload if another tab changed your builds.");
      return false;
    }
  }
  // Pass an id when the step also changes which saved build is open.
  function update(next: Draft, id?: string) {
    setHistory((h) => [
      ...h.slice(-29),
      { draft: stored, ...(id != null && { id: openId }) },
    ]);
    // An edit that leaves mods alone keeps the whole plan.
    replace(next.mods === draft.mods ? { ...next, mods: stored.mods } : next);
    if (id != null) open(id);
    peek(undefined);
  }
  function undo() {
    if (!history.length) return;
    const step = undoStep(history[history.length - 1], openId, library);
    replace(step.draft);
    open(step.id);
    setHistory(history.slice(0, -1));
    peek(undefined);
  }
  // Socket choices in item detail that were never applied to the draft.
  const pending = useRef(false);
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
      if (pending.current)
        notify("Preview discarded. Your draft is unchanged.");
      pending.current = false;
      keepFocus();
      const v = new URLSearchParams(location.search).get("view") || "planner";
      setView(views.some(([k]) => k === v) ? v : "planner");
      peek(undefined);
      setPanel(null);
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  // Item detail adds a history entry, so leave through it or Back goes dead.
  function closePanel() {
    if (window.history.state?.gearDetail) window.history.back();
    else setPanel(null);
  }
  function nav(id: string) {
    pending.current = false;
    keepFocus();
    setView(id);
    peek(undefined);
    setPanel(null);
    window.history[
      window.history.state?.gearDetail || view === id
        ? "replaceState"
        : "pushState"
    ](
      { ...window.history.state, gearDetail: false, armory: false },
      "",
      id === "planner" ? "/" : "/?view=" + id,
    );
    window.scrollTo(0, 0);
  }
  function switchHero(id: string) {
    if (id === hero) return;
    stash.current.set(hero, { draft: stored, id: openId, history });
    cacheDrafts((map) => ({ ...map, [hero]: draft }));
    selectHero(id);
    const cached = stash.current.get(id);
    replace(
      cached?.draft ??
        baseDraft(
          items,
          characters.find((c) => c.id === id)!,
          sample,
        ),
    );
    open(cached?.id ?? "");
    setHistory(cached?.history ?? []);
    warn("");
    peek(undefined);

    setPanel(null);
  }
  function inspect(i: Item, other?: string) {
    window.history.pushState(
      { ...window.history.state, gearDetail: true },
      "",
      location.href,
    );
    setComparison(other);
    peek(undefined);
    focusItem(i);
    setPanel("inspect");
  }
  function pick(s: string) {
    setSlot(s);
    peek(undefined);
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
  function run(d: Draft, tryId?: string) {
    setRequest({
      items: pool.filter((i) => i.kind === "armor"),
      draft: settle(d, items),
      cls: character.classType,
      character: hero,
      offset,
      excluded: pool
        .filter((i) => tagMap[i.id]?.includes("slop"))
        .map((i) => i.id),
      tryId,
    });
    setPanel("results");
  }
  function apply(m: Match) {
    if (!m.ids.every((id) => pool.some((i) => i.id === id))) {
      closePanel();
      notify("Your inventory changed during the search. Optimize again.");
      return;
    }
    update(applyMatch(stored, m, pool));
    nav("planner");
    notify("Armor added to your draft");
  }
  function save(copy = false) {
    // A refresh can land while the dialog is open.
    if (!name.trim() || problem) return;
    const current = library.find(
      (e) => e.id === openId && e.character === hero,
    );
    const id = copy || !current ? crypto.randomUUID() : current.id;
    // The whole plan, including mods that are in game already.
    const next = { ...stored, name: name.trim() };
    const entry = snapshot(
      id,
      next,
      selected,
      hero,
      data.manifestVersion,
      subclass?.name,
    );
    if (persist([entry, ...library.filter((e) => e.id !== id)])) {
      replace(next);
      open(id);
      notify("Build saved on this device");
      setPanel(null);
    } else setPanel(null);
  }
  function exportFile(text: string, file: string) {
    const url = URL.createObjectURL(
      new Blob([text], { type: "application/json" }),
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
    const previous = c.id === hero ? stored : stash.current.get(c.id)?.draft;
    const source = savedPlan(
      (c.id === hero ? openId : stash.current.get(c.id)?.id) ?? "",
    );
    if (
      !replaceDraft &&
      previous &&
      unsaved(previous, source, baseDraft(items, c, sample), items)
    ) {
      queue(entry);
      setPanel("replace");
      return;
    }
    switchHero(c.id);
    const { draft: next, missing } = openBuild(entry, items);
    const now = activeSubclass(items, c.id);
    const changed = drift(entry, data.manifestVersion, now);
    warn(
      missing.length
        ? replacements + missing.join(", ") + "."
        : [
            changed.definitions &&
              "Game definitions changed since this build was saved.",
            changed.subclass &&
              "Stats use your current subclass" +
                (now ? ", " + now : "") +
                (entry.subclass ? ". Saved with " + entry.subclass : "") +
                ".",
          ]
            .filter(Boolean)
            .join(" "),
    );
    setHistory([]);
    replace(next);
    open(missing.length ? "" : entry.id);
    nav("planner");
  }
  function renderSlot(s: string) {
    const item = shown.find((i) => i.slotName === s);
    return (
      <GearSlot
        key={s}
        item={item}
        slot={s}
        active={slot === s}
        pinned={!!item && draft.pins.includes(item.id)}
        status={
          !item
            ? undefined
            : draft.selected[s] !== item.id
              ? "Preview"
              : baseline.selected[s] !== item.id || draft.mods[item.id]?.length
                ? "Draft"
                : undefined
        }
        missing={!item && missing.some((m) => m.slot === s)}
        onInspect={() => item && inspect(item)}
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
        ? swapIssue(i, selected, character.classType, draft)
        : "Not in your latest inventory",
      tags: tagMap[i.id] ?? [],
      toggle: tagsReady
        ? (t: Parameters<typeof toggleTag>[1]) => toggleTag(i.id, t)
        : undefined,
      swap: (picks: Mod[]) => {
        update(place(stored, i, pool, picks, openDraft));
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
            ? draft
            : place(stored, i, pool, [], openDraft);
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
      exclude: () => {
        const excluded = draft.excluded.includes(i.id);
        update({
          ...draft,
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
      },
      tryPiece: () => {
        if (pending.current) notify("Preview discarded");
        pending.current = false;
        run(draft, i.id);
      },
    };
  }
  // Keyed, so crossing the phone width moves these and keeps focus.
  const stage = (
    <div key="stage" className="stage">
      <Stage3D
        key={hero}
        theme={background.active}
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
        <Subclass item={subclass} onPick={() => setPanel("subclass")} />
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
      <span className="quick-stats" aria-hidden="true">
        {order.map((i) => (
          <span key={i} data-short={points[i] < draft.targets[i] || undefined}>
            <StatIcon index={i} />
            <b>{points[i]}</b>
          </span>
        ))}
      </span>
      <button className="primary" onClick={() => run(draft)}>
        <Sparkles size={16} aria-hidden="true" />
        Optimize
      </button>
    </div>
  );
  const isVault = view === "vault-clean";
  const activeSets = sets.filter((s) =>
    s.perks.some((p) => p.requiredCount <= s.count),
  );
  // Saving now would drop what a saved build needs to find these again.
  const partial = incomplete.length > 0 || staleMods;
  const problem = partial || missing.length > 0 || !!clash;
  const missingNames = missing
    .map((m) => m.name ?? m.slot.replace(" Weapons", "") + " item")
    .join(", ");
  const missedSets = Object.entries(draft.sets).filter(
    ([n, count]) => (sets.find((s) => s.name === n)?.count ?? 0) < count,
  );
  const focused = focus && selected.find((i) => i.slotName === focus.slotName);
  const protectedBy = new Map<string, string[]>();
  function protect(id: string, why: string) {
    protectedBy.set(id, [...(protectedBy.get(id) ?? []), why]);
  }
  for (const id of data.loadoutItems ?? []) protect(id, "In-game loadout");
  for (const e of library)
    for (const id of Object.values(e.draft.selected))
      protect(id, "Saved · " + e.draft.name);
  for (const [owner, d] of Object.entries({ ...cachedDrafts, [hero]: draft })) {
    for (const id of Object.values(d.selected))
      protect(id, owner === hero ? "In draft" : "Other draft");
    for (const id of d.pins) protect(id, "Pinned");
  }
  const copies = new Map<number, Item[]>();
  for (const i of pool)
    copies.set(i.itemHash, [...(copies.get(i.itemHash) ?? []), i]);
  function identify(i: Item) {
    const owner =
      characters.find((c) => c.id === i.characterId)?.className ??
      (i.location === "vault" ? "Vault" : i.className);
    const siblings = copies.get(i.itemHash) ?? [];
    return (
      owner +
      (siblings.length > 1 ? " · Copy " + (siblings.indexOf(i) + 1) : "")
    );
  }
  const gear = (
    <Inventory
      key={view + hero}
      items={pool}
      inspect={inspect}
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
        !!data.partial ||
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
      fullscreen={view !== "planner"}
    />
  );
  return (
    <>
      <a className="skip" href="#planner-content">
        Skip to content
      </a>
      <header className="planner-top">
        <div className="planner-wrap top-row">
          <button className="wordmark" onClick={() => nav("planner")}>
            <Image src="/icon.svg" width={34} height={34} alt="" />
            <span>
              D2 <b>Build Planner</b>
            </span>
          </button>
          <nav aria-label="Main">
            {views.map(([id, label, short], i) => {
              const Glyph = viewIcons[i];
              return (
                <button
                  key={id}
                  onClick={() => nav(id)}
                  aria-current={view === id ? "page" : undefined}
                >
                  <Glyph size={17} aria-hidden="true" />
                  <span className="long">{label}</span>
                  <span className="short">{short}</span>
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
                  onClick={reload}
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
      <div
        className="planner-wrap planner-body"
        data-view={view}
        id="planner-content"
        tabIndex={-1}
      >
        <div className={view === "planner" ? "observatory" : "desk"}>
          <div className="title-row">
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
                <span
                  className="sync"
                  data-tone={
                    sample ? "sample" : stale || data.partial ? "warn" : "good"
                  }
                >
                  {sample
                    ? "Sample data"
                    : busy
                      ? "Refreshing…"
                      : stale
                        ? "Last sync"
                        : data.partial
                          ? "Partial sync"
                          : "Synced"}
                  {!sample && !busy && (
                    <span className={stale ? undefined : "long"}>
                      {new Date(data.fetchedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </span>
                {view === "planner" && <Themes {...background} />}
              </div>
              {view === "planner" ? (
                <div className="build-title">
                  <button
                    className="project-name"
                    title="Rename build"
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
                    data-missing={missing.length > 0 || undefined}
                  >
                    {missing.length > 0
                      ? "Gear missing"
                      : dirty
                        ? "Unsaved draft"
                        : openId
                          ? "Saved"
                          : unfilled.length > 0
                            ? "Incomplete gear"
                            : "Equipped gear"}
                  </span>
                </div>
              ) : (
                <h1>{views.find(([id]) => id === view)?.[1]}</h1>
              )}
            </div>
            {view === "planner" && (
              <div className="title-actions">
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
                  aria-label={
                    "Compare build with equipped" +
                    (changeCount ? " · " + changeCount + " changed" : "")
                  }
                  onClick={() => setPanel("compare")}
                >
                  <Scale size={16} aria-hidden="true" />
                  <span>
                    Compare<span className="long"> build</span>
                  </span>
                  {changeCount > 0 && (
                    <span className="count">{changeCount}</span>
                  )}
                </button>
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
              </div>
            )}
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
                {missing.length > 0
                  ? "Not in your latest inventory: " +
                    missingNames +
                    ". " +
                    (signedIn ? "Refresh to look again, choose" : "Choose") +
                    " a replacement, or reset. Saving is off until then, so no saved item is lost."
                  : clash
                    ? "Only one Exotic " +
                      (clash.kind === "weapon" ? "weapon" : "armor piece") +
                      " can be equipped. Replace " +
                      clash.names.join(" or ") +
                      " before saving."
                    : problem
                      ? !warning.startsWith(replacements) &&
                        "Incomplete gear or unavailable mods. Select replacement pieces or reset."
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
          {view === "planner" && (
            <div className="workspace">
              {phone ? [quickbar, stage] : [stage, quickbar]}
              <aside className="stats-pane" aria-label="Armor stats">
                <div className="rule">
                  <h2>Armor stats</h2>
                  <button
                    className="text-link"
                    onClick={() => setPanel("goals")}
                  >
                    <SlidersHorizontal size={15} aria-hidden="true" />
                    Edit targets
                  </button>
                </div>
                <StatBar
                  stats={points}
                  base={canPreview ? totals(selected, draft, offset) : original}
                  targets={draft.targets}
                  edit={() => setPanel("goals")}
                />
                <div
                  className="stat-status"
                  aria-live="polite"
                  data-tone={
                    canPreview
                      ? "preview"
                      : partial || misses.length || missedSets.length
                        ? "short"
                        : undefined
                  }
                >
                  {canPreview ? (
                    "Preview · " + preview.name
                  ) : partial ? (
                    "Partial totals"
                  ) : misses.length || missedSets.length ? (
                    [
                      ...misses,
                      ...missedSets.map(([n, c]) => n + " ×" + c + " needed"),
                    ].join(" · ")
                  ) : draft.targets.some(Boolean) ||
                    Object.values(draft.sets).some(Boolean) ? (
                    <>
                      <Check size={14} aria-hidden="true" /> Targets met
                    </>
                  ) : (
                    "Set minimums to guide the search"
                  )}
                  {points.some((n) => n > 200) && " · Over cap"}
                  {!sample && " · Estimated"}
                </div>
                <button className="primary optimize" onClick={() => run(draft)}>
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
        {view === "catalog" ? (
          <Armory
            key={catalogQuery}
            draft={draft}
            items={pool}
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
              entries={library}
              items={items}
              characters={characters}
              activeId={openId}
              sample={sample}
              readOnly={savingDisabled}
              manifestVersion={data.manifestVersion}
              onOpen={load}
              onExport={(entry) =>
                exportFile(JSON.stringify(entry, null, 2), "d2-build.json")
              }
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
          gear
        )}
        <footer>
          Independent Destiny 2 companion · Game data and icons © Bungie
          <span>
            {sample
              ? "Sample rolls · 3D appearance is approximate"
              : "Read-only · Estimated totals and appearance"}
          </span>
        </footer>
      </div>
      {note && (
        <div className="toast" role="status">
          <Check size={16} />
          {note}
        </div>
      )}
      {panel === "inspect" && focus && (
        <Inspector
          key={focus.id}
          item={items.find((i) => i.id === focus.id) ?? focus}
          compareId={comparison}
          identify={identify}
          offset={offset}
          close={closePanel}
          onPreview={(changed) => {
            pending.current = changed;
          }}
          current={focused}
          draft={draft}
          all={pool}
          used={library
            .filter((e) => Object.values(e.draft.selected).includes(focus.id))
            .map((e) => e.draft.name)}
          actions={itemActions}
        />
      )}
      {panel && panel !== "inspect" && (
        <Modal
          key={panel}
          title={
            {
              goals: "Armor targets",
              results: request?.tryId ? "Try this piece" : "Armor combinations",
              save: "Save build",
              rename: "Rename build",

              compare: "Equipped vs draft",

              subclass: "Active subclass",
              sets: "Set bonuses",
              reset: "Reset build?",
              delete: "Delete saved build?",
              replace: "Replace your unsaved draft?",
            }[panel]
          }
          close={closePanel}
          wide={panel === "results" || panel === "compare"}
        >
          {(panel === "save" || panel === "rename") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (panel === "save") save();
                else {
                  update({ ...draft, name: name.trim() });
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
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              {panel === "save" && (
                <p className="quiet">
                  Stored on this device in your {sample ? "sample" : "account"}{" "}
                  library. Your in-game loadouts won’t change.
                </p>
              )}
              <div className="buttons">
                {panel === "save" && openId && (
                  <button
                    type="button"
                    className="ghost"
                    disabled={!name.trim() || problem}
                    onClick={() => save(true)}
                  >
                    <Copy size={16} />
                    Save copy
                  </button>
                )}
                <button
                  className="primary"
                  disabled={!name.trim() || (panel === "save" && problem)}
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
                {characters.find((c) => c.id === incoming.character)?.className}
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
                  onClick={() => {
                    if (
                      library.some((e) => e.id === removeId) &&
                      persist(library.filter((e) => e.id !== removeId))
                    ) {
                      if (removeId === openId) open("");
                      for (const cached of stash.current.values())
                        if (cached.id === removeId) cached.id = "";
                      notify("Local copy removed");
                    }
                    setPanel(null);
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
                Restore equipped gear and clear your targets, exclusions and
                pins? Saved builds stay in your library.
              </p>
              <div className="buttons">
                <button className="ghost" onClick={() => setPanel(null)}>
                  Cancel
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    update(baseline, "");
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
              draft={draft}
              plan={stored}
              current={totals(selected, draft, offset)}
              items={pool}
              onSave={(d, search) => {
                // Only turning the option off clears mods. The form says so.
                // The form copied the draft when it opened, so take mods from
                // the current plan.
                const next = {
                  ...d,
                  mods:
                    draft.allowMods && !d.allowMods
                      ? weaponMods(stored)
                      : stored.mods,
                };
                update(next);
                if (search) run(next);
                else closePanel();
              }}
            />
          )}
          {panel === "results" && request && (
            <Results
              request={request}
              equipped={original}
              current={totals(selected, draft, offset)}
              draft={stored}
              selected={armor}
              close={closePanel}
              edit={() => setPanel("goals")}
              apply={apply}
            />
          )}
          {panel === "subclass" && (
            <>
              <h3>{subclass?.name ?? "Unknown subclass"}</h3>
              <p className="quiet">
                Your subclass stays as it is in game. These points are the
                difference between your equipped armor and your character’s
                totals.
              </p>
              <div className="offsets">
                {order.map((i) => (
                  <span key={i}>
                    <StatIcon index={i} />
                    {STATS[i]}
                    <b>
                      {offset[i] > 0 ? "+" : ""}
                      {offset[i]}
                    </b>
                  </span>
                ))}
              </div>
              <ul className="sub-plugs" role="list">
                {subclass?.sockets
                  .filter((s) => s.isVisible && s.isEnabled)
                  .map((s) => (
                    <li key={s.index}>
                      <GameImage path={s.icon} />
                      {s.name}
                    </li>
                  ))}
              </ul>
            </>
          )}
          {panel === "compare" && (
            <BuildDiff
              columns={[
                ["Equipped", original],
                ["Draft", totals(selected, draft, offset)],
              ]}
              targets={draft.targets}
            >
              <div className="rule">
                <h3>Changes to make in game</h3>
                <span>
                  {changeCount ||
                    (missing.length || unfilled.length ? "Unknown" : "None")}
                </span>
              </div>
              {missing.length > 0 && (
                <p className="negative">
                  Not in your latest inventory: {missingNames}. This list and
                  these totals leave them out.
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
                !missing.length &&
                !unfilled.length && (
                  <p className="quiet">
                    Your draft matches your equipped gear.
                  </p>
                )
              ) : (
                <ul className="piece-list" role="list">
                  {changes.map((i) => {
                    const was = equipped.find((e) => e.slotName === i.slotName);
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
                <button className="ghost" onClick={() => setPanel("goals")}>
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
