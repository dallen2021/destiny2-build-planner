import { expect, it } from "vitest";
import {
  slotted,
  socketLayout,
  fitsSockets,
  equippedArtifact,
  socketBucket,
} from "./socket-artifacts";
import { checkArtifact } from "./artifact";
import type { DestinyProfileResponse } from "../../destiny/inventory";
import { abilityCatalog } from "./catalog";

const tablet = socketLayout(3821685388)!;
const [a, b, c] = tablet.tiers.map((t) => t.perks.map((p) => p.hash));
const picks = [a[0], a[1], b[0], b[1], b[2], c[0], c[1]];
const equip = (plugs: number[] = picks): DestinyProfileResponse => ({
  characterEquipment: {
    data: {
      one: {
        items: [
          {
            bucketHash: socketBucket,
            itemHash: tablet.hash,
            itemInstanceId: "12",
          },
        ],
      },
      two: { items: [] },
    },
  },
  itemComponents: {
    sockets: {
      data: {
        12: {
          sockets: [...plugs, 3967741860].map((plugHash) => ({
            plugHash,
            isEnabled: true,
            isVisible: true,
          })),
        },
      },
    },
  },
});
const check = (perkHashes: number[], artifactPoints?: number) =>
  checkArtifact({ artifactHash: tablet.hash, perkHashes }, { artifactPoints });

it("uses Tablet of Ruin's seven equipped perks and excludes reset and other Guardians", () => {
  const profile = equip();
  expect(equippedArtifact(profile, "one")).toMatchObject({
    artifactPoints: 7,
    active: { artifactHash: 3821685388, perkHashes: picks },
  });
  expect(equippedArtifact(profile, "two")).toBeUndefined();
  const empty = equippedArtifact(equip(picks.map(() => 1235188590)), "one")!;
  expect(empty.active.perkHashes).toEqual([]);
  expect(empty.artifactPoints).toBe(7);
});
it("never substitutes a current budget for missing, conflicting or misassigned sockets", () => {
  for (const plugs of [
    picks.slice(0, 6),
    [c[2], ...picks.slice(1)],
    [a[1], ...picks.slice(1)],
    [987, ...picks.slice(1)],
  ]) {
    expect(equippedArtifact(equip(plugs), "one")).toBeNull();
  }
  const p = equip();
  p.itemComponents!.sockets!.data!["12"].sockets![0].isEnabled = false;
  expect(equippedArtifact(p, "one")).toBeNull();
  p.itemComponents!.sockets!.data!["12"].sockets![0].plugHash = 1235188590;
  expect(equippedArtifact(p, "one")?.artifactPoints).toBe(6);
});
it("validates every nested set of compatible slots, including overlap, for all seven layouts", () => {
  expect(slotted).toHaveLength(7);
  for (const d of slotted) {
    expect(d.slots).toHaveLength(7);
    const [first, middle, last] = d.tiers.map((t) =>
      t.perks.map((p) => p.hash),
    );
    expect([first.length, middle.length, last.length]).toEqual([7, 7, 7]);
    for (let x = 0; x <= 7; x++)
      for (let y = 0; y <= 7; y++)
        for (let z = 0; z <= 7; z++) {
          const sample = new Set([
            ...last.slice(0, z),
            ...middle.slice(0, y),
            ...first.slice(0, x),
          ]);
          expect(fitsSockets(d, sample)).toBe(
            z <= 2 && y + z <= 5 && x + y + z <= 7,
          );
        }
  }
});
it("blocks incompatible picks and excess totals even with a future budget", () => {
  expect(check(c.slice(0, 2), 7).artifact!.tiers[2].perks[2].state).toBe(
    "no-slot",
  );
  expect(check([...b.slice(0, 4), ...c.slice(0, 2)], 7).issues).toContainEqual({
    code: "artifact-slots",
  });
  expect(check([...picks, a[2]], 17).issues).toContainEqual({
    code: "over-budget",
  });
  expect(check(picks, 17).artifact!.budget).toBe(7);
  expect(check([a[0]], 0).issues).toContainEqual({ code: "over-budget" });
  expect(check([a[0]]).artifact!.budget).toBeNull();
});
it("uses synced defaults until an explicit simulation, and preserves old overspent plans for repair", () => {
  const progress = equippedArtifact(equip(), "one")!;
  expect(
    checkArtifact(progress.active, {
      artifactProgress: progress,
      artifactPoints: 3,
    }).issues,
  ).toEqual([]);
  expect(
    checkArtifact(progress.active, {
      artifactProgress: progress,
      artifactPoints: 3,
      simulateArtifact: true,
    }).issues,
  ).toContainEqual({ code: "over-budget" });
  const old = abilityCatalog.artifacts[2894222926];
  const plan = {
    artifactHash: old.hash,
    perkHashes: old.tiers
      .flatMap((t) => t.perks.map((p) => p.hash))
      .slice(0, 17),
  };
  expect(checkArtifact(plan, {}).artifact).toMatchObject({
    pointsUsed: 17,
    budget: null,
    remaining: null,
  });
  expect(checkArtifact(plan, { artifactPoints: 12 }).issues).toContainEqual({
    code: "over-budget",
  });
  expect(
    checkArtifact(plan, { artifactProgress: progress }).issues,
  ).toContainEqual({ code: "artifact-mismatch" });
  expect(plan.perkHashes).toHaveLength(17);
});
