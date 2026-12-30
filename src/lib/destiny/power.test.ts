import { expect, it } from "vitest";
import { SAMPLE } from "../planner/sample";
import { WEAPONS, SLOTS, type Item } from "../planner/model";
import { gearPower, powerReports } from "./power";

const [hero, other] = SAMPLE.characters;
const equipment = [...WEAPONS, ...SLOTS].map(
  (slot) =>
    SAMPLE.items.find(
      (item) =>
        item.characterId === hero.id &&
        item.isEquipped &&
        item.slotName === slot,
    )!,
);
const kinetic = equipment[0];
function gun(id: string, patch: Partial<Item> = {}): Item {
  return {
    ...kinetic,
    id,
    itemInstanceId: id,
    power: 510,
    classType: 3,
    isEquipped: false,
    location: "carried",
    characterId: hero.id,
    rarity: "Legendary",
    ...patch,
  };
}

it("builds every Power report with one identity index and one eligibility pass", () => {
  const expected = SAMPLE.characters.map((c) =>
    gearPower(SAMPLE.items, c, true),
  );
  let reads = 0;
  const items = [...SAMPLE.items];
  const iterate = items[Symbol.iterator].bind(items);
  items[Symbol.iterator] = () => {
    reads++;
    return iterate();
  };
  const { accountPower, powers } = powerReports(items, SAMPLE.characters, true);
  expect(reads).toBe(2);
  expect(accountPower).toEqual(gearPower(SAMPLE.items, undefined, true));
  expect([...powers.keys()]).toEqual(SAMPLE.characters.map((c) => c.id));
  expect([...powers.values()]).toEqual(expected);
  expect(powers.get(hero.id)?.partial).toBe(true);
});

it("prefers carried gear to Postmaster ties and ignores zero or ambiguous IDs", () => {
  const mail = gun("post", { location: "postmaster" });
  const bag = gun("bag");
  const invalid = gun("0", { power: 600 });
  const duplicate = gun("conflict", { power: 590 });
  const sightings = [
    mail,
    bag,
    invalid,
    duplicate,
    { ...duplicate, location: "account" as const },
  ];
  for (const items of [sightings, [...sightings].reverse()]) {
    const { accountPower, powers } = powerReports(items, [hero]);
    expect(powers.get(hero.id)?.slots[0].item).toBe(bag);
    expect(accountPower.slots[0].item).toBe(bag);
    expect(accountPower.power).toBeNull();
  }
});

it("resolves only contradictory Vault flags for Guardian Power and excludes unopened packages", () => {
  const vault = { location: "vault" as const, characterId: null };
  const state = {
    ...kinetic.state,
    canEquip: false,
    cannotEquipReason: 16,
    isWrapper: false,
  };
  const valid = gun("ordinary", { ...vault, state });
  const blocked = gun("locked", {
    ...vault,
    power: 525,
    state: { ...state, cannotEquipReason: 20 },
  });
  const wrapped = gun("package", {
    ...vault,
    power: 550,
    state: { ...state, isWrapper: true },
  });
  const { powers, accountPower } = powerReports(
    [valid, blocked, wrapped],
    [hero],
  );
  expect(powers.get(hero.id)?.slots[0].item).toBe(valid);
  expect(accountPower.slots[0].item).toBe(blocked);
});

it("distinguishes an equipped transfer delay from a copy bound to its owner", () => {
  const tied = gun("tied", {
    power: 550,
    state: { ...kinetic.state, canTransfer: false, transferStatus: 2 },
  });
  const worn = gun("worn", {
    location: "equipped",
    isEquipped: true,
    state: { ...kinetic.state, canTransfer: false, transferStatus: 1 },
  });
  const bad = gun("stale", {
    power: 520,
    location: "vault",
    characterId: null,
    state: worn.state,
  });
  const { powers, accountPower } = powerReports(
    [bad, tied, worn],
    [hero, other],
  );
  expect(powers.get(hero.id)?.slots[0].item).toBe(tied);
  expect(powers.get(other.id)?.slots[0].item).toBe(worn);
  expect(accountPower.slots[0].item).toBe(tied);
});
