// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { normalizeDestinyInventory } from "@/lib/destiny/inventory";
import { planGearAction } from "@/lib/destiny/item-actions";
import { armorPool } from "@/lib/planner/armor-pool";
import { armorHashes } from "@/lib/planner/gear";
import { baseDraft } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { PoolView } from "./pool-view";

it("counts usable Vault copies, explains a block on a sibling and leaves live equip guarded", async () => {
  const hero = { ...SAMPLE.characters[0], id: "11" };
  const itemHash = 2405271937;
  const stats = Object.fromEntries(armorHashes.map((h) => [h, { value: 12 }]));
  const { items } = normalizeDestinyInventory(
    {
      profileInventory: {
        data: {
          items: ["101", "102"].map((itemInstanceId) => ({
            itemInstanceId,
            itemHash,
            bucketHash: 138197802,
            transferStatus: 0,
          })),
        },
      },
      itemComponents: {
        instances: {
          data: {
            "101": { canEquip: false, cannotEquipReason: 0 },
            "102": { canEquip: false, cannotEquipReason: 66 },
          },
        },
        stats: { data: { "101": { stats }, "102": { stats } } },
      },
    },
    {
      [itemHash]: {
        classType: 1,
        itemType: 2,
        equippable: true,
        displayProperties: { name: "St0mp-EE5" },
        equippingBlock: { equipmentSlotTypeHash: 20886954 },
        inventory: { tierTypeName: "Exotic", bucketTypeHash: 20886954 },
      },
    },
    "planner",
  );
  const pool = armorPool({
    items,
    character: hero.id,
    cls: 1,
    draft: baseDraft(items, hero),
    excluded: [],
    offset: armorHashes.map(() => 0),
  });
  expect(pool.exotics).toMatchObject([{ itemHash, owned: 1 }]);
  expect(
    planGearAction({
      data: {
        items,
        characters: [hero],
        membershipId: "99",
        partial: false,
        itemActions: "ready",
      },
      itemId: "101",
      target: { location: "equipped", characterId: hero.id },
    }),
  ).toMatchObject({ ok: false, code: "refused" });

  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <PoolView
          pool={pool}
          startOpen
          partial={false}
          identify={() => "Vault"}
        />,
      ),
    );
    expect(host.querySelector("summary")?.textContent).toContain(
      "1 of 2 pieces",
    );
    const button = host.querySelector("button")!;
    expect(button.textContent).toContain("Equip restrictions");
    await act(async () => button.click());
    expect(host.querySelectorAll("li")).toHaveLength(1);
    expect(host.querySelector("li")?.textContent).toContain(
      "Blocked by Bungie",
    );
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
