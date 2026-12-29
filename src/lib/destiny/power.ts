import type {
  CharacterSummary,
  NormalizedDestinyItem as Item,
} from "./inventory";
import { indexItemCopies } from "./item-copies";
import { reachableForPlan, SLOTS, WEAPONS } from "../planner/model";

const slots = [...WEAPONS, ...SLOTS];

function wearable(i: Item, c: CharacterSummary) {
  const s = i.state;
  if (i.classType !== 3 && i.classType !== c.classType) return false;
  if (i.kind === "armor" && (i.classType == null || c.classType == null))
    return false;
  // An already-worn copy proves it fits this Guardian. Restrictions on
  // re-equipping or moving it still apply to every other Guardian.
  if (i.isEquipped && i.characterId === c.id) return true;
  if (s.notEquippable || s.missingEquipUnlock) return false;
  if (!reachableForPlan(i, c.id)) return false;
  const flags = s.cannotEquipReason ?? 0;
  return (
    s.canEquip ||
    (Number.isSafeInteger(flags) &&
      flags >= 0 &&
      flags <= 255 &&
      !(flags & ~(2 | 128)) &&
      (!(flags & 2) || i.rarity === "Exotic") &&
      (flags !== 0 || i.location === "vault" || i.location === "postmaster"))
  );
}
function tie(i: Item, c?: CharacterSummary) {
  if (i.location === "postmaster") return 1;
  if (i.characterId === c?.id) return i.isEquipped ? 6 : 5;
  return i.location === "vault" ? 4 : 2;
}
type Picks = (Item | undefined)[];
function score(p: Picks, c?: CharacterSummary) {
  let count = 0,
    power = 0,
    convenience = 0;
  for (const i of p) {
    if (!i) continue;
    count++;
    power += i.power!;
    convenience += tie(i, c);
  }
  return { count, power, convenience };
}

// For each family, compare every possible position of its one Exotic with
// the all-legendary choice. Taking the largest Exotic first loses upgrades.
function family(ordinary: Picks, exotic: Picks, c: CharacterSummary) {
  let best = ordinary;
  let top = score(best, c);
  for (let slot = 0; slot < ordinary.length; slot++) {
    if (!exotic[slot]) continue;
    const alt = ordinary.slice();
    alt[slot] = exotic[slot];
    const trial = score(alt, c);
    // A complete set wins, then the largest sum. Break ties by location.
    if (
      trial.count > top.count ||
      (trial.count === top.count &&
        (trial.power > top.power ||
          (trial.power === top.power && trial.convenience > top.convenience)))
    ) {
      top = trial;
      best = alt;
    }
  }
  return best;
}
function candidates(character?: CharacterSummary) {
  const unrestricted: Picks = slots.map(() => undefined);
  const exotics: Picks = slots.map(() => undefined);
  return { character, unrestricted, exotics };
}

// One shared identity check across every report. Filter before distributing
// candidates, but index all sightings, including those outside gear buckets.
function collect(
  items: readonly Item[],
  reports: ReturnType<typeof candidates>[],
) {
  const copies = indexItemCopies(items);
  for (const i of items) {
    const slot = slots.indexOf(i.slotName);
    if (
      slot === -1 ||
      i.kind !== (slot < WEAPONS.length ? "weapon" : "armor") ||
      !i.itemInstanceId ||
      i.itemInstanceId === "0" ||
      copies.get(i.itemInstanceId) !== i ||
      i.location === "catalog" ||
      i.location === "account" ||
      !Number.isSafeInteger(i.power) ||
      i.power! <= 0
    )
      continue;
    for (const { character, unrestricted, exotics } of reports) {
      if (character && !wearable(i, character)) continue;
      const bucket =
        character && i.rarity === "Exotic" ? exotics : unrestricted;
      const old = bucket[slot];
      if (
        !old ||
        old.power! < i.power! ||
        (old.power === i.power && tie(i, character) > tie(old, character))
      )
        bucket[slot] = i;
    }
  }
}

function summarize(
  { character, unrestricted, exotics }: ReturnType<typeof candidates>,
  partial: boolean,
) {
  const best = character
    ? [
        ...family(unrestricted.slice(0, 3), exotics.slice(0, 3), character),
        ...family(unrestricted.slice(3), exotics.slice(3), character),
      ]
    : unrestricted;
  const sum = best.reduce((v, i) => v + (i?.power ?? 0), 0);
  const power = best.every(Boolean) ? Math.floor(sum / slots.length) : null;
  return {
    power,
    partial,
    eighths: power != null ? sum % slots.length : null,
    slots: best.map((item, k) => ({
      slot: slots[k],
      item,
      delta: item && power != null ? item.power! - power : null,
    })),
  };
}

export function gearPower(
  items: readonly Item[],
  character?: CharacterSummary,
  partial = false,
) {
  const report = candidates(character);
  collect(items, [report]);
  return summarize(report, partial);
}

export function powerReports(
  items: readonly Item[],
  characters: readonly CharacterSummary[],
  partial = false,
) {
  const account = candidates();
  const reports = characters.map(candidates);
  collect(items, [account, ...reports]);
  return {
    accountPower: summarize(account, partial),
    powers: new Map(
      characters.map((character, i) => [
        character.id,
        summarize(reports[i], partial),
      ]),
    ),
  };
}
