"use client";

import Image from "next/image";
import { Stage3D } from "./stage3d";
import { Themes, useBackground } from "./horizon";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  Download,
  Eye,
  FolderOpen,
  Grid2X2,
  Layers,
  Link2,
  LogOut,
  Menu,
  Pencil,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import type { DestinyMembership } from "@/lib/session/session";
import { useItemTags } from "../destiny/use-item-tags";
import { SAMPLE } from "@/lib/planner/sample";
import {
  adjustment,
  applyItem,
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
} from "@/lib/planner/model";
import { loadLibrary, snapshot, restore } from "@/lib/planner/library";
import type { Request, Match } from "@/lib/planner/search";
import { Modal, ClassIcon, GearSlot, Select, StatBar, Subclass } from "./parts";
import { Inventory, Inspector } from "./inventory";
import { Goals, Results } from "./optimize";
import "./planner.css";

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
    } catch (e) {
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
        <div className="notice">
          Choose a linked profile
          {account.accounts.map((a) => (
            <button
              className="outline"
              key={a.membershipId}
              onClick={() => setMembership(a.membershipId)}
            >
              {a.displayName} · Platform {a.membershipType}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div className="notice" role="alert">
          {live ? "Showing last sync. " : ""}
          {error}
          <a href="/api/auth/login">Reconnect</a>
          <button onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      {busy && !live ? (
        <div className="loading-plan">
          <RefreshCw className="spinning" />
          Loading your Guardians and gear…
        </div>
      ) : (
        <Workbench
          key={live?.membershipId ?? "sample"}
          signedIn={account.signedIn}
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

const views = [
  ["planner", "Planner"],
  ["inventory", "Inventory"],
  ["library", "Saved builds"],
  ["vault-clean", "Vault Clean"],
];
const viewIcons = [Grid2X2, Layers, Bookmark, Archive];
type Props = {
  data: Data;
  sample: boolean;
  busy: boolean;
  reload: () => void;
  initial?: string;
  theme?: string;
  signedIn: boolean;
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
  | null;

function Workbench({
  data,
  sample,
  busy,
  reload,
  initial,
  signedIn,
  theme,
}: Props) {
  const background = useBackground(theme);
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
  const [draft, replace] = useState(baseline);
  const [history, setHistory] = useState<Draft[]>([]);
  const [view, setView] = useState(
    views.some(([id]) => id === initial) ? initial! : "planner",
  );
  const [panel, setPanel] = useState<Panel>(
    initial === "optimizer" ? "goals" : null,
  );
  const [mobile, setMobile] = useState(false);
  const [slot, setSlot] = useState(
    initial === "inventory" || initial === "vault-clean" ? "" : "Helmet",
  );
  const [focus, focusItem] = useState<Item>();
  const [preview, peek] = useState<Item>();
  const [request, setRequest] = useState<Request>();
  const [name, edit] = useState("");
  const [note, notify] = useState("");
  const [warning, warn] = useState("");
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [savingDisabled, disableSave] = useState(false);
  const [removeId, remove] = useState("");
  const [openId, open] = useState("");

  const stash = useRef(new Map<string, { draft: Draft; id: string }>());
  const storage =
    "d2bp:builds:v1:" + data.membershipType + ":" + data.membershipId;
  const { tagMap, toggleTag, storageError: tagError } = useItemTags(data);
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        setLibrary(loadLibrary(localStorage.getItem(storage)));
      } catch {
        disableSave(true);
        warn(
          "Local saves are unavailable. Existing data has been left intact.",
        );
      }
    }, 0);
    return () => clearTimeout(id);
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
  const changes = selected.filter(
    (i) => baseline.selected[i.slotName] !== i.id || draft.mods[i.id]?.length,
  );
  const staleMods = armor.some((i) => !selectedOption(i, draft.mods[i.id]));
  const storageError =
    "Couldn’t write local storage. Check available space and browser settings.";
  function persist(entries: LibraryEntry[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(entries));
      setLibrary(entries);
      return true;
    } catch {
      warn(storageError);
      return false;
    }
  }
  function update(next: Draft) {
    setHistory((h) => [...h.slice(-29), draft]);
    replace(next);
    peek(undefined);
  }
  function nav(id: string) {
    setView(id);
    setSlot(id === "planner" ? "Helmet" : "");
    setMobile(false);
    peek(undefined);
    setPanel(null);
    window.history.replaceState(
      null,
      "",
      id === "planner" ? "/" : "/?view=" + id,
    );
    window.scrollTo(0, 0);
  }
  function switchHero(id: string) {
    if (id === hero) return;
    stash.current.set(hero, { draft, id: openId });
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
    setHistory([]);
    warn("");
    peek(undefined);
    setSlot("Helmet");
    setPanel(null);
  }
  function inspect(i: Item) {
    peek(undefined);
    focusItem(i);
    setPanel("inspect");
  }
  function pick(s: string) {
    if (s === slot) {
      const item = selected.find((i) => i.slotName === s);
      if (item) {
        inspect(item);
        return;
      }
    }
    setSlot(s);
    peek(undefined);
    const inventory = document.querySelector(".inventory");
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
      draft: d,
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
    const picked = pool.filter((i) => m.ids.includes(i.id));
    update({
      ...draft,
      mods: m.mods,
      selected: {
        ...draft.selected,
        ...Object.fromEntries(picked.map((i) => [i.slotName, i.id])),
      },
    });
    nav("planner");
    notify("Armor added to your draft");
  }
  function save(copy = false) {
    if (!name.trim()) return;
    const id = copy || !openId ? crypto.randomUUID() : openId;
    const next = { ...draft, name: name.trim() };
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
  function load(entry: LibraryEntry) {
    const c = characters.find((c) => c.id === entry.character);
    if (!c) {
      warn("This Guardian isn’t available.");
      return;
    }
    switchHero(c.id);
    const { draft: next, missing } = restore(entry, items);
    const changed =
      entry.version !== data.manifestVersion ||
      entry.rules !== 1 ||
      entry.subclass !==
        items.find(
          (i) =>
            i.characterId === c.id &&
            i.isEquipped &&
            i.bucketHash === 3284755031,
        )?.name;
    warn(
      missing.length
        ? "Choose replacements for unavailable items or mods: " +
            missing.join(", ")
        : changed
          ? "Definitions or subclass changed. Check the updated stats."
          : "",
    );
    setHistory([]);
    replace(next);
    open(entry.id);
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
        onPick={() => pick(s)}
      />
    );
  }
  const isVault = view === "vault-clean";
  const activeSets = sets.filter((s) =>
    s.perks.some((p) => p.requiredCount <= s.count),
  );
  const problem = incomplete.length > 0 || staleMods;
  const missedSets = Object.entries(draft.sets).filter(
    ([n, count]) => (sets.find((s) => s.name === n)?.count ?? 0) < count,
  );
  const focused = focus && selected.find((i) => i.slotName === focus.slotName);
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
      vault={isVault}
      fullscreen={view !== "planner"}
    />
  );
  return (
    <>
      <header className="planner-top">
        <div className="planner-wrap top-row">
          <button className="wordmark" onClick={() => nav("planner")}>
            <Image src="/icon.svg" width={36} height={34} alt="" />
            <span>
              D2 <b>Build Planner</b>
            </span>
          </button>
          <nav className={mobile ? "opened" : ""}>
            {views.map(([id, label], i) => {
              const Glyph = viewIcons[i];
              return (
                <button
                  key={id}
                  onClick={() => nav(id)}
                  aria-current={view === id ? "page" : undefined}
                >
                  <Glyph size={16} />
                  {label}
                </button>
              );
            })}
          </nav>
          <div className="account-tools">
            {signedIn ? (
              <>
                <button
                  title="Refresh inventory"
                  className="square subtle"
                  onClick={reload}
                  disabled={busy}
                >
                  <RefreshCw className={busy ? "spinning" : ""} size={17} />
                </button>
                <form method="post" action="/api/auth/logout">
                  <button className="outline">
                    <LogOut size={15} />
                    Sign out
                  </button>
                </form>
              </>
            ) : (
              <a className="outline connect" href="/api/auth/login">
                <Link2 size={18} />
                Connect Bungie
              </a>
            )}
            <button
              onClick={() => setMobile(!mobile)}
              className="square subtle mobile-menu"
              aria-label="Navigation"
              aria-expanded={mobile}
            >
              <Menu size={20} />
            </button>
          </div>
        </div>
      </header>
      <div className="planner-wrap planner-body">
        <div className={view === "planner" ? "observatory" : "desk"}>
          <div className="title-row">
            <div className="title-block">
              <div className="meta">
                <Select
                  icon={<ClassIcon cls={character.classType} />}
                  label="Guardian"
                  value={hero}
                  onChange={switchHero}
                >
                  {characters.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.className}
                    </option>
                  ))}
                </Select>
                <span className="meta-divider" />
                {sample ? (
                  <span className="sample-label">Sample build</span>
                ) : (
                  <span>
                    Synced{" "}
                    {new Date(data.fetchedAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
                {view === "planner" && <Themes {...background} />}
              </div>
              <button
                className="project-name"
                onClick={() => {
                  edit(draft.name);
                  setPanel("rename");
                }}
              >
                <h1>{draft.name}</h1>
                <Pencil size={16} />
              </button>
            </div>
            <div className="title-actions">
              <button
                className="subtle square"
                title="Undo"
                aria-label="Undo"
                disabled={!history.length}
                onClick={() => {
                  replace(history[history.length - 1]);
                  setHistory(history.slice(0, -1));
                }}
              >
                <Undo2 size={17} />
              </button>
              <button
                className="subtle square"
                title="Reset build"
                aria-label="Reset build"
                onClick={() => setPanel("reset")}
              >
                <RotateCcw size={16} />
              </button>
              <span className="meta-divider" />
              <button className="outline" onClick={() => setPanel("compare")}>
                <Eye size={17} />
                Compare{changes.length > 0 ? " (" + changes.length + ")" : ""}
              </button>
              <button
                className="primary"
                disabled={savingDisabled || problem}
                onClick={() => {
                  edit(draft.name);
                  setPanel("save");
                }}
              >
                <Bookmark size={16} />
                Save build
              </button>
            </div>
          </div>
          {tagError && (
            <div className="notice">Tags cannot be saved on this device.</div>
          )}
          {(warning ||
            data.partial ||
            data.manifestMissingDefinitionCount > 0 ||
            problem) && (
            <div className="notice">
              {warning ||
                (problem
                  ? "Incomplete gear or unavailable mods. Select replacement pieces or reset."
                  : "Partial inventory or stale definitions. Check Bungie before relying on these results.")}
              {warning && <button onClick={() => warn("")}>Dismiss</button>}
            </div>
          )}
          {view === "planner" && (
            <div className="workspace">
              <section className="stage" aria-label="Draft loadout">
                <div className="weapons">
                  <Subclass
                    item={subclass}
                    onPick={() => setPanel("subclass")}
                  />
                  <h2 className="section-rule">Weapons</h2>
                  {WEAPONS.map(renderSlot)}
                </div>
                <div className="armor-list">
                  <h2 className="section-rule">Armor</h2>
                  <div className="armors">{SLOTS.map(renderSlot)}</div>
                </div>
              </section>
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
              <aside className="stats-pane">
                <div className="stat-header">
                  <h2>Armor stats</h2>
                  <button
                    className="text-link"
                    onClick={() => setPanel("goals")}
                  >
                    <SlidersHorizontal size={15} />
                    Edit targets
                  </button>
                </div>
                <StatBar
                  stats={points}
                  base={canPreview ? totals(selected, draft, offset) : original}
                  targets={draft.targets}
                  edit={() => setPanel("goals")}
                />
                <div className="stat-status" aria-live="polite">
                  {canPreview ? (
                    "Preview · " + preview.name
                  ) : problem ? (
                    "Partial totals"
                  ) : misses.length || missedSets.length ? (
                    [
                      ...misses,
                      ...missedSets.map(([n, c]) => n + " ×" + c + " needed"),
                    ].join("  ·  ")
                  ) : draft.targets.some(Boolean) ||
                    Object.values(draft.sets).some(Boolean) ? (
                    <>
                      <Check size={14} /> Targets met
                    </>
                  ) : (
                    "Set minimums to guide the search"
                  )}
                  {points.some((n) => n > 200) && " · Over cap"}
                  {!sample && " · Estimated"}
                </div>
                <button
                  className="sets-button"
                  onClick={() => setPanel("sets")}
                >
                  <span>Set bonuses</span>
                  <ChevronDown size={16} />
                </button>
                <div className="set-lines">
                  {activeSets.length ? (
                    activeSets.map((s) => (
                      <button key={s.name} onClick={() => setPanel("sets")}>
                        <span className="set-mark">
                          <Layers size={17} />
                        </span>
                        <span>
                          {s.name}
                          <span className="active-perks">
                            {s.perks
                              .filter((p) => p.requiredCount <= s.count)
                              .map((p) => p.name)
                              .join(" · ")}
                          </span>
                        </span>
                        <small>{s.count} pieces</small>
                      </button>
                    ))
                  ) : (
                    <span className="muted">No set bonuses active</span>
                  )}
                </div>
                <button className="primary optimize" onClick={() => run(draft)}>
                  <Sparkles size={17} />
                  Optimize armor
                </button>
              </aside>
            </div>
          )}
        </div>
        {view === "library" ? (
          <section className="inventory">
            <h2>Saved builds</h2>
            <p className="muted">
              {sample ? "Sample library" : "Account library"} · Saved on this
              device
            </p>
            {library.length === 0 ? (
              <div className="blank">
                <FolderOpen /> No saved builds yet.{" "}
                <button className="text-link" onClick={() => nav("planner")}>
                  Back to planner
                </button>
              </div>
            ) : (
              library.map((entry) => (
                <div className="library-row" key={entry.id}>
                  <button onClick={() => load(entry)}>
                    <Bookmark size={17} />
                    <span>
                      <b>{entry.draft.name}</b>
                      <small>
                        {
                          characters.find((c) => c.id === entry.character)
                            ?.className
                        }{" "}
                        · {new Date(entry.saved).toLocaleDateString()}
                      </small>
                    </span>
                  </button>
                  <button
                    className="subtle square"
                    aria-label="Export build"
                    title="Export build"
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob([JSON.stringify(entry, null, 2)], {
                          type: "application/json",
                        }),
                      );
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "d2-build.json";
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  >
                    <Download size={16} />
                  </button>
                  <button
                    className="subtle square"
                    aria-label="Delete saved build"
                    onClick={() => {
                      remove(entry.id);
                      setPanel("delete");
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                  <button className="outline" onClick={() => load(entry)}>
                    Open
                    <ArrowRight size={15} />
                  </button>
                </div>
              ))
            )}
          </section>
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
      {panel && (
        <Modal
          key={panel}
          title={
            {
              goals: "Armor targets",
              results: request?.tryId ? "Try this piece" : "Armor combinations",
              save: "Save build",
              rename: "Rename build",
              inspect: "Item details",
              compare: "Equipped vs draft",

              subclass: "Active subclass",
              sets: "Set bonuses",
              reset: "Reset build?",
              delete: "Delete saved build?",
            }[panel]
          }
          close={() => setPanel(null)}
          wide={panel === "results"}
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
                <p className="muted">
                  Stored on this device in your {sample ? "sample" : "account"}{" "}
                  library. Your in-game loadouts won’t change.
                </p>
              )}
              <div className="buttons">
                {panel === "save" && openId && (
                  <button
                    type="button"
                    className="outline"
                    onClick={() => save(true)}
                  >
                    <Copy size={16} />
                    Save copy
                  </button>
                )}
                <button className="primary" disabled={!name.trim()}>
                  {panel === "rename"
                    ? "Rename"
                    : openId
                      ? "Update build"
                      : "Save build"}
                </button>
              </div>
            </form>
          )}
          {panel === "delete" && (
            <>
              <p>
                Remove this local copy? This leaves your in-game loadouts
                untouched.
              </p>
              <div className="buttons">
                <button className="outline" onClick={() => setPanel(null)}>
                  Cancel
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    if (
                      persist(library.filter((e) => e.id !== removeId)) &&
                      removeId === openId
                    )
                      open("");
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
                <button className="outline" onClick={() => setPanel(null)}>
                  Cancel
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    update(baseline);
                    open("");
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
              items={pool}
              onSave={(d, search) => {
                const next = d.allowMods ? d : { ...d, mods: {} };
                update(next);
                if (search) run(next);
                else setPanel(null);
              }}
            />
          )}
          {panel === "results" && request && (
            <Results
              request={request}
              edit={() => setPanel("goals")}
              apply={apply}
            />
          )}
          {panel === "inspect" && focus && (
            <Inspector
              item={focus}
              current={focused}
              issue={swapIssue(focus, selected, character.classType, draft)}
              draft={draft}
              all={pool}
              tags={tagMap[focus.id] ?? []}
              toggle={(t) => toggleTag(focus.id, t)}
              used={library
                .filter((e) =>
                  Object.values(e.draft.selected).includes(focus.id),
                )
                .map((e) => e.draft.name)}
              swap={() => {
                update(applyItem(draft, focus));
                nav("planner");
                setSlot(focus.slotName);
                notify(focus.name + " added to draft");
              }}
              pin={() => {
                const pinned = draft.pins.includes(focus.id);
                update({
                  ...(!pinned && focus !== focused
                    ? applyItem(draft, focus)
                    : draft),
                  pins: pinned
                    ? draft.pins.filter((id) => id !== focus.id)
                    : [...draft.pins, focus.id],
                  excluded: draft.excluded.filter((id) => id !== focus.id),
                });
                setPanel(null);
                notify(pinned ? "Item unpinned" : "Item pinned");
              }}
              exclude={() => {
                update({
                  ...draft,
                  excluded: draft.excluded.includes(focus.id)
                    ? draft.excluded.filter((id) => id !== focus.id)
                    : [...draft.excluded, focus.id],
                  pins: draft.pins.filter((id) => id !== focus.id),
                });
                setPanel(null);
                notify("Optimizer exclusions updated");
              }}
              tryPiece={() => run(draft, focus.id)}
            />
          )}
          {panel === "subclass" && (
            <>
              <h3>{subclass?.name ?? "Unknown subclass"}</h3>
              <p className="muted">
                The current subclass stays fixed. These adjustments reflect the
                difference between equipped armor and character totals.
              </p>
              <div className="summary">
                {STATS.map((s, i) => (
                  <span key={s}>
                    {s}
                    <b>
                      {offset[i] > 0 ? "+" : ""}
                      {offset[i]}
                    </b>
                  </span>
                ))}
              </div>
              {subclass?.sockets
                .filter((s) => s.isVisible && s.isEnabled)
                .map((s) => (
                  <p key={s.index}>{s.name}</p>
                ))}
            </>
          )}
          {panel === "compare" && (
            <>
              <div className="diff-row">
                <span>Stat</span>
                <span>Equipped</span>
                <span>Draft</span>
                <span>Change</span>
              </div>
              {STATS.map((s, i) => (
                <div key={s} className="diff-row">
                  <span>{s}</span>
                  <span>{original[i]}</span>
                  <b>{points[i]}</b>
                  <span
                    className={
                      points[i] >= original[i] ? "positive" : "negative"
                    }
                  >
                    {points[i] > original[i] ? "+" : ""}
                    {points[i] - original[i]}
                  </span>
                </div>
              ))}
              <h4>Changes to make</h4>
              {!changes.length ? (
                <p className="muted">Your draft matches your equipped gear.</p>
              ) : (
                changes.map((i) => (
                  <div className="plug-line" key={i.id}>
                    <b>
                      {i.slotName} · {i.name}
                    </b>
                    <small>
                      {i.location}
                      {draft.mods[i.id]?.map((m) => " · " + modLabel(i, m))}
                    </small>
                  </div>
                ))
              )}
              <p className="muted">Draft only. No gear has moved.</p>
            </>
          )}

          {panel === "sets" && (
            <>
              {sets.map((s) => (
                <div key={s.name}>
                  <h3>
                    {s.name} · {s.count} pieces
                  </h3>
                  {s.perks.map((p) => (
                    <div key={p.requiredCount} className="plug-line">
                      <b
                        className={
                          s.count >= p.requiredCount ? "positive" : "muted"
                        }
                      >
                        {p.requiredCount} pieces · {p.name}
                      </b>
                      <p>{p.description}</p>
                    </div>
                  ))}
                </div>
              ))}
              <div className="buttons">
                <button className="outline" onClick={() => setPanel("goals")}>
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
