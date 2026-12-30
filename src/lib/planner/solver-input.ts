import { isStatSocket, type Item } from "./model";
import type { Request, SolverRequest } from "./search";

type Plug = Item["sockets"][number]["reusablePlugs"][number];

// Keep the solver's input structural. A new rule that starts using a field
// absent from the worker message should fail at compile time.
function mod(p: Plug): SolverPlug {
  return {
    index: p.index,
    plugHash: p.plugHash,
    category: p.category,
    cost: p.cost,
    changes: p.changes,
    canInsert: p.canInsert,
    isVisible: p.isVisible,
    isEnabled: p.isEnabled,
  };
}

export type SolverPlug = Pick<
  Plug,
  | "index"
  | "plugHash"
  | "category"
  | "cost"
  | "changes"
  | "canInsert"
  | "isVisible"
  | "isEnabled"
>;
export type SolverItem = Pick<
  Item,
  | "id"
  | "name"
  | "icon"
  | "kind"
  | "itemHash"
  | "itemInstanceId"
  | "slotName"
  | "location"
  | "isEquipped"
  | "characterId"
  | "classType"
  | "rarity"
> & {
  state: Pick<
    Item["state"],
    | "canEquip"
    | "canTransfer"
    | "cannotEquipReason"
    | "isWrapper"
    | "transferStatus"
    | "missingEquipUnlock"
    | "notEquippable"
  >;
  stats: Pick<Item["stats"][number], "name" | "hash" | "value">[];
  inspector?: {
    energy?: { used: number; capacity: number } | null;
    setBonus?: { name: string } | null;
  } | null;
  sockets: (SolverPlug & { reusablePlugs: SolverPlug[] })[];
};

// Do not prefilter candidates. The worker must see ambiguous copies, excluded
// and equipped items as well as unowned previews, even on a trial search.
export function solverInput(request: Request): SolverRequest {
  const { allowMods } = request.draft;
  // Structured clone preserves references within a message. Reuse the
  // projection of identical alternatives for this search only. A matching
  // hash alone cannot establish the item's socket state or stat changes.
  type Reading = SolverItem["stats"][number];
  const readings = new Map<number, Map<number, Reading>>();
  function reading({ hash, name, value }: Reading) {
    let values = readings.get(hash);
    if (!values) readings.set(hash, (values = new Map()));
    const prior = values.get(value);
    // A mismatched name or conflicting duplicate is evidence for validation.
    if (prior && prior.name === name && Object.is(prior.value, value))
      return prior;
    const next = { hash, name, value };
    values.set(value, next);
    return next;
  }
  const alternatives = new Map<number, SolverPlug>();
  function reusable(p: Plug) {
    const prior = alternatives.get(p.plugHash);
    if (
      prior &&
      prior.index === p.index &&
      prior.category === p.category &&
      prior.cost === p.cost &&
      prior.changes === p.changes &&
      prior.canInsert === p.canInsert &&
      prior.isVisible === p.isVisible &&
      prior.isEnabled === p.isEnabled
    )
      return prior;
    const next = mod(p);
    alternatives.set(p.plugHash, next);
    return next;
  }
  return {
    ...request,
    items: request.items.map((item) => {
      // Non-armor can invalidate a duplicate ID or a pin. Keep each
      // sighting, but only armor contributes readings, sets and mods.
      const { state } = item;
      const armor = item.kind === "armor";
      const inspector = armor ? item.inspector : undefined;
      return {
        id: item.id,
        name: item.name,
        icon: item.icon,
        kind: item.kind,
        itemHash: item.itemHash,
        itemInstanceId: item.itemInstanceId,
        slotName: item.slotName,
        location: item.location,
        isEquipped: item.isEquipped,
        characterId: item.characterId,
        classType: item.classType,
        rarity: item.rarity,
        state: {
          canEquip: state.canEquip,
          canTransfer: state.canTransfer,
          cannotEquipReason: state.cannotEquipReason,
          isWrapper: state.isWrapper,
          transferStatus: state.transferStatus,
          missingEquipUnlock: state.missingEquipUnlock,
          notEquippable: state.notEquippable,
        },
        stats: armor ? item.stats.map(reading) : [],
        inspector: inspector && {
          energy: inspector?.energy,
          setBonus: inspector?.setBonus && { name: inspector.setBonus.name },
        },
        sockets:
          allowMods && inspector?.energy
            ? item.sockets.filter(isStatSocket).map((s) => ({
                ...mod(s),
                reusablePlugs: s.reusablePlugs.map(reusable),
              }))
            : [],
      };
    }),
  };
}

// The results UI still displays complete items from the submitted snapshot.
// Skip identical references after a refresh but invalidate on any real change,
// even to display data that the worker did not need.
export function sameSearch(a: Request, b: Request) {
  const { items: left, ...first } = a;
  const { items: right, ...second } = b;
  return (
    left.length === right.length &&
    JSON.stringify(first) === JSON.stringify(second) &&
    (left === right ||
      left.every(
        (item, i) =>
          item === right[i] ||
          JSON.stringify(item) === JSON.stringify(right[i]),
      ))
  );
}
