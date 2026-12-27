import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/planner/model";
import { meets, perkMatch } from "./inventory";
import { statesBeyond } from "./parts";
import { socketTitle } from "./socket-board";

const item = {
  name: "Fatebringer",
  location: "vault",
  isEquipped: false,
  state: { masterworked: true, locked: false },
  sockets: [
    { name: "Explosive Payload", reusablePlugs: [] },
    {
      name: "Eye of the Storm",
      reusablePlugs: [
        { name: "Firefly", canInsert: true, isEnabled: true },
        { name: "Outlaw", canInsert: false, isEnabled: true },
      ],
    },
  ],
} as unknown as Item;

describe("inventory filters", () => {
  const solar = new Set(["Solar", "Exotic", "Locked", "Set: Techsec"]);

  it("widens within a group and narrows across groups", () => {
    expect(meets(["Solar", "Void"], solar)).toBe(true);
    expect(meets(["Void", "Arc"], solar)).toBe(false);
    expect(meets(["Solar", "Exotic"], solar)).toBe(true);
    expect(meets(["Solar", "Legendary"], solar)).toBe(false);
    expect(meets(["Set: Bushido", "Set: Techsec"], solar)).toBe(true);
  });

  it("requires every status and tag", () => {
    expect(meets(["Locked"], solar)).toBe(true);
    expect(meets(["Locked", "Pinned"], solar)).toBe(false);
    expect(meets([], new Set())).toBe(true);
  });

  it("keeps the review tag separate from the Review group", () => {
    expect(meets(["Review"], new Set(["review"]))).toBe(false);
    expect(meets(["Review", "Keep"], new Set(["Keep"]))).toBe(true);
    expect(meets(["review", "Keep"], new Set(["Keep"]))).toBe(false);
  });
});

describe("perk matches", () => {
  it("says whether the perk is installed or only selectable", () => {
    expect(perkMatch(item, "explosive", false)).toEqual({
      name: "Explosive Payload",
      installed: true,
    });
    expect(perkMatch(item, "firefly", false)).toEqual({
      name: "Firefly",
      installed: false,
    });
    expect(perkMatch(item, "firefly", true)).toBeUndefined();
  });

  it("does not offer a perk this copy cannot insert", () => {
    expect(perkMatch(item, "outlaw", false)).toBeUndefined();
  });

  it("stays quiet when the item name matched", () => {
    expect(perkMatch(item, "fatebringer", false)).toBeUndefined();
  });
});

it("does not repeat the location in the item states", () => {
  expect(statesBeyond(item, "Vault · Copy 1")).toBe("Masterwork");
  expect(statesBeyond(item, "Hunter")).toBe("vault · Masterwork");
});

describe("socket titles", () => {
  const title = (category: string, name = "Plug", role?: string) =>
    socketTitle({ category, name, role } as Parameters<typeof socketTitle>[0]);

  it("keeps weapon parts apart from traits", () => {
    expect(title("tubes")).toBe("Launcher Barrel");
    expect(title("batteries")).toBe("Battery");
    expect(title("scopes")).toBe("Sight");
    expect(title("frames")).toBe("Trait");
    expect(title("barrels")).toBe("Barrel");
  });

  it("names an empty socket like its filled twin", () => {
    const empty = "crafting.recipes.empty_socket";
    expect(title(empty, "Empty Tubes Socket")).toBe(title("tubes"));
    expect(title(empty, "Empty Traits Socket")).toBe(title("frames"));
    expect(
      title(
        "crafting.plugs.weapons.mods.transfusers.level",
        "Empty Weapon Level Boost Socket",
      ),
    ).toBe(title("crafting.plugs.weapons.mods.transfusers.level"));
    expect(title("v400.weapon.mod_empty", "Empty Mod Socket")).toBe("Mod");
  });

  it("trusts a catalog role", () => {
    expect(title("frames", "Firefly", "Trait")).toBe("Trait");
    expect(title("scopes", "Scope", "Scope")).toBe("Scope");
  });
});
