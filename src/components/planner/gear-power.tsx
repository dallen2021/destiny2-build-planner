import { useMemo } from "react";
import { gearPower } from "@/lib/destiny/power";
import { materialCounts } from "@/lib/destiny/materials";
import type {
  CharacterSummary,
  NormalizedDestinyItem as Item,
} from "@/lib/destiny/inventory";
import { Modal, GameImage } from "./parts";
import { GameLoadouts } from "./game-loadouts";
import { Info } from "./info-popover";
import "./gear-power.css";

export function SetMarks({
  items,
  partial,
}: {
  items: Item[];
  partial?: boolean;
}) {
  const sets = new Map<
    string,
    NonNullable<NonNullable<Item["inspector"]>["setBonus"]>
  >();
  for (const i of items) {
    const set = i.inspector?.setBonus;
    if (i.kind === "armor" && i.isEquipped && set?.perks.some((p) => p.active))
      sets.set(set.name, set);
  }
  return (
    <>
      {[...sets.values()].map((s) => {
        const active = s.perks.filter((p) => p.active);
        return (
          <Info
            key={s.name}
            label={s.name + " · " + s.equippedCount + " equipped"}
            className="active-bonus"
            detail={
              <>
                <strong>
                  {s.name} · {s.equippedCount} equipped
                </strong>
                {partial && "Incomplete sync\n"}
                {s.perks
                  .map(
                    (p) =>
                      p.requiredCount +
                      " Piece · " +
                      (p.name ?? "Set bonus") +
                      " · " +
                      (p.active ? "Active" : "Inactive") +
                      "\n" +
                      p.description,
                  )
                  .join("\n\n")}
              </>
            }
          >
            {active.at(-1)?.icon ? (
              <GameImage path={active.at(-1)?.icon} />
            ) : (
              s.equippedCount + "pc"
            )}
          </Info>
        );
      })}
    </>
  );
}

export type PowerView = ReturnType<typeof gearPower>;
export function PowerLink({
  open,
  view,
  account,
}: {
  open: () => void;
  view: PowerView;
  account?: boolean;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="power-link"
      onClick={open}
    >
      {account ? "Account Power" : "Max equippable"}{" "}
      <b>
        {view.partial ? "~" : ""}
        {view.power ?? "—"}
      </b>
      {view.eighths != null && view.eighths > 0 && (
        <small>+ {view.eighths}/8</small>
      )}
      <span aria-hidden="true">›</span>
    </button>
  );
}
export function PowerDialog({
  character,
  characters,
  view,
  items,
  close,
}: {
  character?: CharacterSummary;
  characters: CharacterSummary[];
  view: PowerView;
  items: Item[];
  close: () => void;
}) {
  const low = Math.min(...view.slots.map((v) => v.item?.power ?? Infinity));
  const uneven = view.slots.some(
    ({ item }) => item && item.power != null && item.power > low,
  );
  return (
    <Modal
      title={
        character ? character.className + " · Max equippable" : "Account Power"
      }
      close={close}
    >
      <div className="power-report">
        <p>
          {character
            ? "Highest simultaneous gear power for this Guardian. One Exotic weapon and one Exotic armor piece allowed. May require moving or claiming gear."
            : "Reward calculation across all classes and Exotics. Deltas compare each slot with whole Account Power."}{" "}
          Artifact bonus excluded.
        </p>
        {view.partial && (
          <p className="notice">Incomplete sync · best known gear only</p>
        )}
        <h3>
          {view.power == null
            ? "Incomplete · missing slots"
            : view.power + " + " + view.eighths + "/8"}
        </h3>
        <ul className="power-slots">
          {view.slots.map(({ slot, item, delta }) => (
            <li
              key={slot}
              data-low={(uneven && item?.power === low) || undefined}
            >
              {item && <GameImage path={item.icon} />}
              <span className="report-name">
                <small>
                  {slot}
                  {uneven && item?.power === low && " · Lowest"}
                </small>
                {item?.name ?? "Unavailable"}
                {item && (
                  <small>
                    {[
                      characters.find((c) => c.id === item.characterId)
                        ?.className,
                      item.location,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </span>
              <b>{item?.power ?? "—"}</b>
              <span>
                {delta == null ? "—" : delta > 0 ? "+" + delta : delta}
              </span>
            </li>
          ))}
        </ul>
        {character && (
          <GameLoadouts
            characters={[character]}
            items={items}
            partial={view.partial}
          />
        )}
      </div>
    </Modal>
  );
}
export function MaterialDialog({
  items,
  characters,
  partial,
  close,
}: {
  items: Item[];
  characters: CharacterSummary[];
  partial: boolean;
  close: () => void;
}) {
  const totals = useMemo(
    () => materialCounts(items, characters),
    [items, characters],
  );
  return (
    <Modal title="Material counts" close={close}>
      <div className="power-report">
        <p>
          Stacks across inventory, Vault and Postmaster.
          {partial && " Incomplete sync."}
        </p>
        {!totals.length && <p>No material stacks reported.</p>}
        <ul>
          {totals.map(({ item, quantity, locations }) => (
            <li key={item.itemHash}>
              <GameImage path={item.icon} />
              <span className="report-name">
                {item.name}
                <small>
                  {[...locations]
                    .map(([place, n]) => place + " " + n.toLocaleString("en"))
                    .join(" · ")}
                </small>
              </span>
              <b>{quantity.toLocaleString("en")}</b>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
