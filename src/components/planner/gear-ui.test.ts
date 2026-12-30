import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/planner/model";
import { meets, perkMatch } from "./inventory";
import { statesBeyond } from "./parts";
import { pairSockets, socketTitle } from "./socket-board";

const item = {
  name: "Fatebringer",
  location: "vault",
  isEquipped: false,
  state: { masterworked: true, locked: false },
  sockets: [
    {
      name: "Explosive Payload",
      index: 0,
      isVisible: true,
      isEnabled: true,
      reusablePlugs: [],
    },
    {
      name: "Eye of the Storm",
      index: 1,
      isVisible: true,
      isEnabled: true,
      reusablePlugs: [
        {
          name: "Firefly",
          index: 1,
          isVisible: true,
          canInsert: true,
          isEnabled: true,
        },
        {
          name: "Outlaw",
          index: 1,
          isVisible: true,
          canInsert: false,
          isEnabled: true,
        },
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

  it("widens within Status and within Tags, and narrows between them", () => {
    expect(meets(["Locked"], solar)).toBe(true);
    expect(meets(["Locked", "Pinned"], solar)).toBe(true);
    expect(meets(["Pinned", "Excluded"], solar)).toBe(false);
    expect(meets(["keep", "review"], new Set(["review"]))).toBe(true);
    expect(meets(["Locked", "keep"], solar)).toBe(false);
    expect(meets(["Locked", "keep"], new Set(["Locked", "keep"]))).toBe(true);
    expect(meets(["unknown"], solar)).toBe(false);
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

  it("names armor mod sockets by what they accept", () => {
    expect(title("enhancements.v2_general")).toBe("General mod");
    expect(title("enhancements.v2_head")).toBe("Helmet mod");
    expect(title("enhancements.v2_class_item")).toBe("Class item mod");
    expect(title("enhancements.artifice", "Empty Mod Socket")).toBe(
      "Artifice mod",
    );
    expect(title("enhancements.raid_v620")).toBe("Raid mod");
  });

  it("gives an inserted catalyst the title of its empty socket", () => {
    const empty = "v400.empty.exotic.masterwork";
    expect(title(empty, "Empty Catalyst Socket")).toBe("Catalyst");
    expect(title("v620.exotic.weapon.masterwork")).toBe("Catalyst");
    expect(title("v420.repackage.pulse_rifle0.masterwork")).toBe("Catalyst");
    expect(title("v300_new_hand_cannon0_masterwork")).toBe("Catalyst");
    expect(title("exotic_weapon_masterwork_upgrade")).toBe("Catalyst");
    expect(title("v400.plugs.weapons.masterworks.stat.range")).toBe(
      "Masterwork",
    );
  });

  it("files a combat flair with kill effects, not weapon mods", () => {
    expect(title("v900weapon.mod_confetti")).toBe("Kill effect");
    expect(title("v540.weapon.mod_confetti")).toBe("Mod");
  });

  it("trusts a catalog role", () => {
    expect(title("frames", "Firefly", "Trait")).toBe("Trait");
    expect(title("scopes", "Scope", "Scope")).toBe("Scope");
  });
});

describe("comparing sockets", () => {
  type Row = [category: string | null, name: string, visible?: boolean];
  const make = (itemHash: number, rows: Row[]) =>
    ({
      itemHash,
      sockets: rows.map(([category, name, isVisible = true], index) => ({
        category,
        name,
        index,
        isVisible,
        plugHash: name.length,
        reusablePlugs: [],
      })),
    }) as unknown as Item;
  const pairs = (a: Item, b: Item) =>
    pairSockets(a, b, [], []).map((p) => [p.role, p.a?.name, p.b?.name]);
  const general = "enhancements.v2_general",
    head = "enhancements.v2_head";

  it("never pairs a stat mod with a helmet mod", () => {
    const a = make(1, [
      [general, "Minor Super Mod"],
      [head, "Heavy Ammo Finder"],
      [head, "Empty Mod Socket"],
    ]);
    // The other helmet reports its sockets in another order.
    const b = make(2, [
      [head, "Harmonic Siphon"],
      [head, "Dynamo"],
      [general, "Health Mod"],
    ]);
    expect(pairs(a, b)).toEqual([
      ["General mod", "Minor Super Mod", "Health Mod"],
      ["Helmet mod", "Heavy Ammo Finder", "Harmonic Siphon"],
      ["Helmet mod 2", "Empty Mod Socket", "Dynamo"],
    ]);
  });

  it("leaves raid, artifice and unknown sockets unmatched", () => {
    const a = make(1, [
      ["enhancements.raid_v620", "Will of Light"],
      ["enhancements.artifice", "Health Forged"],
      [null, "Mystery"],
    ]);
    const b = make(2, [
      ["enhancements.raid_v700", "Release Recover"],
      ["enhancements.something_new", "Unknown"],
      [null, "Mystery"],
    ]);
    expect(pairs(a, b).every(([, x, y]) => !x !== !y)).toBe(true);
    expect(pairs(a, b)).toHaveLength(6);
  });

  it("pairs a filled weapon mod with an empty one, and traits in order", () => {
    const a = make(1, [
      ["frames", "Firefly"],
      ["weapon_tiering_kill_vfx", "Empty"],
      ["frames", "Outlaw"],
      ["v460.weapon.mod_hand_cannon", "Targeting"],
    ]);
    const b = make(2, [
      ["frames", "Rampage"],
      ["frames", "Kill Clip"],
      ["v400.weapon.mod_empty", "Empty Mod Socket"],
    ]);
    expect(pairs(a, b)).toEqual([
      ["Trait", "Firefly", "Rampage"],
      ["Kill effect", "Empty", undefined],
      ["Trait 2", "Outlaw", "Kill Clip"],
      ["Mod", "Targeting", "Empty Mod Socket"],
    ]);
  });

  it("matches copies of one item by socket position", () => {
    const a = make(1, [
      [null, "No selection"],
      [head, "Dynamo"],
      ["shader", "Hidden", false],
    ]);
    const b = make(1, [
      ["enhancements.raid_v620", "Will of Light"],
      [head, "Reaper"],
      ["shader", "Hidden", false],
    ]);
    expect(pairs(a, b).map(([, x, y]) => [x, y])).toEqual([
      ["No selection", "Will of Light"],
      ["Dynamo", "Reaper"],
    ]);
  });
});
