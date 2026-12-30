import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ArrowLeft, RotateCcw, Undo2, X } from "lucide-react";
import {
  abilityCatalog as catalog,
  type Role,
  type Socket,
} from "@/lib/planner/abilities";
import type { ArmorGoals, Item } from "@/lib/planner/model";
import {
  elementOf,
  equippedWarning,
  outdated,
  snapshot,
  socketName,
  type Totals,
} from "./ability-view";
import type { AbilityTab } from "./ability-state";
import { arrows, Glyph, Pips, useNarrow, type Board } from "./ability-parts";
import { SocketOptions, SocketTile } from "./ability-socket";
import { ArtifactBoard, PerkDetail, pointsText } from "./artifact-planner";
import { AdviceCard, AdviceTab, Problems, topAdvice } from "./build-advice";
import { useFragmentSuggestions } from "./fragment-suggestions";
import { AbilityStats, CurrentStats, StatsTab } from "./ability-stats";
import { useDialog } from "./parts";

export type PlannerProps = {
  board: Board | null;
  classType: number;
  equippedItem?: Item;
  totals: Totals;
  goals: ArmorGoals;
  recheck: ReactNode;
  // What the last change did, for the status line.
  said: string;
  tab: AbilityTab;
  setTab: (tab: AbilityTab) => void;
  choose: (hash: number) => void;
  undo?: () => void;
  reset?: () => void;
  editGoals: () => void;
  close: () => void;
};

const inRole =
  (...roles: Role[]) =>
  (s: Socket) =>
    roles.includes(s.role);

function Sheet({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useDialog();
  return (
    <dialog
      ref={ref}
      className="ability-sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <Inspector title={title} close={close}>
        {children}
      </Inspector>
    </dialog>
  );
}
function Inspector({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close?: () => void;
}) {
  return (
    <div className="inspector">
      <header>
        <h3 tabIndex={-1}>{title}</h3>
        {close && (
          <button
            className="subtle square"
            aria-label="Close choices"
            onClick={close}
          >
            <X size={19} />
          </button>
        )}
      </header>
      <div className="inspector-scroll">{children}</div>
    </div>
  );
}

// The choices come after the whole board in the page. The keyboard goes
// straight there, and Escape goes back to the slot.
function useAside() {
  const ref = useRef<HTMLElement>(null);
  const from = useRef<HTMLElement>(null);
  return {
    enter(e: MouseEvent<HTMLElement>) {
      from.current = e.currentTarget;
      if (e.detail) return;
      requestAnimationFrame(() => {
        const box = ref.current;
        const row = box?.querySelector<HTMLElement>(
          ".option-row[tabindex='0']",
        );
        (row ?? box?.querySelector("h3"))?.focus({ preventScroll: true });
      });
    },
    props: {
      ref,
      onKeyDown(e: KeyboardEvent) {
        if (e.key !== "Escape" || !from.current?.isConnected) return;
        e.preventDefault();
        e.stopPropagation();
        from.current.focus();
      },
    },
  };
}

function SubclassTab({
  board,
  totals,
  goals,
  editGoals,
  setTab,
}: PlannerProps & { board: Board }) {
  const { plan, evaluation } = board;
  const { sockets } = catalog.subclasses[plan.subclassHash];
  const narrow = useNarrow();
  const [slot, setSlot] = useState<number>();
  const aside = useAside();
  // The choices for one slot are always in view on a wide screen.
  const active =
    sockets.find((s) => s.index === slot) ??
    (narrow
      ? undefined
      : (sockets.find((s) =>
          evaluation.issues.some((i) => i.index === s.index),
        ) ?? sockets.find(inRole("super"))));
  const suggestions = useFragmentSuggestions({
    board,
    totals,
    goals,
    editGoals,
  });
  const { used, capacity, remaining } = evaluation.fragments!;
  const filled = (s: Socket) => plan.sockets[s.index] !== undefined;
  const fragments = sockets.filter(inRole("fragment"));
  const transcendence = sockets.filter(
    inRole("transcendence", "transcendenceGrenade"),
  );
  // Fragments can sit in any slot. Only as many empty ones open as there are
  // points left.
  const free = new Set(
    fragments
      .filter((s) => !filled(s))
      .slice(0, Math.max(0, remaining))
      .map((s) => s.index),
  );
  const tile = (s: Socket) => (
    <SocketTile
      key={s.index}
      board={board}
      socket={s}
      active={active?.index === s.index}
      open={(e) => {
        setSlot(s.index);
        aside.enter(e);
      }}
      room={free.has(s.index)}
    />
  );
  const title =
    active && socketName(catalog.subclasses[plan.subclassHash], active.index);
  const options = active && (
    <SocketOptions
      key={active.index}
      board={board}
      socket={active}
      done={narrow ? () => setSlot(undefined) : undefined}
    />
  );
  const top = topAdvice(evaluation.recommendations, 3);
  return (
    <div className="ability-columns">
      <div className="ability-board">
        <Problems board={board} tab="subclass" go={setTab} />
        <div className="kit">
          {sockets.filter(inRole("super")).map(tile)}
          {transcendence.length > 0 && (
            <section className="kit-prism" aria-label="Transcendence">
              <div className="rule">
                <h3>Transcendence</h3>
              </div>
              <div className="kit-pair">{transcendence.map(tile)}</div>
            </section>
          )}
          <section className="kit-abilities" aria-label="Abilities">
            <div className="rule">
              <h3>Abilities</h3>
            </div>
            <div className="kit-rest">
              {sockets
                .filter(inRole("classAbility", "movement", "melee", "grenade"))
                .map(tile)}
            </div>
          </section>
          <section className="kit-aspects" aria-label="Aspects">
            <div className="rule">
              <h3>Aspects</h3>
            </div>
            <ul className="aspects" role="list">
              {sockets.filter(inRole("aspect")).map(tile)}
            </ul>
          </section>
          <section className="kit-fragments" aria-label="Fragments">
            <div className="rule">
              <h3>Fragments</h3>
              <span
                className="fragment-points"
                data-over={remaining < 0 || undefined}
              >
                <Pips used={used} capacity={capacity} />
                {used} of {capacity} points
                {remaining < 0
                  ? " · " + -remaining + " over"
                  : " · " + remaining + " left"}
              </span>
              {suggestions.button}
            </div>
            {suggestions.panel}
            <ul className="fragments" role="list">
              {fragments.map(tile)}
            </ul>
            {evaluation.stats?.sources.some((s) => s.conditional) && (
              <p className="quiet">* Applies only under a condition in game.</p>
            )}
          </section>
        </div>
        <section aria-label="Planned stats">
          <div className="rule">
            <h3>Stats with this plan</h3>
            <button className="text-link" onClick={() => setTab("stats")}>
              Details
            </button>
          </div>
          <AbilityStats board={board} totals={totals} />
        </section>
        {top.length > 0 && (
          <section aria-label="Top advice">
            <div className="rule">
              <h3>Advice for this setup</h3>
              <button className="text-link" onClick={() => setTab("advice")}>
                See all {evaluation.recommendations.length}
              </button>
            </div>
            <ul className="advice-list" role="list">
              {top.map((rec) => (
                <AdviceCard key={rec.id} rec={rec} board={board} />
              ))}
            </ul>
          </section>
        )}
      </div>
      {active &&
        (narrow ? (
          <Sheet title={title!} close={() => setSlot(undefined)}>
            {options}
          </Sheet>
        ) : (
          <aside aria-label="Choices" {...aside.props}>
            <Inspector title={title!}>{options}</Inspector>
          </aside>
        ))}
    </div>
  );
}

function ArtifactTab({ board, setTab }: PlannerProps & { board: Board }) {
  const narrow = useNarrow();
  const [hash, select] = useState<number>();
  const aside = useAside();
  const shown =
    hash &&
    board.evaluation.artifact?.tiers.some((t) =>
      t.perks.some((p) => p.hash === hash),
    )
      ? hash
      : narrow
        ? undefined
        : board.evaluation.artifact?.tiers[0]?.perks[0]?.hash;
  const detail = !board.lastKnownOnly && shown && (
    <PerkDetail
      board={board}
      hash={shown}
      done={narrow ? () => select(undefined) : undefined}
    />
  );
  return (
    <div className="ability-columns">
      <div className="ability-board">
        {!board.lastKnownOnly && (
          <Problems board={board} tab="artifact" go={setTab} />
        )}
        <ArtifactBoard
          board={board}
          selected={shown}
          select={(perk, e) => {
            select(perk);
            aside.enter(e);
          }}
        />
      </div>
      {detail &&
        (narrow ? (
          <Sheet title="Artifact perk" close={() => select(undefined)}>
            {detail}
          </Sheet>
        ) : (
          <aside aria-label="Artifact perk" {...aside.props}>
            <Inspector title="Artifact perk">{detail}</Inspector>
          </aside>
        ))}
    </div>
  );
}

export function AbilityPlanner(props: PlannerProps) {
  const { board, classType, equippedItem, tab, setTab, said } = props;
  const ref = useDialog();
  const body = useRef<HTMLDivElement>(null);
  const hash = board?.plan.subclassHash;
  const family = Object.values(catalog.subclasses).filter(
    (s) => s.classType === classType,
  );
  const sub = hash ? catalog.subclasses[hash] : undefined;
  const element = hash ? elementOf(hash) : "";
  const evaluation = board?.evaluation;
  const recs = evaluation?.recommendations ?? [];
  const bad = recs.filter((r) => r.status === "mismatch").length;
  // A control that goes with the change it made would drop focus to the page.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && document.activeElement === document.body)
      body.current?.focus({ preventScroll: true });
  }, [ref, board?.plan]);
  // Tabs differ in length, so each one starts at its top. On a phone the header
  // scrolls with them and stays out of view.
  useEffect(() => {
    const box = body.current;
    const scroller = box?.parentElement;
    if (!box || !scroller) return;
    box.scrollTo?.(0, 0);
    const top =
      box.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (top < 46) scroller.scrollBy?.(0, top - 46);
  }, [tab]);
  const tabs: [AbilityTab, string, ReactNode][] = [
    ["subclass", "Subclass", null],
    [
      "artifact",
      "Artifact",
      board?.lastKnownOnly
        ? board.lastKnown?.active.perkHashes.length || null
        : evaluation?.artifact?.pointsUsed || null,
    ],
    ["advice", "Advice", recs.length || null],
    ["stats", "Stats", null],
  ];
  return (
    <dialog
      ref={ref}
      className="ability-screen"
      data-element={element.toLowerCase() || undefined}
      aria-labelledby="ability-title"
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
    >
      <div className="ability-page">
        <header className="ability-top">
          <button
            className="ghost back"
            aria-label="Back to build"
            onClick={props.close}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            <span>Build</span>
          </button>
          <div className="ability-title">
            {sub && <Glyph icon={sub.icon} name={sub.name} shape="diamond" />}
            <div>
              <h2 id="ability-title">{sub?.name ?? "Choose a subclass"}</h2>
              <small>
                {sub &&
                  (equippedItem?.itemHash === hash
                    ? "Equipped subclass"
                    : equippedItem
                      ? "Planned subclass, not equipped"
                      : "Planned subclass")}
              </small>
            </div>
          </div>
          <div className="ability-tools">
            <button
              className="subtle square"
              title="Undo ability change"
              aria-label="Undo ability change"
              aria-disabled={!props.undo || undefined}
              onClick={props.undo}
            >
              <Undo2 size={18} />
            </button>
            <button
              className="subtle square"
              title={board?.equipped ? "Reset to equipped" : "Reset plan"}
              aria-label={board?.equipped ? "Reset to equipped" : "Reset plan"}
              aria-disabled={!props.reset || undefined}
              onClick={props.reset}
            >
              <RotateCcw size={17} />
            </button>
          </div>
        </header>
        <div className="ability-scroll">
          <div
            className="subclasses"
            role="group"
            aria-label="Subclass"
            onKeyDown={arrows("button")}
          >
            {family.map((s) => (
              <button
                key={s.hash}
                aria-pressed={s.hash === hash}
                data-element={elementOf(s.hash).toLowerCase()}
                aria-label={
                  s.name +
                  (equippedItem?.itemHash === s.hash ? " · Equipped" : "")
                }
                title={s.name}
                onClick={() => s.hash !== hash && props.choose(s.hash)}
              >
                <Glyph icon={s.icon} name={s.name} />
                <span>{s.name}</span>
                {equippedItem?.itemHash === s.hash && <small>Equipped</small>}
              </button>
            ))}
          </div>
          <div
            className="ability-tabs"
            role="tablist"
            aria-label="Build planning"
            onKeyDown={arrows("[role=tab]")}
          >
            {tabs.map(([id, label, count]) => (
              <button
                key={id}
                role="tab"
                id={"ability-tab-" + id}
                aria-selected={tab === id}
                aria-controls="ability-panel"
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
              >
                {label}
                {count !== null && (
                  <span
                    className="count"
                    data-tone={id === "advice" && bad ? "bad" : undefined}
                  >
                    {count}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div
            ref={body}
            className="ability-body"
            id="ability-panel"
            role="tabpanel"
            tabIndex={-1}
            aria-labelledby={"ability-tab-" + tab}
          >
            {!board || !evaluation ? (
              <>
                <p className="hint">
                  {equippedItem
                    ? "This subclass isn’t in the ability catalog. Pick one above to plan it."
                    : "Your equipped subclass isn’t in this sync. Pick one above to plan it."}
                </p>
                {tab === "stats" && (
                  <CurrentStats
                    rows={props.totals.rows}
                    recheck={props.recheck}
                  />
                )}
              </>
            ) : !evaluation.selected ? (
              <Problems board={board} go={setTab} />
            ) : (
              <>
                {!board.equipped && tab !== "advice" && (
                  <p className="hint">
                    {!equippedItem
                      ? "Your equipped subclass isn’t in this sync, so nothing here is marked as equipped."
                      : equippedItem.itemHash !== hash
                        ? "You have " +
                          equippedItem.name +
                          " equipped in game, so nothing here is marked as equipped."
                        : outdated(board.context.equipped?.manifestVersion)
                          ? "The ability catalog (snapshot " +
                            snapshot +
                            ") is from another game version than your gear, so your equipped setup can’t be checked."
                          : equippedWarning(board.context.equipped) +
                            " Readable choices are shown where available. Refresh before using planned totals."}
                  </p>
                )}
                {tab === "subclass" ? (
                  <SubclassTab key={hash} {...props} board={board} />
                ) : tab === "artifact" ? (
                  <ArtifactTab {...props} board={board} />
                ) : tab === "advice" ? (
                  <>
                    <Problems board={board} go={setTab} />
                    <AdviceTab board={board} go={setTab} />
                  </>
                ) : (
                  <StatsTab
                    board={board}
                    totals={props.totals}
                    recheck={props.recheck}
                  />
                )}
              </>
            )}
          </div>
        </div>
        <footer className="ability-foot">
          <p role="status">
            {said && <span>{said}</span>}
            {evaluation?.fragments && (
              <span data-bad={evaluation.fragments.remaining < 0 || undefined}>
                Fragments {evaluation.fragments.used} of{" "}
                {evaluation.fragments.capacity}
              </span>
            )}
            {evaluation?.artifact && (
              <span
                data-bad={(evaluation.artifact.remaining ?? 0) < 0 || undefined}
              >
                Artifact{" "}
                {board?.lastKnownOnly
                  ? "unverified"
                  : pointsText(evaluation.artifact)}
              </span>
            )}
            {evaluation && (
              <span data-bad={!!(evaluation.issues.length || bad) || undefined}>
                {evaluation.issues.length
                  ? evaluation.issues.length + " to fix"
                  : bad
                    ? bad + (bad > 1 ? " mismatches" : " mismatch")
                    : evaluation.artifact?.budget === null &&
                        evaluation.artifact.pointsUsed > 0
                      ? "Artifact unverified"
                      : "No conflicts found"}
              </span>
            )}
          </p>
          <p className="quiet">
            Part of your draft. Save the build to keep it. Nothing changes in
            game.
          </p>
        </footer>
      </div>
    </dialog>
  );
}
