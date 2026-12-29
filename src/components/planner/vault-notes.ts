import type { ItemTagMap } from "@/lib/destiny/tags";
import { order } from "@/lib/planner/gear";
import { reportedStat, STATS, type Item } from "@/lib/planner/model";
import { options, socketGroup, socketTitle, title } from "./socket-board";
import { tagOrder } from "./vault-view";

// One value for each copy, in the order given. Null means Bungie didn't send it.
type Row = { label: string; values: (string | null)[] };
export type CopyNotes = {
  rows: Row[];
  // What has no full reading on any copy, so nobody can call it equal.
  unknown: string[];
};

const text = (n: number | null | undefined) =>
  Number.isFinite(n) ? String(n) : null;

type Socket = Item["sockets"][number];
const named = (p: Socket | Socket["reusablePlugs"][number]) =>
  /^Plug \d+$/.test(p.name) ? null : title(p);
// The other perks a copy has in this socket.
const others = (s: Socket) => (rank(s) < 2 ? options(s).slice(1) : []);
// Perks without a definition are counted, so they never go missing.
function list(plugs: Socket["reusablePlugs"]) {
  const names = plugs.map(named).filter(Boolean);
  const nameless = plugs.length - names.length;
  if (nameless)
    names.push(nameless + " unknown perk" + (nameless > 1 ? "s" : ""));
  return names.join(", ");
}
// The plug in the socket, and for a perk the others on this copy.
function plugged(s?: Socket) {
  const name = s && named(s);
  if (!name) return null;
  const usable = (p: Socket["reusablePlugs"][number]) =>
    !!p.canInsert && p.isEnabled;
  const open = list(others(s).filter(usable));
  const barred = list(others(s).filter((p) => !usable(p)));
  const more = [open && "or " + open, barred && "unavailable: " + barred];
  return name + (open || barred ? ` (${more.filter(Boolean).join("; ")})` : "");
}

function stats(copies: Item[]): Row[] {
  if (copies[0].kind === "armor")
    return order.map((n) => ({
      label: STATS[n],
      values: copies.map((i) => text(reportedStat(i, n))),
    }));
  const names = new Map(
    copies.flatMap((i) => i.stats.map((s) => [s.hash, s.name] as const)),
  );
  return Array.from(names, ([hash, label]) => ({
    label,
    values: copies.map((i) =>
      text(i.stats.find((s) => s.hash === hash)?.value),
    ),
  }));
}

const groups = ["Intrinsic", "Perks", "Mods & upgrades"];
const rank = (s: Socket) => {
  const at = groups.indexOf(socketGroup(s));
  return at < 0 ? groups.length : at;
};
function sockets(copies: Item[]): (Row & { perk: boolean; vague: boolean })[] {
  // Copies of one item share a socket layout, so position settles it.
  const slots = new Map<number, Socket>();
  for (const s of copies.flatMap((i) => i.sockets))
    if (s.isVisible && !slots.has(s.index)) slots.set(s.index, s);
  const seen = new Map<string, number>();
  return Array.from(slots.values())
    .sort((a, b) => rank(a) - rank(b) || a.index - b.index)
    .map((slot) => {
      const label = socketTitle(slot);
      const n = (seen.get(label) ?? 0) + 1;
      seen.set(label, n);
      const own = copies.map((i) =>
        i.sockets.find((s) => s.index === slot.index && s.isVisible),
      );
      return {
        label: label + (n > 1 ? " " + n : ""),
        perk: rank(slot) < 2,
        vague: own.some((s) => s && others(s).some((p) => !named(p))),
        values: own.map(plugged),
      };
    });
}

// What differs between copies of one item. A missing reading is listed beside a
// known one, because it may or may not be the same.
export function copyNotes(copies: Item[], tags: ItemTagMap = {}): CopyNotes {
  const state = (label: string, has: (i: Item) => boolean): Row => ({
    label,
    values: copies.map((i) => (i.missingState ? null : has(i) ? "Yes" : "No")),
  });
  const plugs = sockets(copies);
  const readings = stats(copies);
  const rows: Row[] = [
    { label: "Power", values: copies.map((i) => text(i.power)) },
    { label: "Tier", values: copies.map((i) => text(i.gearTier)) },
    state("Locked", (i) => i.state.locked),
    state("Masterworked", (i) => i.state.masterworked),
    state("Crafted", (i) => i.state.crafted && !i.state.enhanced),
    state("Enhanced", (i) => i.state.enhanced),
    { label: "Element", values: copies.map((i) => i.damageType.name) },
    {
      label: "Archetype",
      values: copies.map((i) =>
        i.kind === "armor" ? (i.inspector?.archetype?.name ?? null) : null,
      ),
    },
    ...plugs.filter((r) => r.perk),
    ...readings,
    {
      label: "Energy",
      values: copies.map((i) => text(i.inspector?.energy?.capacity)),
    },
    ...plugs.filter((r) => !r.perk),
    {
      label: "Tags",
      values: copies.map((i) => tagOrder(tags[i.id]).join(", ") || "None"),
    },
  ];
  // Tier, element, archetype and energy don't apply to every item, so only
  // these are missed when no copy has them.
  const expected = ["Power", "Locked", "Masterworked", ...STATS];
  const blank = (r: Row) => r.values.every((v) => v === null);
  const differs = (r: Row) => r.values.some((v) => v !== r.values[0]);
  const unknown = rows
    .filter(
      (r) =>
        blank(r) &&
        (expected.includes(r.label) || plugs.some((p) => p.label === r.label)),
    )
    .map((r) => r.label);
  // Equal wording proves nothing about perks that have no name.
  for (const r of plugs)
    if (r.vague && !blank(r) && !differs(r)) unknown.push(r.label + " options");
  if (!plugs.length) unknown.push("Perks");
  if (!readings.length) unknown.push("Stats");
  return {
    rows: rows.filter(differs),
    unknown,
  };
}

// Items with the same advice, so it can be said once above them. Copies of one
// item stay together. The rest come first and speak for themselves.
export function sharedAdvice(
  items: Item[],
  reasons: (i: Item) => string[],
): { items: Item[]; reasons: string[] }[] {
  const said = new Map<number, Set<string>>();
  const keyOf = (i: Item) => reasons(i).join("\n");
  for (const i of items)
    said.set(i.itemHash, (said.get(i.itemHash) ?? new Set()).add(keyOf(i)));
  const parts = new Map<string, Item[]>();
  for (const i of items) {
    const key = said.get(i.itemHash)!.size > 1 ? "" : keyOf(i);
    const list = parts.get(key);
    if (list) list.push(i);
    else parts.set(key, [i]);
  }
  const shared = Array.from(parts).filter(([key, l]) => key && l.length > 1);
  const covered = new Set(shared.flatMap(([, list]) => list));
  const alone = items.filter((i) => !covered.has(i));
  return [
    ...(alone.length ? [{ items: alone, reasons: [] }] : []),
    ...shared.map(([, list]) => ({ items: list, reasons: reasons(list[0]) })),
  ];
}

// Only once everything could be judged and nothing asks for a look.
export function allClear(groups: string[], incomplete: boolean) {
  if (
    incomplete ||
    !groups.length ||
    groups.some((g) => g !== "Keep" && g !== "Protected")
  )
    return;
  return (
    "All clear. Nothing to review or verify in the " +
    groups.length +
    (groups.length === 1 ? " item" : " items") +
    " checked for this Guardian."
  );
}
