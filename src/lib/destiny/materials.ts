import type {
  CharacterSummary,
  NormalizedDestinyItem as Item,
} from "./inventory";

export function materialCounts(items: Item[], characters: CharacterSummary[]) {
  const totals = new Map<
    number,
    { item: Item; quantity: number; locations: Map<string, number> }
  >();
  for (const i of items) {
    if (i.kind !== "consumable" && i.kind !== "currency") continue;
    const user = characters.find((c) => c.id === i.characterId);
    const place =
      i.location === "postmaster"
        ? (user?.className ?? "Unknown") + " Postmaster"
        : i.location === "vault" && i.bucketHash !== 1469714392
          ? "Vault"
          : i.location === "carried"
            ? (user?.className ?? "Carried")
            : "Account";
    const count = totals.get(i.itemHash) ?? {
      item: i,
      quantity: 0,
      locations: new Map<string, number>(),
    };
    count.quantity += i.quantity;
    count.locations.set(place, (count.locations.get(place) ?? 0) + i.quantity);
    totals.set(i.itemHash, count);
  }
  return [...totals.values()].sort((a, b) =>
    a.item.name.localeCompare(b.item.name),
  );
}
