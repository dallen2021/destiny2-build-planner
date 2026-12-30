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
  | "kind"
  | "itemHash"
  | "itemInstanceId"
  | "slotName"
  | "location"
  | "isEquipped"
  | "characterId"
  | "classType"
  | "rarity"
> &
  Partial<Pick<Item, "name" | "icon">> & {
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
  function samePlug(prior: SolverPlug, p: Plug) {
    return (
      prior.index === p.index &&
      prior.category === p.category &&
      Object.is(prior.cost, p.cost) &&
      prior.changes === p.changes &&
      prior.canInsert === p.canInsert &&
      prior.isVisible === p.isVisible &&
      prior.isEnabled === p.isEnabled
    );
  }
  const alternatives = new Map<number, SolverPlug>();
  function reusable(p: Plug) {
    const prior = alternatives.get(p.plugHash);
    if (prior && samePlug(prior, p)) return prior;
    const next = mod(p);
    alternatives.set(p.plugHash, next);
    return next;
  }
  // Both the installed variant and the entire ordered alternative list
  // must agree. Never infer insertion rights from an installed hash.
  type Socket = SolverItem["sockets"][number];
  const installed = new Map<number, Socket>();
  function socket(s: Item["sockets"][number]) {
    const prior = installed.get(s.plugHash);
    const reusablePlugs = s.reusablePlugs.map(reusable);
    if (
      prior &&
      samePlug(prior, s) &&
      prior.reusablePlugs.length === reusablePlugs.length &&
      reusablePlugs.every((p, i) => p === prior.reusablePlugs[i])
    )
      return prior;
    const next = { ...mod(s), reusablePlugs };
    installed.set(s.plugHash, next);
    return next;
  }

  // Repeated armor sockets can share the list as well as its members.
  // Compare projected references in order after checking all plug flags.
  const noSockets: Socket[] = [];
  const noStats: Reading[] = [];
  let previousSockets = noSockets;
  function statSockets(item: Item) {
    const sockets = item.sockets.filter(isStatSocket).map(socket);
    if (!sockets.length) return noSockets;
    if (
      sockets.length === previousSockets.length &&
      sockets.every((s, i) => s === previousSockets[i])
    )
      return previousSockets;
    return (previousSockets = sockets);
  }

  // Runs of vault items often have the same seven planning restrictions.
  let lastState: SolverItem["state"] | undefined;
  function restrictions(state: Item["state"]) {
    if (
      lastState &&
      lastState.canEquip === state.canEquip &&
      lastState.canTransfer === state.canTransfer &&
      lastState.cannotEquipReason === state.cannotEquipReason &&
      lastState.isWrapper === state.isWrapper &&
      lastState.transferStatus === state.transferStatus &&
      lastState.missingEquipUnlock === state.missingEquipUnlock &&
      lastState.notEquippable === state.notEquippable
    )
      return lastState;
    return (lastState = {
      canEquip: state.canEquip,
      canTransfer: state.canTransfer,
      cannotEquipReason: state.cannotEquipReason,
      isWrapper: state.isWrapper,
      transferStatus: state.transferStatus,
      missingEquipUnlock: state.missingEquipUnlock,
      notEquippable: state.notEquippable,
    });
  }
  const inspectors = new Map<number, NonNullable<SolverItem["inspector"]>>();
  function inspect(info: Item["inspector"]) {
    if (!info) return info;
    const { energy, setBonus } = info;
    const prior = energy && inspectors.get(energy.used);
    if (
      prior?.energy &&
      energy &&
      Object.is(prior.energy.used, energy.used) &&
      Object.is(prior.energy.capacity, energy.capacity) &&
      (prior.setBonus === setBonus ||
        (setBonus && prior.setBonus?.name === setBonus.name))
    )
      return prior;
    const next = { energy, setBonus: setBonus && { name: setBonus.name } };
    if (energy) inspectors.set(energy.used, next);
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
        // Only the Exotic list in the shared armor pool reads display data.
        ...(armor && item.rarity === "Exotic"
          ? { name: item.name, icon: item.icon }
          : {}),
        kind: item.kind,
        itemHash: item.itemHash,
        itemInstanceId: item.itemInstanceId,
        slotName: item.slotName,
        location: item.location,
        isEquipped: item.isEquipped,
        characterId: item.characterId,
        classType: item.classType,
        rarity: item.rarity,
        state: restrictions(state),
        stats: armor ? item.stats.map(reading) : noStats,
        inspector: inspect(inspector),
        sockets: allowMods && inspector?.energy ? statSockets(item) : noSockets,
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
