import { describe, expect, it } from "vitest";
import { catalogDetail } from "../catalog";
import { SAMPLE } from "../sample";
import {
  abilityCatalog as db,
  createPlan,
  editPlan,
  evaluatePlan,
  readArtifactProgress,
  type AbilityPlan,
} from ".";

const artifactHash = 2894222926;
const definition = db.artifacts[artifactHash];
const first = definition.tiers[0].perks.map((p) => p.hash);
const charge = 3619040075;
const trust = catalogDetail(810474118)!.item;
function plan(perkHashes: number[] = []): AbilityPlan {
  return { ...createPlan(4282591831), artifact: { artifactHash, perkHashes } };
}
function report(perks: number[], artifactPoints?: number) {
  return evaluatePlan(plan(perks), { artifactPoints, gear: [trust] });
}
const artifactRecs = (report: ReturnType<typeof evaluatePlan>) =>
  report.recommendations.filter(
    (r) => r.kind === "artifact" || r.kind === "champion",
  );

describe("season-bound artifact plan", () => {
  it("flags a wasted counter only for a complete known weapon set", () => {
    const gear = SAMPLE.items.filter(
      (i) =>
        i.kind === "weapon" && i.isEquipped && i.characterId === "sample-1",
    );
    const picks = plan([4217417018]);
    expect(
      artifactRecs(evaluatePlan(picks, { artifactPoints: 1, gear })),
    ).toMatchObject([{ status: "mismatch", kind: "artifact" }]);
    expect(
      artifactRecs(
        evaluatePlan(picks, { artifactPoints: 1, gear: gear.slice(0, 2) }),
      ),
    ).toEqual([]);
    expect(
      artifactRecs(
        evaluatePlan(picks, {
          artifactPoints: 1,
          gear: gear.map((i) => ({ ...i, family: undefined })),
        }),
      ),
    ).toEqual([]);
  });
  it("provides every indexed perk's source, icon, text and tier gate", () => {
    const { artifact } = report([]);
    expect(definition.name).toBe("Implement of Curiosity");
    expect(artifact?.tiers.map((t) => t.required)).toEqual([0, 3, 5, 7, 10]);
    const perks = artifact!.tiers.flatMap((t) => t.perks);
    expect(new Set(perks.map((p) => p.hash)).size).toBe(35);
    for (const perk of perks) {
      expect(perk.descriptionPerkHash).toBeGreaterThan(0);
      expect(perk.description).toBeTruthy();
      expect(perk.icon).toMatch(/^\/common\//);
    }
  });
  it("never assumes the point budget or equates planning with an active perk", () => {
    const reportUnknown = report([first[0]]);
    expect(reportUnknown.artifact?.remaining).toBeNull();
    expect(reportUnknown.artifact?.tiers[0].perks[0]).toMatchObject({
      selected: true,
      state: "unverified",
    });
    expect(artifactRecs(reportUnknown)).toEqual([]);
    expect(report([], 0).artifact?.tiers[0].perks[0].state).toBe("full");
    expect(artifactRecs(report([], 0))).toEqual([]);
    expect(report([first[0]], 1).artifact?.tiers[0].perks[0].state).toBe(
      "planned",
    );
    expect(
      report([...first, ...definition.tiers[1].perks.map((p) => p.hash)], 14)
        .issues,
    ).toEqual([]);
  });
  it("rejects wrong artifacts, unknown perks, duplicate spending, bad budgets and over-allocation", () => {
    expect(
      evaluatePlan({ ...plan(), artifact: { artifactHash: 1, perkHashes: [] } })
        .issues[0].code,
    ).toBe("unknown-artifact");
    expect(report([0], 1).issues[0].code).toBe("unknown-perk");
    expect(
      report([first[0], first[0], first[1], charge], 4).issues.map(
        (i) => i.code,
      ),
    ).toEqual(["duplicate-perk", "tier-locked"]);
    for (const n of [NaN, Infinity, 1.5, -1])
      expect(report([], n).issues[0].code).toBe("invalid-budget");
    expect(report(first, 6).issues[0].code).toBe("over-budget");
    expect(report(first, 6).recommendations).toEqual([]);
  });
  it("counts by reachable tiers, regardless of input order, and catches cascades on removal", () => {
    const picks = [charge, ...first.slice(0, 3)];
    const valid = plan(picks);
    expect(report(picks, 4)).toEqual(report([...picks].reverse(), 4));
    expect(report(picks, 4).issues).toEqual([]);
    const changed = editPlan(valid, {
      kind: "artifact",
      perkHash: first[1],
      selected: false,
    });
    const { issues, artifact } = evaluatePlan(changed, { artifactPoints: 4 });
    expect(issues).toEqual([
      { code: "tier-locked", tierHash: definition.tiers[1].tierHash },
    ]);
    expect(artifact?.tiers[1].shortfall).toBe(1);
    expect(artifact?.tiers[2].shortfall).toBe(3);
    expect(valid.artifact?.perkHashes).toHaveLength(4);
    const impossible = definition.tiers
      .slice(1)
      .flatMap((t) => t.perks.map((p) => p.hash));
    expect(report(impossible, 35).issues).toHaveLength(4);
  });
  it("reproduces the minimum points needed from every lower tier subset", () => {
    for (let mask = 0; mask < 128; mask++) {
      const picks = first.filter((_, i) => mask & (1 << i));
      const result = report([charge, ...picks], 8);
      expect(result.issues.length).toBe(picks.length >= 3 ? 0 : 1);
      expect(result.artifact?.tiers[1].shortfall).toBe(
        Math.max(0, 3 - picks.length),
      );
    }
  });
  it("links Trust to a potential Barrier counter only when reachable, and never alters armor stats", () => {
    const context = { gear: [trust], artifactPoints: 1 };
    const before = evaluatePlan(plan(), context);
    const suggestion = artifactRecs(before).find(
      (r) => r.champion === "Barrier",
    )!;
    expect(suggestion).toMatchObject({
      status: "suggested",
      evidence: [810474118, 4217417017],
    });
    expect(suggestion.reason).toContain("Hand Cannons");
    const changed = editPlan(plan(), suggestion.edit!);
    const after = evaluatePlan(changed, context);
    expect(artifactRecs(after)).toMatchObject([
      { status: "planned", champion: "Barrier" },
    ]);
    expect(before.stats).toEqual(after.stats);
    expect(artifactRecs(evaluatePlan(changed, { artifactPoints: 1 }))).toEqual(
      [],
    );
  });
  it("uses the selected Prismatic Super for charge and weapon matching", () => {
    const start = plan(first.slice(0, 3));
    const solar = editPlan(start, {
      kind: "socket",
      index: 2,
      plugHash: 2370269390,
    });
    const arc = editPlan(start, {
      kind: "socket",
      index: 2,
      plugHash: 2370269388,
    });
    const picks = (p: AbilityPlan) =>
      artifactRecs(evaluatePlan(p, { gear: [trust], artifactPoints: 4 })).map(
        (r) => r.id,
      );
    expect(picks(start)).not.toContain("artifact-" + charge);
    expect(picks(arc)).toContain("artifact-" + charge);
    expect(picks(arc)).not.toContain("artifact-3619040076");
    expect(picks(solar)).toContain("artifact-3619040076");
    expect(picks(solar)).not.toContain("artifact-" + charge);
  });
  it("links Arc melee to a planned artifact source of Jolt only after Tazer Tag is picked", () => {
    const base = {
      ...createPlan(2932390016),
      artifact: {
        artifactHash,
        perkHashes: [
          ...first,
          ...definition.tiers[1].perks.slice(0, 3).map((p) => p.hash),
        ],
      },
    };
    const before = evaluatePlan(base, { artifactPoints: 12 });
    const tag = artifactRecs(before).find(
      (r) => r.id === "artifact-2742146818",
    )!;
    expect(tag).toBeTruthy();
    expect(
      artifactRecs(before).some((r) => r.id === "artifact-2903198433"),
    ).toBe(false);
    const after = evaluatePlan(editPlan(base, tag.edit!), {
      artifactPoints: 12,
    });
    expect(
      artifactRecs(after).find((r) => r.id === "artifact-2903198433")?.evidence,
    ).toContain(2742146818);
  });
});

function snapshot() {
  return {
    profile: { artifactHash, pointsAcquired: 4, other: "ignored" },
    character: {
      artifactHash,
      pointsUsed: 1,
      tiers: definition.tiers.map((t, i) => ({
        tierHash: t.tierHash,
        isUnlocked: i === 0,
        items: t.perks.map((p) => ({
          itemHash: p.hash,
          isActive: p.hash === first[0],
          isVisible: true,
        })),
      })),
    },
  };
}
describe("Bungie artifact component adapter", () => {
  it("keeps hidden perks out of recommendations and active picks separate from the draft", () => {
    const { profile, character } = snapshot();
    character.tiers[0].items[1].isVisible = false;
    const artifactProgress = readArtifactProgress(profile, character)!;
    const state = evaluatePlan(plan([first[2]]), {
      artifactProgress,
      artifactPoints: 100,
    });
    expect(state.artifact?.budget).toBe(4);
    const row = state.artifact!.tiers[0].perks;
    expect(row[0]).toMatchObject({ active: true, selected: false });
    expect(row[1].state).toBe("hidden");
    expect(row[2]).toMatchObject({
      active: false,
      selected: true,
      state: "planned",
    });
    expect(
      evaluatePlan(plan([first[1]]), { artifactProgress }).issues[0].code,
    ).toBe("hidden-perk");
    expect(
      evaluatePlan(plan(), {
        artifactProgress: {
          ...artifactProgress,
          active: { artifactHash: 42, perkHashes: [] },
        },
      }).issues[0].code,
    ).toBe("artifact-mismatch");
  });
  it("keeps acquired points, active perks and visibility distinct and drops unrelated fields", () => {
    const { profile, character } = snapshot();
    character.tiers[2].items[0].isVisible = false;
    const read = readArtifactProgress(profile, character);
    expect(read).toEqual({
      active: { artifactHash, perkHashes: [first[0]] },
      artifactPoints: 4,
      visible: definition.tiers
        .flatMap((t) => t.perks.map((p) => p.hash))
        .filter((h) => h !== definition.tiers[2].perks[0].hash),
    });
  });
  it("fails closed for missing, stale, partial, contradictory and duplicate progression data", () => {
    const { profile, character } = snapshot();
    expect(readArtifactProgress(null, character)).toBeNull();
    expect(readArtifactProgress(profile, {})).toBeNull();
    expect(
      readArtifactProgress({ ...profile, artifactHash: 1 }, character),
    ).toBeNull();
    expect(
      readArtifactProgress(profile, { ...character, pointsUsed: 2 }),
    ).toBeNull();
    expect(
      readArtifactProgress({ ...profile, pointsAcquired: 0 }, character),
    ).toBeNull();
    const tier = character.tiers[0];
    tier.items[0].isVisible = false;
    expect(readArtifactProgress(profile, character)).toBeNull();
    tier.items[0].isVisible = true;
    tier.isUnlocked = false;
    expect(readArtifactProgress(profile, character)).toBeNull();
    tier.isUnlocked = true;
    tier.items[2] = tier.items[1];
    expect(readArtifactProgress(profile, character)).toBeNull();
    tier.items.pop();
    expect(readArtifactProgress(profile, character)).toBeNull();
  });
});
