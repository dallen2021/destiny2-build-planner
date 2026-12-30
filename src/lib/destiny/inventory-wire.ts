import type {
  DestinyInventoryApiPayload,
  NormalizedDestinyItem,
  NormalizedPlug,
  NormalizedSocket,
} from "./inventory";

// A new client may hit an older deployment, or the reverse. Request the
// compact representation explicitly and keep accepting ordinary JSON.
export const inventoryAccept = "application/vnd.d2bp.inventory.v1+json";

type Inventory = Omit<
  DestinyInventoryApiPayload,
  "armor" | "weapons" | "postmasterItems"
>;
type EncodedItem = Omit<
  NormalizedDestinyItem,
  "sockets" | "perks" | "ornament" | "masterwork"
> & {
  sockets: number[][];
  perks: number[];
  ornament: number | null;
  masterwork: number | null;
};

export type EncodedInventory = Omit<Inventory, "items"> & {
  items: EncodedItem[];
  plugTable: NormalizedPlug[];
};

function installedPlug(socket: NormalizedSocket) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- omit the per-instance arrays
  const { reusablePlugs, reusablePlugHashes, ...installed } = socket;
  return installed;
}

// The same tuning definition grants different bonuses on different rolls.
// Ordinary alternatives share one immutable changes object per definition.
function sameChanges(
  a: NormalizedPlug["changes"],
  b: NormalizedPlug["changes"],
) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
  );
}

// Only use on a fresh normalization against ONE manifest. Name, icon, cost,
// stat investments and descriptions come from that manifest. Socket index,
// visibility, enablement and insertion rights belong to each instance.
export function encodeInventory(data: Inventory): EncodedInventory {
  const plugTable: NormalizedPlug[] = [];
  const byHash = new Map<number, number[]>();
  function intern(plug: NormalizedPlug | NormalizedSocket) {
    const variants = byHash.get(plug.plugHash);
    if (variants) {
      for (const id of variants) {
        const prior = plugTable[id];
        if (
          prior.index === plug.index &&
          prior.isVisible === plug.isVisible &&
          prior.isEnabled === plug.isEnabled &&
          prior.canInsert === plug.canInsert &&
          prior.name === plug.name &&
          sameChanges(prior.changes, plug.changes)
        )
          return id;
      }
    }
    // Only strip the socket arrays when the installed variant is new.
    const id = plugTable.length;
    plugTable.push("reusablePlugs" in plug ? installedPlug(plug) : plug);
    if (variants) variants.push(id);
    else byHash.set(plug.plugHash, [id]);
    return id;
  }
  const items = data.items.map((item) => {
    // These three views are computed by filtering the installed sockets.
    // Use positions in this specific array, not sparse in-game indices.
    function position(plug: NormalizedPlug) {
      const pos = item.sockets.indexOf(plug as NormalizedSocket);
      if (pos < 0) throw new Error("Unrecognized socket reference");
      return pos;
    }
    return {
      ...item,
      sockets: item.sockets.map((socket) => {
        const { reusablePlugs } = socket;
        const refs = new Array<number>(reusablePlugs.length + 1);
        refs[0] = intern(socket);
        for (let i = 0; i < reusablePlugs.length; i++)
          refs[i + 1] = intern(reusablePlugs[i]);
        return refs;
      }),
      perks: item.perks.map(position),
      masterwork: item.masterwork && position(item.masterwork),
      ornament: item.ornament && position(item.ornament),
    };
  });
  return { ...data, items, plugTable };
}

function read<T>(table: T[], index: number): T {
  if (!Number.isSafeInteger(index) || index < 0 || !table[index])
    throw new Error("Incomplete inventory. Refresh to try again.");
  return table[index];
}

export function decodeInventory(
  input: Inventory | EncodedInventory,
  alternatives = new Map<NormalizedPlug, NormalizedPlug>(),
): Inventory {
  if (!("plugTable" in input)) return input;
  const { plugTable, items, ...rest } = input;
  // Each table entry already describes one exact variant (including flags
  // and tuning). Page-local indexes may refer to different entries, so
  // share only by validated source object within this response.
  // Installed sockets, ordering and both per-socket arrays stay independent.
  return {
    ...rest,
    items: items.map((item) => {
      const sockets = item.sockets.map((refs) => {
        const installed = read(plugTable, refs[0]);
        const reusablePlugs: NormalizedPlug[] = [];
        const reusablePlugHashes: number[] = [];
        for (let i = 1; i < refs.length; i++) {
          const source = read(plugTable, refs[i]);
          let plug = alternatives.get(source);
          if (!plug) {
            plug = Object.freeze({ ...source });
            alternatives.set(source, plug);
          }
          reusablePlugs.push(plug);
          reusablePlugHashes.push(plug.plugHash);
        }
        return { ...installed, reusablePlugHashes, reusablePlugs };
      });
      return {
        ...item,
        sockets,
        perks: item.perks.map((pos) => read(sockets, pos)),
        ornament: item.ornament === null ? null : read(sockets, item.ornament),
        masterwork:
          item.masterwork === null ? null : read(sockets, item.masterwork),
      };
    }),
  };
}
