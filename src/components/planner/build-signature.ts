import { readAbilityDraft } from "@/lib/planner/abilities/records";
import { order } from "@/lib/planner/gear";
import {
  STATS,
  WEAPONS,
  type Draft,
  type Item,
  type LibraryEntry,
} from "@/lib/planner/model";
import { reasonNote, type Gear } from "./build-check";
import type { Working } from "./draft-record";
import { listed } from "./stat-check";
import { goalSentence, hasRanks } from "./stat-ranks";

type Look = { name: string; icon: string | null };

// The subclass a build says it uses. Planned abilities say more than the
// subclass that was equipped when it was saved.
export function savedSubclass(
  { draft, subclass }: Pick<LibraryEntry, "draft" | "subclass">,
  items: Item[],
  catalog?: (hash: number) => Look | undefined,
): { name?: string; icon?: string | null; unknown?: boolean } {
  const abilities = readAbilityDraft(draft);
  // The plan can be for any subclass, so the equipped one proves nothing.
  if (abilities.status === "unreadable") return {};
  const hash =
    abilities.status === "stored" && abilities.value.plan.subclassHash;
  if (!hash && !subclass) return {};
  const found =
    items.find(
      (i) =>
        i.bucketHash === 3284755031 &&
        (hash ? i.itemHash === hash : i.name === subclass),
    ) ?? (hash ? catalog?.(hash) : undefined);
  if (found) return { name: found.name, icon: found.icon };
  return hash ? { unknown: true } : { name: subclass };
}

// The Exotics first. A copy that is gone still counts as one if the account
// has another with the same definition, or the build requires that Exotic.
export function splitGear(
  gear: Gear[],
  { draft, hashes }: LibraryEntry,
  items: Item[],
) {
  const exotic = ({ slot, item }: Gear) => {
    if (item) return item.rarity === "Exotic";
    const hash = hashes[draft.selected[slot]];
    return (
      hash !== undefined &&
      ((hash === draft.exoticHash && !WEAPONS.includes(slot)) ||
        items.some((i) => i.itemHash === hash && i.rarity === "Exotic"))
    );
  };
  const exotics = gear.filter(exotic);
  return { exotics, rest: gear.filter((g) => !exotics.includes(g)) };
}

export function goalSummary(draft: Draft) {
  if (hasRanks(draft)) return "Stat order: " + goalSentence(draft);
  const targets = order.filter((i) => draft.targets[i] > 0);
  return targets.length
    ? "Targets: " +
        listed(targets.map((i) => STATS[i] + " " + draft.targets[i])) +
        "."
    : "No stat targets.";
}

// Says nothing about gear that can't be checked without its Guardian.
export function gearSummary(gear: Gear[]) {
  const saved = gear.filter((g) => g.state !== "empty");
  if (saved.some((g) => g.state === "guardian" || g.state === "found"))
    return "";
  const empty = gear.length - saved.length;
  const check = saved.filter((g) => g.state in reasonNote).length;
  return [
    check
      ? check +
        " of " +
        saved.length +
        (saved.length === 1 ? " item" : " items") +
        (check === 1 ? " needs checking." : " need checking.")
      : saved.length > 0 && "All gear found.",
    empty > 0 && empty + (empty === 1 ? " empty slot." : " empty slots."),
  ]
    .filter(Boolean)
    .join(" ");
}

// Only when each slot is saved and that exact copy is on the Guardian.
export const allEquipped = (gear: Gear[]) =>
  gear.every((g) => g.state === "equipped");

// The saved build an unsaved one still belongs to. A build that was saved again
// or deleted since doesn't get its changes.
export const editedBuild = ({ build }: Working, entries: LibraryEntry[]) =>
  build && entries.find((e) => e.id === build.id && e.saved === build.saved);
