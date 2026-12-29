import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Check, LockKeyhole, Plus, X } from "lucide-react";
import {
  abilityCatalog as catalog,
  editPlan,
  evaluatePlan,
  type Socket,
} from "@/lib/planner/abilities";
import {
  blocked,
  roleNames,
  socketName,
  statChanges,
  statText,
} from "./ability-view";
import {
  arrows,
  Effects,
  Element,
  Glyph,
  Pips,
  Prose,
  type Board,
} from "./ability-parts";

// Compared with the game when the equipped subclass is verified, and with the
// game's own defaults when it isn't. Those must not read as equipped.
function status({ plan, equipped, start }: Board, index: number) {
  const hash = plan.sockets[index];
  if (equipped)
    return equipped.sockets[index] === hash
      ? hash === undefined
        ? ""
        : "Equipped"
      : "Planned";
  return hash === undefined
    ? ""
    : start?.sockets[index] === hash
      ? "Default"
      : "Planned";
}
export function StateMark({ state }: { state: string }) {
  if (!state) return null;
  return (
    <span className="state-mark" data-state={state.toLowerCase()}>
      {state === "Equipped" && (
        <Check size={11} strokeWidth={3.5} aria-hidden="true" />
      )}
      {state}
    </span>
  );
}

export function SocketTile({
  board,
  socket,
  active,
  open,
  room,
}: {
  board: Board;
  socket: Socket;
  active: boolean;
  open: (e: MouseEvent<HTMLElement>) => void;
  // Whether this empty fragment slot can take a fragment now.
  room?: boolean;
}) {
  const { plan, evaluation } = board;
  const { role, index } = socket;
  const button = useRef<HTMLButtonElement>(null);
  const sub = catalog.subclasses[plan.subclassHash];
  const slot = socketName(sub, index);
  const plug = catalog.plugs[plan.sockets[index]];
  const state = status(board, index);
  const problem = evaluation.issues.some((i) => i.index === index);
  const fixed = socket.choices.length === 1 && socket.initial !== null;
  const locked = role === "fragment" && !plug && !room;
  const changes = plug ? statChanges(plug) : [];
  // Aspects and fragments sit in lists under their own heading.
  const row = role === "aspect" || role === "fragment";
  const Tag = row ? "li" : "div";
  return (
    <Tag
      className="socket-tile"
      data-role={role}
      data-active={active || undefined}
      data-state={state.toLowerCase() || undefined}
      data-problem={problem || undefined}
      data-empty={!plug || undefined}
    >
      <button
        ref={button}
        className="socket-open"
        aria-pressed={active}
        aria-disabled={locked || undefined}
        aria-label={[
          slot,
          plug?.name ??
            (locked ? "Locked, needs a fragment point" : "Empty, choose one"),
          plug && changes.map((c) => statText(c.index, c.value)).join(", "),
          fixed ? "Fixed" : "",
          state,
          problem ? "Needs attention" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        onClick={(e) => !locked && open(e)}
      >
        {plug ? (
          <Glyph
            icon={plug.icon}
            name={plug.name}
            shape={role === "super" ? "diamond" : undefined}
          />
        ) : (
          <span
            className="glyph empty"
            data-shape={role === "super" ? "diamond" : undefined}
            aria-hidden="true"
          >
            {locked ? <LockKeyhole size={16} /> : <Plus size={18} />}
          </span>
        )}
        <span className="socket-name">
          {!row && (
            <small>
              {role === "classAbility"
                ? "Class"
                : role === "movement"
                  ? "Move"
                  : roleNames[role]}
            </small>
          )}
          <strong>{plug?.name ?? (locked ? "Locked" : "Choose")}</strong>
          {plug?.capacity != null && (
            <span className="points">
              <Pips used={0} capacity={plug.capacity} />
              <span>{plug.capacity} points</span>
            </span>
          )}
          {changes.length > 0 && (
            <span className="mini-stats">
              {changes.map((c) => (
                <span
                  key={c.index}
                  className={
                    c.conditional
                      ? undefined
                      : c.value > 0
                        ? "positive"
                        : "negative"
                  }
                >
                  {statText(c.index, c.value)}
                  {c.conditional && "*"}
                </span>
              ))}
            </span>
          )}
          {fixed ? <StateMark state="Fixed" /> : <StateMark state={state} />}
        </span>
      </button>
      {row && plug && (
        <button
          className="socket-clear"
          title={"Remove " + plug.name}
          aria-label={"Remove " + plug.name}
          onClick={() => {
            board.apply(
              editPlan(plan, { kind: "socket", index, plugHash: null }),
              plug.name + " removed.",
            );
            // This button goes with the choice it removes.
            button.current?.focus();
          }}
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </Tag>
  );
}

export function SocketOptions({
  board,
  socket,
  done,
}: {
  board: Board;
  socket: Socket;
  done?: () => void;
}) {
  const { plan, equipped, context, evaluation } = board;
  const { index, choices, role } = socket;
  const current = plan.sockets[index];
  const [expanded, expand] = useState<number | undefined>(current);
  const list = useRef<HTMLUListElement>(null);
  const sub = catalog.subclasses[plan.subclassHash];
  const slot = socketName(sub, index);
  const fixed = choices.length === 1 && socket.initial !== null;
  const stop = choices.includes(expanded ?? 0) ? expanded : choices[0];
  // Start at the current choice, not at the top of twenty others. The sheet
  // opens in a layout effect, so this has to come after those.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>("[data-picked]");
    const box = list.current?.closest<HTMLElement>(".inspector-scroll");
    if (row && box)
      box.scrollTop = Math.max(
        0,
        row.getBoundingClientRect().top - box.getBoundingClientRect().top - 60,
      );
  }, []);
  return (
    <>
      <p className="quiet">
        {fixed
          ? "This subclass always uses this ability."
          : choices.length + " in the catalog. Your unlocks can’t be checked."}
      </p>
      <ul
        ref={list}
        className="option-list"
        role="list"
        aria-label={slot + " choices"}
        onKeyDown={arrows(".option-row")}
      >
        {choices.map((hash) => {
          const plug = catalog.plugs[hash];
          const picked = hash === current;
          const why = blocked(plan, socket, hash, evaluation.fragments);
          const isOpen = expanded === hash;
          const tags = [
            picked && !fixed ? "In plan" : "",
            equipped?.sockets[index] === hash ? "Equipped" : "",
          ].filter(Boolean);
          const edit = { kind: "socket", index, plugHash: hash } as const;
          const next = isOpen && !picked ? editPlan(plan, edit) : null;
          return (
            <li
              key={hash}
              data-picked={picked || undefined}
              data-blocked={!!why || undefined}
              data-open={isOpen || undefined}
            >
              <button
                className="option-row"
                aria-expanded={isOpen}
                tabIndex={hash === stop ? 0 : -1}
                onClick={() => expand(isOpen ? undefined : hash)}
              >
                <Glyph icon={plug.icon} name={plug.name} />
                <span className="option-text">
                  <strong>{plug.name}</strong>
                  <small>
                    {why ||
                      [
                        role !== "super" &&
                        role !== "melee" &&
                        role !== "grenade"
                          ? ""
                          : plug.element,
                        plug.capacity != null
                          ? plug.capacity + " fragment points"
                          : "",
                        ...statChanges(plug).map(
                          (c) =>
                            statText(c.index, c.value) +
                            (c.conditional ? "*" : ""),
                        ),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                  </small>
                </span>
                {tags.length > 0 && (
                  <span className="option-tags">
                    {tags.map((t) => (
                      <span key={t} data-tag={t}>
                        <Check size={11} strokeWidth={3.5} aria-hidden="true" />
                        {t}
                      </span>
                    ))}
                  </span>
                )}
              </button>
              {isOpen && (
                <div className="option-detail">
                  <Prose text={plug.description} />
                  {(plug.element || plug.keywords.length > 0) && (
                    <p className="keywords">
                      <Element name={plug.element} />
                      {plug.keywords.map((k) => (
                        <span
                          key={k.hash}
                          data-element={k.id.split(".")[2]}
                          className="keyword"
                        >
                          {k.name}
                        </span>
                      ))}
                    </p>
                  )}
                  {statChanges(plug).some((c) => c.conditional) && (
                    <p className="quiet">
                      * Applies only under a condition in game, so totals leave
                      it out.
                    </p>
                  )}
                  {next && (
                    <>
                      <Effects
                        board={board}
                        edits={[edit]}
                        next={next}
                        after={evaluatePlan(next, context)}
                      />
                      {why ? (
                        <p className="why">{why}</p>
                      ) : (
                        <button
                          className="primary"
                          onClick={(e) => {
                            const row = e.currentTarget
                              .closest("li")
                              ?.querySelector<HTMLElement>(".option-row");
                            board.apply(
                              next,
                              plug.name + " added to the plan.",
                            );
                            // This button goes once the choice is made.
                            row?.focus({ preventScroll: true });
                            done?.();
                          }}
                        >
                          Use {plug.name}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
