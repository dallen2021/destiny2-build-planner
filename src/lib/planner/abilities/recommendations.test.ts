import { describe, expect, it } from "vitest";
import { catalogDetail } from "../catalog";
import { socket } from "../gear";
import { SAMPLE } from "../sample";
import {
  abilityCatalog as db,
  createPlan,
  editPlan,
  evaluatePlan,
  type AbilityContext,
  type AbilityPlan,
} from ".";

const solar = 2240888816;
function build(hash: number, sockets: Record<number, number>) {
  const base = createPlan(hash);
  return { ...base, sockets: { ...base.sockets, ...sockets } };
}
function links(plan: AbilityPlan, context: AbilityContext = {}) {
  const result = evaluatePlan(plan, context);
  expect(result.issues).toEqual([]);
  return result.recommendations;
}
const gear = (hash: number) => SAMPLE.items.find((i) => i.itemHash === hash)!;
const artifactHash = 2894222926;
const first = db.artifacts[artifactHash].tiers[0].perks.map((p) => p.hash);
describe("evidence-based build links", () => {
  function helmetWithFinder(plugHash: number) {
    const helmet = gear(3960926756);
    return {
      ...helmet,
      sockets: [
        { ...socket(1, undefined, []), plugHash, name: "Heavy Ammo Finder" },
      ],
    };
  }
  it("links a real helmet mod to a discount without treating a deprecated namesake as active", () => {
    const plan = {
      ...createPlan(solar),
      artifact: { artifactHash, perkHashes: first.slice(0, 3) },
    };
    const discount = (hash: number) =>
      links(plan, { artifactPoints: 4, gear: [helmetWithFinder(hash)] }).find(
        (r) => r.id === "artifact-3619040078",
      );
    expect(discount(554409585)?.evidence).toEqual([
      3960926756, 554409585, 3619040078,
    ]);
    expect(discount(2867719094)).toBeUndefined();
  });
  it("exercises a positive contextual match for every artifact perk with real weapon and ability definitions", () => {
    const artifact = {
      artifactHash,
      perkHashes: [...first, 3619040074, 3834273541, 3834273543],
    };
    const prism = build(4282591831, {
      2: 2370269389,
      3: 2657901005,
      4: 886607940,
      7: 2835214901,
      9: 74393640,
    });
    const night = build(2453351420, {
      0: 2816982784,
      4: 1016030582,
      5: 187655373,
    });
    const matched = new Set<number>();
    for (const hash of [
      2154059444, 2271714488, 2150012406, 2149683300, 2150643740, 2187717691,
      2158575991,
    ]) {
      const weapons = [2152350211, hash].map((h) => catalogDetail(h)!.item);
      for (const plan of [prism, night]) {
        const context = {
          gear: [...weapons, helmetWithFinder(554409585)],
          artifactPoints: 11,
        };
        for (const r of links({ ...plan, artifact }, context)) {
          if (r.status === "mismatch" || !r.id.startsWith("artifact-"))
            continue;
          const perk = Number(r.id.slice("artifact-".length));
          expect(r.evidence).toContain(perk);
          matched.add(perk);
        }
      }
    }
    expect(matched).toEqual(
      new Set(
        db.artifacts[artifactHash].tiers.flatMap((t) =>
          t.perks.map((p) => p.hash),
        ),
      ),
    );
  });
  it("distinguishes Incandescent on a planned Trust roll from its mere presence in the available pool", () => {
    const plan = build(solar, { 3: 4016776975, 4: 1841016428, 5: 3066103998 });
    const trust = catalogDetail(810474118)!.item;
    const mod = {
      index: trust.sockets.find((s) =>
        s.reusablePlugHashes.includes(4293542123),
      )!.index,
      hash: 4293542123,
    };
    const context = { gear: [trust], mods: { [trust.id]: [mod] } };
    const initial = structuredClone({ plan, context });
    expect(
      links(plan, { gear: [trust] }).some((r) => r.id === "scorch-knife"),
    ).toBe(false);
    const result = links(plan, context);
    expect(result.find((r) => r.id === "scorch-knife")).toMatchObject({
      status: "planned",
      evidence: [810474118, 4293542123, 4016776975],
    });
    const ashes = result.find((r) => r.id === "fragment-1051276349")!;
    expect(ashes.edit).toMatchObject({ index: 7, plugHash: 1051276349 });
    expect(
      links(editPlan(plan, ashes.edit!), context).find((r) => r.id === ashes.id)
        ?.status,
    ).toBe("planned");
    expect(JSON.stringify(result)).not.toContain(trust.id);
    expect({ plan, context }).toEqual(initial);
    expect(
      links(plan, { gear: [trust], mods: { [trust.id]: [mod, mod] } }).some(
        (r) => r.id === "scorch-knife",
      ),
    ).toBe(false);
    expect(
      links(plan, { gear: [trust], mods: {} }).some(
        (r) => r.id === "scorch-knife",
      ),
    ).toBe(false);
  });
  it("retains a saved Trust interaction after Incandescent is installed in game", () => {
    const plan = build(solar, { 3: 4016776975, 4: 1841016428, 5: 3066103998 });
    const trust = catalogDetail(810474118)!.item;
    const hash = 4293542123;
    const { index } = trust.sockets.find((s) =>
      s.reusablePlugHashes.includes(hash),
    )!;
    const equipped = {
      ...trust,
      id: "owned",
      itemInstanceId: "owned",
      location: "equipped" as const,
      isEquipped: true,
      sockets: trust.sockets.map((s) =>
        s.index === index
          ? { ...s, plugHash: hash, reusablePlugs: [], reusablePlugHashes: [] }
          : s,
      ),
    };
    const mods = { owned: [{ index, hash }] };
    const trigger = () =>
      links(plan, { gear: [equipped], mods }).find(
        (r) => r.id === "scorch-knife",
      );
    expect(trigger()?.evidence).toEqual([810474118, hash, 4016776975]);
    equipped.sockets.find((s) => s.index === index)!.isEnabled = false;
    expect(trigger()).toBeUndefined();
  });

  it("requires an actual Scorch source and does not displace a chosen fragment", () => {
    const plan = build(solar, {
      3: 4016776975,
      4: 2581086849,
      5: 3066103998,
      7: 1051276349,
      8: 1051276351,
    });
    const result = links(plan);
    expect(result.find((r) => r.id === "scorch-knife")?.evidence).toContain(
      2581086849,
    );
    expect(result.some((r) => r.edit)).toBe(false);
  });
  it.each([
    [solar, 3960926756, 2, 375052471, "Golden Gun: Deadshot"],
    [2932390016, 4057875770, 2, 119041299, "Thundercrash"],
    [3941205951, 3787517196, 4, 2581086849, "Solar Grenade"],
  ] as const)(
    "checks the real Exotic intrinsic for subclass %s and offers a legal alternative",
    (hash, armor, index, current, name) => {
      const plan = build(hash, { [index]: current });
      const context = { gear: [gear(armor)] };
      const mismatch = links(plan, context).find((r) => r.kind === "exotic")!;
      expect(mismatch.status).toBe("mismatch");
      expect(mismatch.reason).toBe(db.exotics[armor].intrinsic.description);
      const changed = editPlan(plan, mismatch.edit!);
      expect(db.plugs[changed.sockets[index]].name).toBe(name);
      expect(
        links(changed, context).find((r) => r.kind === "exotic")?.status,
      ).toBe("planned");
    },
  );
  it("does not invent a compatible Super when an Exotic's required ability is unavailable", () => {
    const mismatch = links(createPlan(2328211300), {
      gear: [gear(3960926756)],
    })[0];
    expect(mismatch.status).toBe("mismatch");
    expect(mismatch.edit).toBeUndefined();
  });
  it("links Flow State only once a Jolt source is actually selected", () => {
    const start = build(2328211300, { 5: 4194622036 });
    const before = links(start);
    expect(before.some((r) => r.id === "flow-state")).toBe(false);
    const shock = before.find((r) => r.id === "fragment-1727069364")!;
    const after = links(editPlan(start, shock.edit!));
    expect(after.find((r) => r.id === "flow-state")?.evidence).toContain(
      1727069364,
    );
    expect(after.some((r) => r.id === "fragment-1727069363")).toBe(true);
  });
  it("separates Void and Arc grenades with the same Prismatic fragment", () => {
    const start = build(4282591831, {
      4: 886607940,
      7: 2835214901,
      9: 124726504,
    });
    const plan = { ...start, artifact: { artifactHash, perkHashes: first } };
    const voidResult = links(plan, { artifactPoints: 8 });
    expect(
      voidResult.find((r) => r.id === "artifact-3834273539")?.evidence,
    ).toEqual([886607940, 124726504, 3834273539]);
    const arc = editPlan(plan, {
      kind: "socket",
      index: 4,
      plugHash: 3897682694,
    });
    const arcResult = links(arc, { artifactPoints: 8 });
    expect(arcResult.some((r) => r.id === "artifact-3834273539")).toBe(false);
    expect(
      arcResult.find((r) => r.id === "artifact-2903198433")?.evidence,
    ).toContain(3897682694);
  });
  it.each([
    [
      2453351420,
      { 0: 2816982784, 3: 1139822081, 4: 1016030582, 5: 187655373 },
      "fragment-2661180601",
    ],
    [3291545503, { 5: 668903196 }, "fragment-3469412975"],
    [3785442599, { 4: 2809342386, 5: 4249729127 }, "fragment-4208512218"],
  ] as const)(
    "recommends an appropriate fragment for %s",
    (hash, sockets, id) => {
      expect(links(build(hash, sockets)).find((r) => r.id === id)?.status).toBe(
        "suggested",
      );
    },
  );
  it("returns deterministic, evidenced, individually valid edits across every subclass and each artifact gate", () => {
    const artifact = db.artifacts[artifactHash];
    const perks = artifact.tiers.flatMap((t) => t.perks.map((p) => p.hash));
    let count = 0;
    for (const sub of Object.values(db.subclasses)) {
      const plan = createPlan(sub.hash);
      for (const s of sub.sockets)
        if (
          (s.role === "aspect" &&
            !Object.values(plan.sockets).includes(s.choices[0])) ||
          (!s.initial && !s.empty.length)
        )
          plan.sockets[s.index] = s.choices[0];
      for (const tier of artifact.tiers) {
        plan.artifact = {
          artifactHash,
          perkHashes: perks.slice(0, tier.required),
        };
        const context = {
          gear: SAMPLE.items.filter(
            (i) => i.isEquipped && i.characterId === "sample-" + sub.classType,
          ),
          artifactPoints: tier.required + 1,
        };
        const result = links(plan, context);
        expect(result).toEqual(links(plan, context));
        expect(new Set(result.map((r) => r.id)).size).toBe(result.length);
        for (const r of result) {
          expect(r.reason.length).toBeGreaterThan(0);
          expect(r.evidence.length).toBeGreaterThanOrEqual(2);
          if (!r.edit) continue;
          const changed = editPlan(plan, r.edit);
          const next = links(changed, context);
          expect(next.find((n) => n.id === r.id)?.status, r.id).toBe("planned");
          count++;
        }
      }
    }
    expect(count).toBeGreaterThan(100);
  });
});
