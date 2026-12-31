import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BungieApiError } from "@/lib/bungie/client";
import { readWorld } from "@/lib/bungie/world";
import type { DestinyInventoryApiPayload } from "@/lib/destiny/inventory";
import {
  inventoryHeaders,
  pageHeader,
  pageAccept,
  independentPageAccept,
  reconcileInventory,
  type InventorySync,
} from "@/lib/destiny/reconcile-inventory";
import { inventoryAccept } from "@/lib/destiny/inventory-wire";
import { reviewVault } from "@/lib/destiny/vault-clean";
import { abilityCatalog } from "@/lib/planner/abilities/catalog";
import { SESSION_COOKIE_NAME } from "@/lib/session/cookies";
import { sealSession, unsealSession } from "@/lib/session/session";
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
    instances: {
      data: {
        [saved]: { primaryStat: { value: 400 } },
        [other]: { primaryStat: { value: 400 } },
      },
    },
    sockets: {
      data: { [saved]: { sockets: [{}] }, [other]: { sockets: [{}] } },
    },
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
          sockets: { socketEntries: [{}] },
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

async function inventory(
  overrides: Record<string, unknown> = {},
  accept = "application/json",
  previous?: InventorySync,
) {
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
  request.headers.set("Accept", accept);
  if (previous) {
    const headers = inventoryHeaders(previous);
    request.headers.set(pageHeader, headers[pageHeader]!);
  }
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
      "ItemSockets",
      "ItemReusablePlugs",
      "ItemStats",
      "ItemPlugObjectives",
      "CharacterRenderData",
      "ProfileProgression",
      "CharacterProgressions",
      "CharacterEquipment",
      "CharacterLoadouts",
    ]),
  );
  expect(response.status).toBe(200);
  expect(components).not.toContain("ItemPlugStates");
  expect(components).not.toContain("ItemPerks");
  expect(response.headers.get("content-type")).toBe(
    accept === pageAccept || accept === independentPageAccept
      ? accept
      : accept === inventoryAccept
        ? inventoryAccept
        : "application/json",
  );
  expect(response.headers.get("vary")).toContain("Accept");
  const timings = response.headers.get("server-timing")!.split(", ");
  expect(timings.map((field) => field.split(";")[0])).toEqual([
    "session",
    "profile",
    "definition_request",
    "world",
    "normalize",
    "serialize",
  ]);
  for (const field of timings) expect(field).toMatch(/^[a-z_]+;dur=\d+\.\d$/);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const json = await response.json();
  expect("plugTable" in json).toBe(
    accept === inventoryAccept ||
      accept === pageAccept ||
      accept === independentPageAccept,
  );
  if (accept === pageAccept || accept === independentPageAccept) {
    expect(response.headers.get("vary")).toContain(pageHeader);
    expect(JSON.stringify(network.mock.calls[0])).not.toContain(pageHeader);
  }
  const sync = reconcileInventory(json, previous);
  const payload = sync.data as DestinyInventoryApiPayload;
  const report = reviewVault(
    payload.items,
    { [saved]: ["slop"], [other]: ["slop"] },
    new Map(payload.loadoutItems?.map((id) => [id, ["In-game loadout"]])),
    !!payload.partial || !payload.loadoutItems,
  );
  return { payload, report, sync, pages: json.pages };
}

it("counts missing gameplay definitions once and skips unneeded shader options", async () => {
  vi.mocked(readWorld).mockImplementationOnce(async (_, hashes, additional) => {
    expect(hashes).toEqual([2001, 100, 101]);
    const inventoryItems = {
      2001: { itemType: 3, inventory: { bucketTypeHash: 1498876634 } },
      100: { plug: { plugCategoryIdentifier: "shader" } },
      101: { plug: { plugCategoryIdentifier: "weapon_perks" } },
    };
    expect(additional?.(inventoryItems)).toEqual([103]);
    return { definitions: { inventoryItems }, stale: false, version: "test" };
  });
  const { payload } = await inventory({
    itemComponents: {
      ...profile.itemComponents,
      sockets: {
        data: { [saved]: { sockets: [{ plugHash: 100 }, { plugHash: 101 }] } },
      },
      reusablePlugs: {
        data: {
          [saved]: {
            plugs: {
              0: [{ plugItemHash: 102 }],
              1: [
                { plugItemHash: 103 },
                { plugItemHash: 103 },
                { plugItemHash: 100 },
              ],
            },
          },
        },
      },
    },
  });
  expect(payload.manifestDefinitionCount).toBe(3);
  expect(payload.manifestMissingDefinitionCount).toBe(1);
  expect(readWorld).toHaveBeenCalledOnce();
});

it("keeps both representations compatible, including protection on a partial refresh", async () => {
  const fields = {
    characterInventories: { data: { a: empty } },
    itemComponents: {
      ...profile.itemComponents,
      sockets: {
        data: { [saved]: { sockets: [{ plugHash: 444, isVisible: true }] } },
      },
    },
  };
  const legacy = await inventory(fields, "*/*");
  const compact = await inventory(fields, inventoryAccept);
  expect(compact.payload.partial).toBe(true);
  expect({ ...compact.payload, fetchedAt: legacy.payload.fetchedAt }).toEqual(
    legacy.payload,
  );
  expect(compact.report).toEqual(legacy.report);
  expect(JSON.stringify(compact.payload)).not.toContain("fixture-access");
});

describe("inventory refresh and account selection", () => {
  const current = { membershipType: 3, membershipId: saved };
  const next = { membershipType: 1, membershipId: other };
  const network = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", network);
  });
  async function load(account = next.membershipId, refresh = false) {
    const now = new Date().toISOString();
    const cookie = await sealSession({
      id: "switch",
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      accessExpiresAt: refresh ? 1 : Date.now() + 600000,
      accessToken: "fixture-initial",
      refreshToken: "fixture-refresh",
      membershipId: "1",
      memberships: [current, next],
      destinyMembership: current,
    });
    const request = new NextRequest(
      "https://example.test/api/destiny/inventory?membership=" + account,
    );
    request.cookies.set(SESSION_COOKIE_NAME, cookie);
    const response = await GET(request);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const text = await response.text();
    expect(text).not.toMatch(/fixture-|accessToken|refreshToken|memberships/);
    const issued = response.cookies.get(SESSION_COOKIE_NAME);
    if (issued) expect(issued.httpOnly).toBe(true);
    return {
      status: response.status,
      retry: response.headers.get("retry-after"),
      payload: JSON.parse(text),
      updated: issued ? await unsealSession(issued.value) : null,
    };
  }
  function rotate() {
    network.mockResolvedValueOnce(
      Response.json({
        access_token: "fixture-renewed",
        refresh_token: "fixture-rotated",
        expires_in: 3600,
        refresh_expires_in: 86400,
        membership_id: "1",
      }),
    );
  }
  it("rejects an unlinked membership before spending a refresh token", async () => {
    expect((await load("999", true)).status).toBe(409);
    expect(network).not.toHaveBeenCalled();
  });
  it("selects the requested membership only on a successful read", async () => {
    network.mockResolvedValueOnce(
      Response.json({ ErrorCode: 1, Response: profile }),
    );
    const result = await load();
    expect(result.status).toBe(200);
    expect(result.payload.membershipId).toBe(next.membershipId);
    expect(result.updated?.destinyMembership).toEqual(next);
    expect(network.mock.calls[0][0]).toContain(
      "/Destiny2/1/Profile/" + next.membershipId + "/",
    );
    expect(network.mock.calls[0][1].method).toBe("GET");
  });
  it("saves rotated credentials without switching accounts if the profile read fails", async () => {
    rotate();
    network.mockResolvedValueOnce(
      Response.json({ Message: "fixture-private" }, { status: 503 }),
    );
    const result = await load(next.membershipId, true);
    expect(result.status).toBe(502);
    expect(result.updated?.destinyMembership).toEqual(current);
    expect(result.updated?.refreshToken === "fixture-rotated").toBe(true);
    expect(result.updated?.accessToken === "fixture-renewed").toBe(true);
    expect(network).toHaveBeenCalledTimes(2);
    expect(readWorld).not.toHaveBeenCalled();
  });
  it("keeps a usable partial sync and a successful account change through renewal", async () => {
    rotate();
    network.mockResolvedValueOnce(
      Response.json({
        ErrorCode: 1,
        Response: { ...profile, characterInventories: { data: { a: empty } } },
      }),
    );
    const result = await load(next.membershipId, true);
    expect(result.status).toBe(200);
    expect(result.payload.partial).toBe(true);
    expect(result.payload.membershipId).toBe(next.membershipId);
    expect(result.updated?.destinyMembership).toEqual(next);
    expect(result.updated?.refreshToken === "fixture-rotated").toBe(true);
    expect(network).toHaveBeenCalledTimes(2);
  });
  it("does not rewrite the cookie on an ordinary same-account sync", async () => {
    network.mockResolvedValueOnce(
      Response.json({ ErrorCode: 1, Response: profile }),
    );
    const result = await load(current.membershipId);
    expect(result.status).toBe(200);
    expect(result.updated).toBeNull();
  });
  it("retains the current account when the public manifest is unavailable", async () => {
    network.mockResolvedValueOnce(
      Response.json({ ErrorCode: 1, Response: profile }),
    );
    vi.mocked(readWorld).mockRejectedValueOnce(
      new BungieApiError("fixture-private", 403, 2101),
    );
    const result = await load();
    expect(result.status).toBe(502);
    expect(result.updated).toBeNull();
  });
  it.each([
    [{ characters: { ...profile.characters, disabled: true } }, 403],
    [{ characterEquipment: { ...both, disabled: true } }, 403],
    [{ characters: { data: {} } }, 409],
    [{ characters: { data: { a: { characterId: "b" } } } }, 502],
  ] as const)(
    "refuses an unusable roster or disabled equipment before changing accounts %#",
    async (fields, expected) => {
      network.mockResolvedValueOnce(
        Response.json({ ErrorCode: 1, Response: { ...profile, ...fields } }),
      );
      const result = await load();
      expect(result.status).toBe(expected);
      expect(result.updated).toBeNull();
      expect(readWorld).not.toHaveBeenCalled();
    },
  );
  it.each([
    [200, 2115, 1, 401, null],
    [200, 2108, 1, 403, null],
    [401, 1, 0, 401, null],
    [403, 2101, 0, 502, null],
    [200, 51, 0, 429, "30"],
    [429, 1, 49, 429, "49"],
  ] as const)(
    "handles profile HTTP %i, platform code %i and delay %i without switching accounts",
    async (status, ErrorCode, ThrottleSeconds, expected, wait) => {
      network.mockResolvedValueOnce(
        Response.json(
          { ErrorCode, ThrottleSeconds, Message: "fixture-private" },
          { status },
        ),
      );
      const result = await load();
      expect(result.status).toBe(expected);
      expect(result.retry).toBe(wait);
      expect(result.updated).toBeNull();
      expect(network).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    [400, 401, null],
    [429, 429, "47"],
    [503, 502, null],
  ] as const)(
    "classifies HTTP %i during refresh before requesting a profile",
    async (status, expected, wait) => {
      network.mockResolvedValueOnce(
        Response.json(
          { error: "fixture-private" },
          { status, headers: wait ? { "Retry-After": wait } : {} },
        ),
      );
      const result = await load(next.membershipId, true);
      expect(result.status).toBe(expected);
      expect(result.retry).toBe(wait);
      expect(result.updated).toBeNull();
      expect(network).toHaveBeenCalledTimes(1);
    },
  );
  it("treats a refresh timeout as a retryable failure", async () => {
    network.mockRejectedValueOnce(
      new DOMException("fixture-private", "TimeoutError"),
    );
    expect((await load(next.membershipId, true)).status).toBe(502);
    expect(network).toHaveBeenCalledTimes(1);
  });
});

describe("Inventory coverage for Vault Clean", () => {
  it("keeps loadout protection but withholds cleanup advice for a copy without Power", async () => {
    const { payload, report } = await inventory({
      itemComponents: {
        ...profile.itemComponents,
        instances: { data: { [saved]: {}, [other]: {} } },
      },
    });
    expect(payload.partial).toBe(false);
    expect(payload.items.map((i) => i.power)).toEqual([null, null]);
    expect(report.get(saved)?.group).toBe("Protected");
    expect(report.get(other)?.group).toBe("Verify");
  });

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

  it.each([
    [
      "missing Vault definition",
      {
        profileInventory: {
          data: {
            items: [
              ...profile.profileInventory.data.items,
              { itemHash: 903, itemInstanceId: "103", bucketHash: 138197802 },
            ],
          },
        },
      },
    ],
    [
      "unresolved equipped helmet",
      {
        characterEquipment: {
          data: {
            a: {
              items: [
                {
                  itemHash: 904,
                  itemInstanceId: "104",
                  bucketHash: 3448274439,
                },
              ],
            },
            b: empty,
          },
        },
      },
    ],
    [
      "conflicting gear sightings",
      {
        characterEquipment: {
          data: {
            a: { items: [profile.profileInventory.data.items[0]] },
            b: empty,
          },
        },
      },
    ],
  ])("invalidates page reuse and duplicate advice for %s", async (_, patch) => {
    const initial = await inventory({}, pageAccept);
    const { payload, report, pages, sync } = await inventory(
      patch,
      pageAccept,
      initial.sync,
    );
    expect(payload.partial).toBe(true);
    expect(pages.every(Array.isArray)).toBe(true);
    expect(sync.keys).toEqual([]);
    expect(report.get(other)?.group).toBe("Verify");
    expect(report.get(saved)?.group).toBe("Protected");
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
      "disabled sockets with retained data",
      {
        itemComponents: {
          ...profile.itemComponents,
          sockets: { ...profile.itemComponents.sockets, disabled: true },
        },
      },
    ],
    [
      "socket map missing a weapon with manifest sockets",
      {
        itemComponents: {
          ...profile.itemComponents,
          sockets: { data: { [saved]: { sockets: [{}] } } },
        },
      },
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

it.each([pageAccept, independentPageAccept])(
  "refreshes loadout protections without resending unchanged gear for %s",
  async (accept) => {
    const first = await inventory({}, accept);
    expect(first.sync.keys).toHaveLength(1);
    const next = await inventory(
      { characterLoadouts: undefined },
      accept,
      first.sync,
    );
    expect(next.pages).toEqual([null]);
    expect(next.payload.items).toBe(first.payload.items);
    expect(first.payload.characters[0].gameLoadouts?.[0].gear).toEqual([saved]);
    expect(next.payload.characters[0].gameLoadouts).toBeUndefined();
    expect(next.payload.loadoutItems).toBeNull();
    expect(next.payload).not.toBe(first.payload);
    const incomplete = await inventory(
      { characterInventories: { data: { a: empty } } },
      accept,
      next.sync,
    );
    expect(incomplete.payload.partial).toBe(true);
    expect(incomplete.pages[0]).not.toBeNull();
    expect(incomplete.sync.keys).toEqual([]);
  },
);

it("prefers equipped artifact sockets over unrelated legacy unlocks, never borrowing another Guardian's choices", async () => {
  const { socketLayout } = await import(
    "@/lib/planner/abilities/socket-artifacts"
  );
  const tablet = socketLayout(3821685388)!;
  const hashes = tablet.tiers.flatMap((t, g) =>
    t.perks.slice(0, g === 1 ? 3 : 2).map((p) => p.hash),
  );
  const sockets = [...hashes, 3967741860].map((plugHash) => ({
    plugHash,
    isVisible: true,
    isEnabled: true,
  }));
  const overrides = {
    ...progression,
    characterEquipment: {
      data: {
        a: {
          items: [
            {
              itemHash: tablet.hash,
              itemInstanceId: "102",
              bucketHash: 1506418338,
            },
          ],
        },
        b: empty,
      },
    },
    itemComponents: {
      ...profile.itemComponents,
      sockets: {
        data: { ...profile.itemComponents.sockets.data, 102: { sockets } },
      },
    },
  };
  const { payload } = await inventory(overrides);
  expect(payload.characters[0].artifactProgress).toMatchObject({
    artifactPoints: 7,
    active: { artifactHash: tablet.hash, perkHashes: hashes },
  });
  expect(payload.characters[1].artifactProgress?.active.artifactHash).toBe(
    artifact.hash,
  );
  const initial = await inventory(overrides, pageAccept);
  expect(initial.payload.partial).toBe(false);
  expect(
    initial.payload.characters[0].artifactProgress?.active.perkHashes,
  ).toEqual(hashes);
  // The new socket can be the only difference, with unchanged gun pages.
  sockets[0].plugHash = 1235188590;
  const updated = await inventory(overrides, pageAccept, initial.sync);
  expect(
    updated.payload.characters[0].artifactProgress?.active.perkHashes,
  ).toEqual(hashes.slice(1));
  expect(updated.payload.characters[0].artifactProgress?.artifactPoints).toBe(
    7,
  );
  sockets[0].isEnabled = false;
  sockets[0].plugHash = hashes[0];
  const unknown = await inventory(overrides, pageAccept, updated.sync);
  expect(unknown.payload.characters[0].artifactProgress).toBeUndefined();
});
