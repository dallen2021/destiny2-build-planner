import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, it, vi, expect } from "vitest";
import { BungieApiError } from "@/lib/bungie/client";
import { currentWorld } from "@/lib/bungie/world";
import { armorHashes } from "@/lib/planner/gear";
import { SESSION_COOKIE_NAME } from "@/lib/session/cookies";
import { sealSession } from "@/lib/session/session";
import { POST } from "./route";
vi.mock("@/lib/bungie/world", () => ({ currentWorld: vi.fn() }));

const nodeHash = 2765771634,
  itemHash = 3960926756,
  collectibleHash = 3100000031;
const characterId = "6917529450000000001",
  manifestVersion = "fixture";
const scope = { characterId, manifestVersion };
const roster = {
  characters: { data: { [characterId]: { characterId, classType: 1 } } },
};
const stats = Object.fromEntries(
  armorHashes.map((statHash, i) => [statHash, { statHash, value: i * 3 }]),
);
const detail = {
  collectibles: { data: { collectibles: { [collectibleHash]: { state: 0 } } } },
  collectibleItemComponents: { stats: { data: { [itemHash]: { stats } } } },
  privateProfile: "fixture-private",
};
const network = vi.fn();
let db: DatabaseSync;
function record(table: string, hash: number, data: object) {
  db.prepare(
    "INSERT INTO Destiny" + table + "Definition(id,json) VALUES (?,?)",
  ).run(hash | 0, JSON.stringify({ hash, ...data }));
}
function respond(data: unknown, status = 200) {
  network.mockResolvedValueOnce(
    Response.json(
      { ErrorCode: 1, Response: data, Message: "fixture-private" },
      { status },
    ),
  );
}
beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  vi.stubEnv("BUNGIE_CLIENT_ID", "dummy");
  vi.stubEnv("BUNGIE_CLIENT_SECRET", "dummy");
  vi.stubEnv("BUNGIE_API_KEY", "dummy");
  vi.stubGlobal("fetch", network);
  db = new DatabaseSync(":memory:");
  for (const table of ["PresentationNode", "Collectible", "InventoryItem"])
    db.exec(
      "CREATE TABLE Destiny" +
        table +
        "Definition (id INTEGER PRIMARY KEY, json TEXT)",
    );
  record("PresentationNode", 2, { displayProperties: { name: "Armor" } });
  record("PresentationNode", nodeHash, {
    displayProperties: { name: "Hunter" },
    parentNodeHashes: [2],
    children: {
      collectibles: Array.from({ length: 5 }, (_, i) => ({
        collectibleHash: collectibleHash + i,
      })),
    },
  });
  for (let i = 0; i < 5; i++) {
    record("Collectible", collectibleHash + i, {
      scope: 1,
      itemHash: itemHash + i,
      acquisitionInfo: {
        acquireMaterialRequirementHash: i === 2 ? undefined : 1,
        runOnlyAcquisitionRewardSite: false,
      },
    });
    record("InventoryItem", itemHash + i, {
      itemType: 2,
      equippable: true,
      classType: i === 1 ? 2 : 1,
      blacklisted: i === 4,
      inventory: { bucketTypeHash: 3448274439, tierTypeName: "Exotic" },
      equippingBlock: { equipmentSlotTypeHash: 3448274439 },
      displayProperties: { name: "Celestial Nighthawk" },
      collectibleHash: i === 3 ? 123 : collectibleHash + i,
    });
  }
  vi.mocked(currentWorld).mockResolvedValue(db);
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
async function request(
  body: unknown = { ...scope, nodeHash },
  signedIn = true,
  needsRefresh = false,
) {
  const req = new NextRequest("https://example.test/api/destiny/collections", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (signedIn) {
    const now = new Date().toISOString();
    req.cookies.set(
      SESSION_COOKIE_NAME,
      await sealSession({
        id: "test",
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(Date.now() + 360000).toISOString(),
        accessExpiresAt: needsRefresh ? Date.now() - 1000 : undefined,
        accessToken: "fixture-access",
        refreshToken: "fixture-refresh",
        membershipId: "1",
        destinyMembership: { membershipType: 3, membershipId: "42" },
      }),
    );
  }
  const res = await POST(req);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  const text = await res.text();
  expect(text).not.toMatch(/fixture-private|fixture-access|fixture-refresh/);
  const retryAfter = res.headers.get("Retry-After");
  return {
    status: res.status,
    data: JSON.parse(text),
    ...(retryAfter && { retryAfter }),
  };
}
it("lists only groups with direct, class-compatible, reacquirable armor definitions", async () => {
  respond(roster);
  expect(await request(scope)).toEqual({
    status: 200,
    data: {
      ...scope,
      classType: 1,
      groups: [{ nodeHash, name: "Armor / Hunter", exotics: 1, count: 1 }],
    },
  });
  expect(network).toHaveBeenCalledTimes(1);
  expect(network.mock.calls[0][0]).toContain(
    "/Destiny2/3/Profile/42/?components=Characters",
  );
});
it("reads one node using GET and distinguishes item hash stats from collectible hash state", async () => {
  respond(roster);
  respond(detail);
  const { status, data } = await request();
  expect(status).toBe(200);
  expect(data.collections).toEqual({
    ...scope,
    classType: 1,
    rolls: [
      {
        itemHash,
        collectibleHash,
        classType: 1,
        slotName: "Helmet",
        rarity: "Exotic",
        icon: null,
        name: "Celestial Nighthawk",
        stats: [0, 3, 6, 9, 12, 15],
      },
    ],
  });
  expect(network).toHaveBeenCalledTimes(2);
  expect(network.mock.calls.map(([, opts]) => opts.method)).toEqual([
    "GET",
    "GET",
  ]);
  const url = new URL(network.mock.calls[1][0]);
  expect(url.pathname).toBe(
    "/Platform/Destiny2/3/Profile/42/Character/" +
      characterId +
      "/Collectibles/" +
      nodeHash +
      "/",
  );
  expect(url.searchParams.get("components")).toBe("Collectibles,ItemStats");
});
it.each([1, 2, 4, 8, 16, 32, 64, 72, 128])(
  "excludes restricted or unknown collectible flags %i",
  async (state) => {
    respond(roster);
    respond({
      ...detail,
      collectibles: {
        data: { collectibles: { [collectibleHash]: { state } } },
      },
    });
    const { data } = await request();
    expect(data.collections.rolls).toEqual([]);
    expect(data.skipped.restricted).toBe(1);
  },
);
it("withholds unverified readings and handles disabled components", async () => {
  for (const fields of [
    { collectibles: { ...detail.collectibles, disabled: true } },
    {
      collectibleItemComponents: {
        stats: { ...detail.collectibleItemComponents.stats, disabled: true },
      },
    },
    {
      collectibleItemComponents: {
        stats: { data: { [collectibleHash]: { stats } } },
      },
    },
    ...[
      undefined,
      { statHash: 9, value: 1 },
      { value: -3 },
      { value: 3.5 },
    ].map((first) => ({
      collectibleItemComponents: {
        stats: {
          data: {
            [itemHash]: { stats: { ...stats, [armorHashes[0]]: first } },
          },
        },
      },
    })),
  ]) {
    respond(roster);
    respond({ ...detail, ...fields });
    const { data } = await request();
    expect(data.collections.rolls).toEqual([]);
    expect(data.skipped.unknown + data.skipped.missingStats).toBe(1);
  }
});
it("rejects arbitrary account, path and purchase parameters before any Bungie request", async () => {
  expect((await request(scope, false)).status).toBe(401);
  for (const extra of [
    { membershipId: "1" },
    { characterId: "../other" },
    { classType: 0 },
    { nodeHash: 2 ** 32 },
    { purchase: true },
  ]) {
    expect((await request({ ...scope, ...extra })).status).toBe(400);
  }
  expect(network).not.toHaveBeenCalled();
});
it("rejects a foreign Guardian, disabled roster, unsupported node or stale index", async () => {
  respond({ characters: { data: {} } });
  expect((await request()).status).toBe(409);
  respond({ characters: { ...roster.characters, disabled: true } });
  expect((await request()).status).toBe(409);
  respond(roster);
  expect((await request({ ...scope, nodeHash: 3 })).status).toBe(400);
  vi.mocked(currentWorld).mockResolvedValueOnce(null);
  respond(roster);
  expect((await request()).status).toBe(409);
  expect(network).toHaveBeenCalledTimes(4);
});
it.each([401, 403, 429, 502])(
  "reports upstream %i without leaking account details",
  async (status) => {
    respond(roster);
    respond({}, status);
    expect((await request()).status).toBe(status);
  },
);
it.each([
  [99, 401],
  [2111, 401],
  [2115, 401],
  [2120, 401],
  [2108, 403],
  [51, 429],
  [1672, 429],
  [5, 502],
])(
  "classifies Bungie code %i on both authenticated reads",
  async (code, expected) => {
    for (const node of [false, true]) {
      if (node) respond(roster);
      network.mockResolvedValueOnce(
        Response.json({
          ErrorCode: code,
          Message: "fixture-private",
          ThrottleSeconds: expected === 401 || expected === 403 ? 2 : 0,
        }),
      );
      const result = await request();
      expect(result.status).toBe(expected);
      if (expected === 429) expect(result.retryAfter).toBe("30");
      else expect(result.retryAfter).toBeUndefined();
    }
    expect(network).toHaveBeenCalledTimes(3);
  },
);
it("honors the longer throttle time even with a successful HTTP status", async () => {
  network.mockResolvedValueOnce(
    Response.json(
      { ErrorCode: 36, ThrottleSeconds: 52, Message: "fixture-private" },
      { headers: { "Retry-After": "12" } },
    ),
  );
  expect(await request()).toMatchObject({ status: 429, retryAfter: "52" });
  expect(network).toHaveBeenCalledTimes(1);
});
it.each([
  [400, 401, undefined],
  [429, 429, "41"],
  [503, 502, undefined],
])(
  "handles HTTP %i during token refresh before either read",
  async (status, expected, retryAfter) => {
    network.mockResolvedValueOnce(
      Response.json(
        { error: "fixture-private" },
        {
          status,
          headers: retryAfter ? { "Retry-After": retryAfter } : {},
        },
      ),
    );
    const result = await request(scope, true, true);
    expect(result.status).toBe(expected);
    expect(result.retryAfter).toBe(retryAfter);
    expect(network).toHaveBeenCalledTimes(1);
    expect(currentWorld).not.toHaveBeenCalled();
  },
);
it("keeps a network failure during refresh retryable", async () => {
  network.mockRejectedValueOnce(new TypeError("fixture-private"));
  expect((await request(scope, true, true)).status).toBe(502);
  expect(network).toHaveBeenCalledTimes(1);
});
it("does not ask the player to reconnect for an invalid application key", async () => {
  network.mockResolvedValueOnce(
    Response.json(
      { ErrorCode: 2101, Message: "fixture-private" },
      { status: 403 },
    ),
  );
  expect((await request()).status).toBe(502);
  expect(network).toHaveBeenCalledTimes(1);
});
it("does not ask the player to reconnect for a public manifest failure", async () => {
  respond(roster);
  vi.mocked(currentWorld).mockRejectedValueOnce(
    new BungieApiError("fixture-private", 403, 2101),
  );
  expect((await request()).status).toBe(502);
  expect(network).toHaveBeenCalledTimes(1);
});
