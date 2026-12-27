import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readWorld } from "@/lib/bungie/world";
import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import { reviewVault } from "@/lib/destiny/vault-clean";
import { abilityCatalog } from "@/lib/planner/abilities/catalog";
import { SESSION_COOKIE_NAME } from "@/lib/session/cookies";
import { sealSession } from "@/lib/session/session";
import { GET } from "./route";

vi.mock("@/lib/bungie/world", () => ({ readWorld: vi.fn() }));

// Adjacent instance IDs above Number.MAX_SAFE_INTEGER must stay distinct.
const saved = "6917529450000000000";
const other = "6917529450000000001";
const empty = { items: [] };
const both = { data: { a: empty, b: empty } };
const profile = {
  profile: { data: { characterIds: ["a", "b"] } },
  characters: { data: { a: { characterId: "a" }, b: { characterId: "b" } } },
  characterEquipment: both,
  characterInventories: both,
  profileInventory: {
    data: {
      items: [saved, other].map((itemInstanceId) => ({
        itemHash: 2001,
        itemInstanceId,
        state: 0,
      })),
    },
  },
  itemComponents: {
    instances: { data: { [saved]: {}, [other]: {} } },
    stats: {
      data: Object.fromEntries(
        [saved, other].map((id) => [
          id,
          { stats: { 1240592695: { value: 37 } } },
        ]),
      ),
    },
  },
  characterLoadouts: {
    data: {
      a: {
        loadouts: [
          {
            items: [
              { itemInstanceId: saved, plugItemHashes: [123] },
              { itemInstanceId: "0" },
            ],
          },
        ],
      },
      b: { loadouts: [empty, { items: [{ itemInstanceId: saved }] }] },
    },
  },
};

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  vi.stubEnv("BUNGIE_CLIENT_ID", "dummy");
  vi.stubEnv("BUNGIE_CLIENT_SECRET", "dummy");
  vi.stubEnv("BUNGIE_API_KEY", "dummy");
  vi.mocked(readWorld).mockResolvedValue({
    stale: false,
    version: abilityCatalog.version,
    definitions: {
      inventoryItems: {
        2001: {
          displayProperties: { name: "Test cannon" },
          inventory: { bucketTypeHash: 1498876634, tierTypeName: "Legendary" },
          itemType: 3,
        },
      },
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

async function inventory(overrides: Record<string, unknown> = {}) {
  const network = vi
    .fn()
    .mockResolvedValue(
      Response.json({ ErrorCode: 1, Response: { ...profile, ...overrides } }),
    );
  vi.stubGlobal("fetch", network);
  const now = new Date().toISOString();
  const token = await sealSession({
    id: "test",
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    accessToken: "fixture-access",
    refreshToken: "fixture-refresh",
    membershipId: "1",
    destinyMembership: { membershipType: 3, membershipId: "42" },
  });
  const request = new NextRequest("https://example.test/api/destiny/inventory");
  request.cookies.set(SESSION_COOKIE_NAME, token);
  const response = await GET(request);
  expect(network).toHaveBeenCalledTimes(1);
  expect(network).toHaveBeenCalledWith(
    expect.stringContaining("/Profile/42/"),
    expect.objectContaining({ method: "GET" }),
  );
  const components = new URL(network.mock.calls[0][0]).searchParams
    .get("components")!
    .split(",");
  expect(components).toEqual(
    expect.arrayContaining([
      "ProfileProgression",
      "CharacterProgressions",
      "CharacterEquipment",
      "CharacterLoadouts",
    ]),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const payload = (await response.json()) as DestinyInventoryApiPayload;
  const report = reviewVault(
    payload.items,
    { [saved]: ["slop"], [other]: ["slop"] },
    new Map(payload.loadoutItems?.map((id) => [id, ["In-game loadout"]])),
    !!payload.partial || !payload.loadoutItems,
  );
  return { payload, report };
}

describe("Inventory coverage for Vault Clean", () => {
  it("keeps the exact loaded copy protected, with no raw loadouts or session data", async () => {
    const { payload, report } = await inventory();
    expect(payload.partial).toBe(false);
    expect(payload.loadoutItems).toEqual([saved]);
    expect(JSON.stringify(payload)).not.toMatch(
      /characterLoadouts|plugItemHashes|fixture-access|fixture-refresh/,
    );
    expect(report.get(saved)?.group).toBe("Protected");
    expect(report.get(other)?.group).toBe("Review");
  });

  it("distinguishes explicit empty loadouts from unavailable coverage", async () => {
    const { payload, report } = await inventory({
      characterLoadouts: {
        data: { a: { loadouts: [] }, b: { loadouts: [empty] } },
      },
    });
    expect(payload.loadoutItems).toEqual([]);
    expect(report.get(saved)?.group).toBe("Review");
  });

  it.each([
    ["missing profile roster", { profile: undefined }],
    [
      "malformed instance entry",
      {
        itemComponents: {
          ...profile.itemComponents,
          instances: { data: { [saved]: {}, [other]: [] } },
        },
      },
    ],
    [
      "missing character inventory",
      { characterInventories: { data: { a: empty } } },
    ],
    [
      "missing equipment list",
      { characterEquipment: { data: { a: empty, b: {} } } },
    ],
    [
      "missing vault list",
      {
        profileInventory: { data: {} },
        characterInventories: {
          data: { a: profile.profileInventory.data, b: empty },
        },
      },
    ],
    [
      "missing item instances",
      { itemComponents: { stats: profile.itemComponents.stats } },
    ],
    [
      "instance map missing one weapon",
      {
        itemComponents: {
          ...profile.itemComponents,
          instances: { data: { [saved]: {} } },
        },
      },
    ],
    [
      "disabled character inventories",
      { characterInventories: { ...both, disabled: true } },
    ],
    [
      "disabled stats",
      {
        itemComponents: {
          ...profile.itemComponents,
          stats: { ...profile.itemComponents.stats, disabled: true },
        },
      },
    ],
    [
      "missing character in roster",
      { profile: { data: { characterIds: ["a", "b", "c"] } } },
    ],
  ] as const)("withholds advice for %s", async (_, override) => {
    const { payload, report } = await inventory(override);
    expect(payload.partial).toBe(true);
    expect(report.get(other)?.group).toBe("Verify");
    expect(report.get(saved)?.group).toBe("Protected");
  });

  it.each([
    ["missing items", {}],
    ["null loadout", null],
    ["malformed items", { items: {} }],
    ["missing ID", { items: [{}] }],
    ["invalid ID", { items: [{ itemInstanceId: " " }] }],
    ["lossy numeric ID", { items: [{ itemInstanceId: Number(other) }] }],
  ] as const)("does not treat %s as an empty loadout", async (_, entry) => {
    const { payload, report } = await inventory({
      characterLoadouts: {
        data: { ...profile.characterLoadouts.data, b: { loadouts: [entry] } },
      },
    });
    expect(payload.loadoutItems).toBeNull();
    expect(report.get(other)?.group).toBe("Verify");
  });

  it("withholds suggestions when loadouts are disabled even if data is present", async () => {
    const { payload, report } = await inventory({
      characterLoadouts: { ...profile.characterLoadouts, disabled: true },
    });
    expect(payload.loadoutItems).toBeNull();
    expect(report.get(other)?.group).toBe("Verify");
  });

  it("withholds advice on a copy with an unreadable state while retaining known protections", async () => {
    const { report } = await inventory({
      profileInventory: {
        data: {
          items: profile.profileInventory.data.items.map((item) => ({
            ...item,
            state: "unknown",
          })),
        },
      },
    });
    expect(report.get(other)?.group).toBe("Verify");
    expect(report.get(saved)?.group).toBe("Protected");
  });
});

const artifact = abilityCatalog.artifacts[2894222926];
const first = artifact.tiers[0].perks;
function progress(pick: number | null) {
  return {
    otherProgressions: "private-character",
    seasonalArtifact: {
      artifactHash: artifact.hash,
      pointsUsed: pick === null ? 0 : 1,
      resetCount: 7,
      tiers: artifact.tiers.map((tier, index) => ({
        tierHash: tier.tierHash,
        isUnlocked: index === 0,
        items: tier.perks.map((p) => ({
          itemHash: p.hash,
          isActive: p.hash === pick,
          isVisible: p.hash !== first[3].hash,
        })),
      })),
    },
  };
}
const account = {
  data: {
    checklists: ["private-account"],
    seasonalArtifact: {
      artifactHash: artifact.hash,
      pointsAcquired: 4,
      powerBonus: 12,
    },
  },
};
const progression = {
  profileProgression: account,
  characterProgressions: {
    data: {
      b: progress(first[1].hash),
      a: progress(first[0].hash),
      extra: progress(first[2].hash),
    },
  },
};

describe("read-only seasonal artifact progression", () => {
  it("binds the profile budget to the exact character, with no raw progression or tokens", async () => {
    const { payload } = await inventory(progression);
    const visible = artifact.tiers
      .flatMap((t) => t.perks.map((p) => p.hash))
      .filter((h) => h !== first[3].hash);
    expect(payload.characters.map((c) => c.artifactProgress)).toEqual(
      [0, 1].map((i) => ({
        artifactPoints: 4,
        visible,
        active: { artifactHash: artifact.hash, perkHashes: [first[i].hash] },
      })),
    );
    expect(JSON.stringify(payload)).not.toMatch(
      /private-account|private-character|powerBonus|resetCount|seasonalArtifact|fixture-access|fixture-refresh|characterProgressions|profileProgression/,
    );
  });
  it("preserves zero points and a confirmed empty selection, then drops it on an incomplete refresh", async () => {
    const { payload } = await inventory({
      profileProgression: {
        data: {
          seasonalArtifact: { artifactHash: artifact.hash, pointsAcquired: 0 },
        },
      },
      characterProgressions: {
        data: { a: progress(null), b: progress(first[1].hash) },
      },
    });
    expect(payload.characters[0].artifactProgress).toMatchObject({
      artifactPoints: 0,
      active: { perkHashes: [] },
    });
    expect(payload.characters[1].artifactProgress).toBeUndefined();
    expect(
      (await inventory()).payload.characters[0].artifactProgress,
    ).toBeUndefined();
  });
  it("ignores a malformed sibling without losing another Guardian's verified progress", async () => {
    const records = structuredClone(progression);
    records.characterProgressions.data.a.seasonalArtifact.tiers.pop();
    const { payload, report } = await inventory(records);
    expect(payload.characters[0].artifactProgress).toBeUndefined();
    expect(payload.characters[1].artifactProgress?.active.perkHashes).toEqual([
      first[1].hash,
    ]);
    expect(payload.partial).toBe(false);
    expect(report.get(other)?.group).toBe("Review");
  });
  it.each([
    { profileProgression: undefined },
    { profileProgression: { ...account, disabled: true } },
    {
      characterProgressions: {
        ...progression.characterProgressions,
        disabled: true,
      },
    },
    { characterProgressions: { data: { unknown: progress(first[1].hash) } } },
    {
      profileProgression: {
        data: { seasonalArtifact: { artifactHash: 42, pointsAcquired: 3 } },
      },
    },
    {
      profileProgression: {
        data: {
          seasonalArtifact: {
            artifactHash: artifact.hash,
            pointsAcquired: 2147483648,
          },
        },
      },
    },
    {
      characterProgressions: { data: { a: progress(first[3].hash), b: null } },
    },
  ])(
    "withholds unverified progress without affecting inventory or vault coverage %#",
    async (override) => {
      const { payload, report } = await inventory({
        ...progression,
        ...override,
      });
      expect(
        payload.characters.every((c) => c.artifactProgress === undefined),
      ).toBe(true);
      expect(payload.partial).toBe(false);
      expect(report.get(saved)?.group).toBe("Protected");
      expect(report.get(other)?.group).toBe("Review");
    },
  );
  it.each([
    { stale: true, version: abilityCatalog.version },
    { stale: false, version: "other" },
  ])("requires current, compatible definitions %#", async (manifest) => {
    vi.mocked(readWorld).mockResolvedValueOnce({
      ...manifest,
      definitions: { inventoryItems: {} },
    });
    const { payload } = await inventory(progression);
    expect(
      payload.characters.every((c) => c.artifactProgress === undefined),
    ).toBe(true);
  });
});
