import { useId, useRef, type MouseEvent } from "react";
import { Check, LockKeyhole, Minus, Plus, Sparkles } from "lucide-react";
import {
  editPlan,
  evaluatePlan,
  type ArtifactPreview,
  type Recommendation,
} from "@/lib/planner/abilities";
import {
  artifact as definition,
  describe,
  snapshot,
  withArtifact,
} from "./ability-view";
import {
  Effects,
  EvidenceIcons,
  Glyph,
  Prose,
  type Board,
} from "./ability-parts";

type Tier = ArtifactPreview["tiers"][number];
type Perk = Tier["perks"][number];

const count = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");
// Removing a pick always works, so a plan can be repaired from any state.
function whyNot(perk: Perk, tier: Tier, preview: ArtifactPreview) {
  if (perk.selected) return "";
  if (perk.state === "hidden") return "Not available on this artifact";
  if (tier.shortfall)
    return "Pick " + tier.shortfall + " more in earlier tiers";
  return preview.remaining !== null && preview.remaining <= 0
    ? "No artifact points left"
    : "";
}
function toggle(board: Board, perk: Perk) {
  board.apply(
    editPlan(withArtifact(board.plan), {
      kind: "artifact",
      perkHash: perk.hash,
      selected: !perk.selected,
    }),
    perk.name + (perk.selected ? " removed." : " picked."),
  );
}
const linkOf = (board: Board, hash: number): Recommendation | undefined =>
  board.evaluation.recommendations.find((r) => r.id === "artifact-" + hash);

export function PointsField({ board }: { board: Board }) {
  const { points, setPoints } = board;
  const id = useId();
  // Set on focus, since closing the screen from the field skips blur.
  const fresh = useRef(true);
  const step = (by: number) =>
    setPoints(Math.max(0, Math.floor((points ?? 0) + by)));
  return (
    <div className="points-field">
      <label htmlFor={id}>Your total points</label>
      <span>
        <button
          className="ghost square"
          aria-label="One point fewer"
          aria-disabled={!points || undefined}
          onClick={() => points && step(-1)}
        >
          <Minus size={16} />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          placeholder="?"
          value={points ?? ""}
          onFocus={() => (fresh.current = true)}
          onChange={(e) => {
            setPoints(
              e.target.value === "" ? undefined : +e.target.value,
              fresh.current ? "first" : "more",
            );
            fresh.current = false;
          }}
        />
        <button
          className="ghost square"
          aria-label="One point more"
          onClick={() => step(1)}
        >
          <Plus size={16} />
        </button>
      </span>
    </div>
  );
}

// Only on request, so a sync never replaces picks.
function CurrentPicks({ board, label }: { board: Board; label: string }) {
  const active = board.context.artifactProgress?.active;
  return active ? (
    <button
      className="text-link"
      onClick={() =>
        board.apply(
          { ...board.plan, artifact: active },
          "Your current artifact picks are in the plan.",
        )
      }
    >
      {label}
    </button>
  ) : null;
}

export function ArtifactBoard({
  board,
  selected,
  select,
}: {
  board: Board;
  selected?: number;
  select: (hash: number, e: MouseEvent<HTMLElement>) => void;
}) {
  const { evaluation, plan } = board;
  const preview = evaluation.artifact;
  const head = useRef<HTMLHeadingElement>(null);
  const progress = board.context.artifactProgress;
  if (!preview || !definition)
    return (
      <p className="negative">
        {progress
          ? "This plan is for another artifact than the one you have now. "
          : "This plan’s artifact isn’t in the catalog. Reset the plan to continue."}
        <CurrentPicks board={board} label="Use my current artifact" />
      </p>
    );
  const active = progress?.active.perkHashes ?? [];
  const picks = plan.artifact?.perkHashes ?? [];
  const differs =
    active.length > 0 &&
    (active.length !== picks.length || active.some((h) => !picks.includes(h)));
  const { pointsUsed, remaining, budget } = preview;
  return (
    <div className="artifact-board">
      <div className="artifact-head">
        <Glyph icon={definition.icon} name={definition.name} />
        <div>
          <small>Catalog snapshot {snapshot}</small>
          <h3 ref={head} tabIndex={-1}>
            {definition.name}
          </h3>
          <p className="quiet">
            {progress
              ? "Your points and active perks are from your last sync. Picks here are only a plan and change nothing in game."
              : "This is a simulation. It isn’t connected to your account, so it doesn’t show your unlocks or prove this artifact is still active."}
          </p>
        </div>
        {!progress && <PointsField board={board} />}
        <dl className="artifact-points">
          {progress && (
            <div>
              <dt>Your points</dt>
              <dd>{progress.artifactPoints}</dd>
            </div>
          )}
          <div>
            <dt>Picked</dt>
            <dd>{pointsUsed}</dd>
          </div>
          <div
            data-tone={remaining !== null && remaining < 0 ? "bad" : undefined}
          >
            <dt>{remaining !== null && remaining < 0 ? "Over by" : "Left"}</dt>
            <dd>{remaining === null ? "?" : Math.abs(remaining)}</dd>
          </div>
        </dl>
        {differs && <CurrentPicks board={board} label="Use my current picks" />}
        {pointsUsed > 0 && (
          <button
            className="text-link"
            onClick={() => {
              board.apply(
                {
                  ...plan,
                  artifact: { ...plan.artifact!, perkHashes: [] },
                },
                "Artifact picks cleared.",
              );
              head.current?.focus({ preventScroll: true });
            }}
          >
            Clear picks
          </button>
        )}
      </div>
      {progress &&
        board.points !== undefined &&
        board.points !== progress.artifactPoints && (
          <p className="hint">
            This plan was made with a total of {count(board.points, "point")}.
            Your account has {progress.artifactPoints} now, so that counts here.
          </p>
        )}
      {budget === null && (
        <p className="hint">
          Enter your total points, including spent ones, to check the budget and
          get artifact advice. You can try picks without it.
        </p>
      )}
      <div className="tiers">
        {preview.tiers.map((tier) => {
          const picked = tier.perks.filter((p) => p.selected).length;
          return (
            <section
              className="tier"
              key={tier.tierHash}
              data-locked={tier.shortfall > 0 || undefined}
              aria-label={tier.title}
            >
              <header>
                <h4>
                  {tier.shortfall > 0 && (
                    <LockKeyhole size={14} aria-hidden="true" />
                  )}
                  {tier.title}
                </h4>
                <span>
                  {tier.shortfall
                    ? "Locked · " + tier.shortfall + " more needed"
                    : tier.required
                      ? "Opened by " + tier.required + " picks"
                      : "Always open"}
                </span>
                {picked > 0 && <b>{picked} picked</b>}
              </header>
              <ul role="list">
                {tier.perks.map((perk) => {
                  if (perk.state === "hidden" && !perk.selected) return null;
                  const why = whyNot(perk, tier, preview);
                  const link = linkOf(board, perk.hash);
                  const state = perk.selected
                    ? tier.shortfall
                      ? "Picked, tier locked"
                      : "Picked"
                    : why;
                  const on = perk.active ? "Active in game" : "";
                  return (
                    <li
                      key={perk.hash}
                      data-picked={perk.selected || undefined}
                      data-blocked={!!why || undefined}
                      data-active={selected === perk.hash || undefined}
                      data-problem={
                        (perk.selected && tier.shortfall > 0) || undefined
                      }
                    >
                      <button
                        className="perk-open"
                        aria-pressed={selected === perk.hash}
                        aria-label={[
                          perk.name,
                          state,
                          on,
                          link?.status === "suggested"
                            ? "Suits this build"
                            : link?.status === "mismatch"
                              ? "Doesn’t match this build"
                              : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        title={describe(perk.description)}
                        onClick={(e) => select(perk.hash, e)}
                      >
                        <Glyph icon={perk.icon} name={perk.name} />
                        <span>
                          {perk.name}
                          {on && <small>{on}</small>}
                        </span>
                        {link?.status === "suggested" && (
                          <Sparkles
                            className="suits"
                            size={13}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                      <button
                        className="perk-toggle"
                        aria-pressed={perk.selected}
                        aria-disabled={!!why || undefined}
                        aria-label={
                          (perk.selected ? "Remove " : "Pick ") +
                          perk.name +
                          (why ? " · " + why : "")
                        }
                        title={why || undefined}
                        onClick={(e) =>
                          why ? select(perk.hash, e) : toggle(board, perk)
                        }
                      >
                        {perk.selected ? (
                          <Check size={15} strokeWidth={3} />
                        ) : why && tier.shortfall ? (
                          <LockKeyhole size={13} />
                        ) : (
                          <Plus size={15} />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function PerkDetail({
  board,
  hash,
  done,
}: {
  board: Board;
  hash: number;
  done?: () => void;
}) {
  const preview = board.evaluation.artifact;
  const tier = preview?.tiers.find((t) => t.perks.some((p) => p.hash === hash));
  const perk = tier?.perks.find((p) => p.hash === hash);
  if (!preview || !tier || !perk) return null;
  const why = whyNot(perk, tier, preview);
  const link = linkOf(board, hash);
  const edit = {
    kind: "artifact",
    perkHash: hash,
    selected: !perk.selected,
  } as const;
  const next = editPlan(withArtifact(board.plan), edit);
  return (
    <div className="perk-detail">
      <div className="perk-title">
        <Glyph icon={perk.icon} name={perk.name} />
        <div>
          <strong>{perk.name}</strong>
          <small>
            {tier.title} ·{" "}
            {perk.selected
              ? tier.shortfall
                ? "Picked, but the tier is locked"
                : "Picked in this plan"
              : tier.shortfall
                ? "Locked"
                : "Costs 1 point"}
            {perk.active && " · Active in game"}
          </small>
        </div>
      </div>
      <Prose text={perk.description} />
      {link ? (
        <div className="perk-link" data-status={link.status}>
          <h4>
            {link.status === "mismatch"
              ? "Doesn’t match this build"
              : "Works with this build"}
          </h4>
          {link.status === "mismatch" && <p>{describe(link.reason)}</p>}
          <EvidenceIcons
            hashes={link.evidence.filter((h) => h !== hash)}
            find={board.find}
          />
          {link.champion && (
            <p className="quiet">
              Potential {link.champion} Champion counter. Check which Champions
              your activity has.
            </p>
          )}
        </div>
      ) : (
        <p className="quiet">
          {board.evaluation.issues.length
            ? "Fix this setup to check what this perk works with."
            : preview.budget === null
              ? "Enter your total points to check what this perk works with."
              : tier.shortfall
                ? "Open this tier to check what this perk works with."
                : perk.state === "full"
                  ? "Free a point to check what this perk works with."
                  : "No link with this build found."}
        </p>
      )}
      <Effects
        board={board}
        edits={[edit]}
        next={next}
        after={evaluatePlan(next, board.context)}
      />
      {why ? (
        <p className="why">{why}</p>
      ) : (
        <button
          className={perk.selected ? "ghost" : "primary"}
          onClick={() => {
            toggle(board, perk);
            done?.();
          }}
        >
          {perk.selected ? "Remove pick" : "Pick for 1 point"}
        </button>
      )}
    </div>
  );
}
export const pointsText = ({ pointsUsed, budget }: ArtifactPreview) =>
  budget === null ? count(pointsUsed, "pick") : pointsUsed + " of " + budget;
