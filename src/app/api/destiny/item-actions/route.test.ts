import { NextRequest, type NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameActionsEnabled, getBungieConfig } from "@/lib/bungie/config";
import { readWorld } from "@/lib/bungie/world";
import { SESSION_COOKIE_NAME } from "@/lib/session/cookies";
import { freshSession } from "@/lib/session/refresh";
import {
  sealSession,
  unsealSession,
  type StoredSession,
} from "@/lib/session/session";
import { GET } from "../inventory/route";
import { POST } from "./route";

vi.mock("@/lib/bungie/config", async (importOriginal) => {
  const config = await importOriginal<typeof import("@/lib/bungie/config")>();
  return { ...config, gameActionsEnabled: vi.fn(config.gameActionsEnabled) };
});
vi.mock("@/lib/bungie/world", () => ({ readWorld: vi.fn() }));

const host = "https://planner.test";
const network = vi.fn<typeof fetch>();
const primary = { membershipId: "4611686018427387904", membershipType: 3 };
const other = { membershipId: "4611686018427387905", membershipType: 1 };
const itemId = "6917529450000000000";
const second = "6917529450000000001";
const characterId = "2305843009213693952";
const base = { characterId, membershipId: primary.membershipId };
const equip = { ...base, action: "equip", itemId };
const transfer = {
  ...equip,
  action: "transfer-to-vault",
  itemReferenceHash: 4000000000,
};
const bulk = { ...base, action: "equip-set", itemIds: [itemId, second] };
const success = (ResponseBody: unknown = 1) =>
  Response.json({ ErrorCode: 1, Response: ResponseBody });
const refreshed = () =>
  Response.json({
    access_token: "fixture-new-access",
    refresh_token: "fixture-new-refresh",
    expires_in: 3600,
    refresh_expires_in: 86400,
  });
function session(overrides: Partial<StoredSession> = {}): StoredSession {
  const now = new Date().toISOString();
  return {
    id: "one-sign-in",
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    accessToken: "fixture-access",
    refreshToken: "fixture-refresh",
    accessExpiresAt: Date.now() + 3600000,
    membershipId: "42",
    destinyMembership: primary,
    memberships: [primary, other],
    scopes: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubEnv("BUNGIE_API_KEY", "fixture-api-key");
  vi.stubEnv("BUNGIE_CLIENT_SECRET", "fixture-client-secret");
  vi.stubEnv("BUNGIE_CLIENT_ID", "fixture-client-id");
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  vi.stubEnv("ENABLE_GAME_ACTIONS", "false");
  // Exercise the enabled code only through a mock, behind a stubbed fetch.
  vi.stubGlobal("fetch", network);
  vi.mocked(gameActionsEnabled).mockReturnValue(true);
  vi.mocked(readWorld).mockResolvedValue({
    stale: false,
    version: "test",
    definitions: { inventoryItems: {} },
  });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function post(
  body: unknown = equip,
  stored: StoredSession | null = session(),
  origin = host,
  contentType = "application/json",
) {
  const req = new NextRequest(host + "/api/destiny/item-actions", {
    method: "POST",
    headers: { "content-type": contentType, ...(origin ? { origin } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  if (stored) req.cookies.set(SESSION_COOKIE_NAME, await sealSession(stored));
  const response = await POST(req);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const reply = await response.json();
  expect(JSON.stringify(reply)).not.toMatch(
    /fixture-|raw upstream|stack trace|membershipType|accessToken/,
  );
  return { response, reply };
}

async function updated(response: NextResponse) {
  const cookie = response.cookies.get(SESSION_COOKIE_NAME);
  expect(cookie?.httpOnly).toBe(true);
  const stored = await unsealSession(cookie!.value);
  expect(stored).not.toBeNull();
  return stored!;
}
async function inventory(stored: StoredSession, timestamp?: unknown) {
  network.mockResolvedValueOnce(
    success({
      responseMintedTimestamp: timestamp,
      characters: { data: { [characterId]: { characterId, classType: 0 } } },
      characterEquipment: { data: { [characterId]: { items: [] } } },
    }),
  );
  const req = new NextRequest(host + "/api/destiny/inventory");
  req.cookies.set(SESSION_COOKIE_NAME, await sealSession(stored));
  const response = await GET(req);
  expect(response.status).toBe(200);
  const payload = await response.json();
  expect(payload).not.toHaveProperty("requiresMoveEquipReauth");
  expect(JSON.stringify(payload)).not.toContain("fixture-");
  return payload;
}

describe("account and request boundary", () => {
  it("keeps writes off by default, including with a stale rejection", async () => {
    vi.mocked(gameActionsEnabled).mockReset();
    for (const value of [undefined, "false", "TRUE", "1"]) {
      vi.stubEnv("ENABLE_GAME_ACTIONS", value);
      const { reply, response } = await post();
      expect(reply).toMatchObject({ ok: false, code: "off" });
      expect(response.status).toBe(403);
    }
    expect(network).not.toHaveBeenCalled();
    expect(await inventory(session({ itemActionsReauth: true }))).toMatchObject(
      { itemActions: "off", mintedAt: null },
    );
  });
  it("requires the exact origin, a session and JSON", async () => {
    for (const origin of ["", "https://other.test", "null"])
      expect((await post(equip, session(), origin)).response.status).toBe(403);
    expect((await post(equip, null)).response.status).toBe(401);
    expect(
      (await post(equip, session(), host, "text/plain")).response.status,
    ).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });
  it("rejects a different linked account, Bungie.net ID or missing selection before token refresh", async () => {
    for (const membershipId of [other.membershipId, "42"]) {
      const { reply, response } = await post(
        { ...equip, membershipId },
        session({ accessExpiresAt: 1 }),
      );
      expect(response.status).toBe(409);
      expect(reply).toMatchObject({ ok: false, code: "account" });
    }
    expect(
      (await post(equip, session({ destinyMembership: undefined }))).response
        .status,
    ).toBe(409);
    expect(network).not.toHaveBeenCalled();
  });
  it("rejects malformed or ambiguous instructions before any outgoing request", async () => {
    for (const body of [
      "{",
      null,
      [],
      { ...equip, action: "delete" },
      { ...equip, membershipType: 1 },
      { ...equip, membershipId: undefined },
      { ...equip, itemId: 123 },
      { ...equip, itemId: "0" },
      { ...equip, itemId: "9223372036854775808" },
      { ...equip, characterId: "sample" },
      { ...equip, action: "set-lock" },
      { ...equip, action: "set-lock", locked: "false" },
      { ...equip, action: "pull-postmaster" },
      { ...transfer, itemReferenceHash: 2 ** 32 },
      { ...transfer, itemReferenceHash: -1 },
      { ...transfer, itemReferenceHash: 0.5 },
      { ...transfer, stackSize: 0 },
      { ...transfer, stackSize: 1.1 },
      { ...transfer, stackSize: 2 ** 31 },
      { ...bulk, itemIds: [] },
      { ...bulk, itemIds: [itemId, itemId] },
      { ...bulk, itemIds: [second, 12] },
    ]) {
      const { reply, response } = await post(
        body,
        session({ accessExpiresAt: 1 }),
      );
      expect(response.status).toBe(400);
      expect(reply).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(network).not.toHaveBeenCalled();
  });
  it("uses exact IDs and only the session platform with absent scope metadata", async () => {
    const identity = {
      characterId,
      itemId,
      membershipType: primary.membershipType,
    };
    const move = {
      ...identity,
      itemReferenceHash: transfer.itemReferenceHash,
      stackSize: 1,
    };
    for (const [step, path, body] of [
      [equip, "EquipItem", identity],
      [
        { ...equip, action: "set-lock", locked: false },
        "SetLockState",
        { ...identity, state: false },
      ],
      [transfer, "TransferItem", { ...move, transferToVault: true }],
      [
        { ...transfer, action: "transfer-to-character" },
        "TransferItem",
        { ...move, transferToVault: false },
      ],
      [{ ...transfer, action: "pull-postmaster" }, "PullFromPostmaster", move],
    ] as const) {
      network.mockResolvedValueOnce(success());
      const { reply } = await post(step, session({ scopes: undefined }));
      expect(reply).toEqual({ ok: true });
      const [url, options] = network.mock.calls.at(-1)!;
      expect(url).toBe(
        "https://www.bungie.net/Platform/Destiny2/Actions/Items/" + path + "/",
      );
      expect(options).toMatchObject({
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: expect.anything(),
      });
      expect(JSON.parse(String(options?.body))).toEqual(body);
    }
    expect(network).toHaveBeenCalledTimes(5);
  });
});

describe("permission, freshness and token rotation", () => {
  it("reports the actual mint time or null, independent of local fetch time", async () => {
    const mintedAt = "2026-05-05T15:00:00.1234567+00:00";
    expect(await inventory(session(), mintedAt)).toMatchObject({
      itemActions: "ready",
      mintedAt,
    });
    for (const value of [undefined, "yesterday", "2026-03-02", 123])
      expect((await inventory(session(), value)).mintedAt).toBeNull();
  });
  it("refreshes before a write and carries both rotation and a scope denial to inventory until sign-in", async () => {
    network
      .mockResolvedValueOnce(refreshed())
      .mockResolvedValueOnce(
        Response.json({ ErrorCode: 2108, Message: "raw upstream" }),
      );
    const { response, reply } = await post(
      equip,
      session({ accessExpiresAt: Date.now() + 5000 }),
    );
    expect(reply).toMatchObject({ ok: false, code: "reauth" });
    expect(network.mock.calls[0][0]).toMatch(/OAuth\/token\/$/);
    expect(network.mock.calls[1][1]?.headers).toMatchObject({
      Authorization: "Bearer fixture-new-access",
    });
    const denied = await updated(response);
    expect(denied).toMatchObject({
      accessToken: "fixture-new-access",
      refreshToken: "fixture-new-refresh",
      itemActionsReauth: true,
    });
    expect((await post(equip, denied)).reply.code).toBe("reauth");
    expect(network).toHaveBeenCalledTimes(2);
    expect((await inventory(denied)).itemActions).toBe("reauth");
    expect((await inventory(session())).itemActions).toBe("ready");
  });
  it("deduplicates credentials while preserving each tab's selected account and permission state", async () => {
    network.mockResolvedValueOnce(refreshed());
    const config = getBungieConfig();
    const [a, b] = await Promise.all([
      freshSession(session({ accessExpiresAt: 1 }), config),
      freshSession(
        session({
          accessExpiresAt: 1,
          destinyMembership: other,
          itemActionsReauth: true,
        }),
        config,
      ),
    ]);
    expect(network).toHaveBeenCalledTimes(1);
    expect(a.destinyMembership).toEqual(primary);
    expect(a.itemActionsReauth).toBeUndefined();
    expect(b).toMatchObject({
      destinyMembership: other,
      itemActionsReauth: true,
      accessToken: a.accessToken,
    });
  });
  it("does not submit a write when refresh fails", async () => {
    network.mockResolvedValueOnce(
      new Response("fixture-refresh", { status: 400 }),
    );
    expect(
      (await post(equip, session({ accessExpiresAt: 1 }))).reply.code,
    ).toBe("reauth");
    expect(network).toHaveBeenCalledTimes(1);
  });
  it("rejects a refresh for a different Bungie.net user", async () => {
    network.mockResolvedValueOnce(
      Response.json({
        access_token: "fixture-wrong-user",
        membership_id: "65",
        expires_in: 3600,
      }),
    );
    const { reply } = await post(equip, session({ accessExpiresAt: 0 }));
    expect(reply).toMatchObject({ ok: false, code: "reauth" });
    expect(network).toHaveBeenCalledTimes(1);
  });
  it("respects a throttled token exchange without claiming permission was lost", async () => {
    network.mockResolvedValueOnce(
      new Response("fixture-refresh", {
        status: 429,
        headers: { "Retry-After": "17" },
      }),
    );
    const { reply } = await post(equip, session({ accessExpiresAt: 1 }));
    expect(reply).toMatchObject({ ok: false, code: "busy", retryAfter: 17 });
    expect(network).toHaveBeenCalledTimes(1);
  });
  it.each(["confirmed", "timeout"])(
    "returns the rotated cookie after a %s result without retrying",
    async (kind) => {
      network.mockResolvedValueOnce(refreshed());
      if (kind === "timeout")
        network.mockRejectedValueOnce(
          new DOMException("raw upstream", "TimeoutError"),
        );
      else network.mockResolvedValueOnce(success());
      const { response, reply } = await post(
        equip,
        session({ accessExpiresAt: 1 }),
      );
      expect(reply).toMatchObject(
        kind === "timeout" ? { ok: false, code: "unknown" } : { ok: true },
      );
      expect((await updated(response)).refreshToken).toBe(
        "fixture-new-refresh",
      );
      expect(network).toHaveBeenCalledTimes(2);
    },
  );
});

describe("one confirmed write or a safe, actionable failure", () => {
  it.each([
    [99, "reauth"],
    [1634, "location"],
    [1671, "location"],
    [1637, "full"],
    [1642, "full"],
    [1656, "equipped"],
    [1641, "exotic"],
    [1623, "missing"],
    [31, "busy"],
    [51, "busy"],
    [1672, "busy"],
    [1640, "refused"],
    [1655, "refused"],
    [1660, "refused"],
    [1663, "refused"],
    [2105, "refused"],
    [99999, "unknown"],
  ])(
    "translates HTTP 200 with Bungie error %i into %s",
    async (ErrorCode, code) => {
      network.mockResolvedValueOnce(
        Response.json({
          ErrorCode,
          Response: 1,
          Message: "raw upstream",
          ThrottleSeconds: 5,
        }),
      );
      const { response, reply } = await post();
      expect(reply).toEqual({
        ok: false,
        code,
        message: expect.any(String),
        retryAfter: 5,
      });
      expect(reply.message).not.toMatch(/reloaded/i);
      expect(response.ok).toBe(false);
      expect(response.headers.get("retry-after")).toBe("5");
      expect(response.cookies.has(SESSION_COOKIE_NAME)).toBe(false);
      expect(network).toHaveBeenCalledTimes(1);
    },
  );
  it("honors the longer server delay on success and HTTP throttles with no JSON", async () => {
    network.mockResolvedValueOnce(
      Response.json(
        { ErrorCode: 1, Response: 1, ThrottleSeconds: 3 },
        { headers: { "Retry-After": "7" } },
      ),
    );
    expect((await post()).reply).toEqual({ ok: true, retryAfter: 7 });
    network.mockResolvedValueOnce(
      new Response("stack trace", {
        status: 429,
        headers: { "Retry-After": "9" },
      }),
    );
    expect((await post()).reply).toMatchObject({
      ok: false,
      code: "busy",
      retryAfter: 9,
    });
    expect(network).toHaveBeenCalledTimes(2);
  });
  it("never infers a write from HTTP status alone", async () => {
    for (const response of [
      new Response(""),
      new Response("stack trace"),
      Response.json(null),
      Response.json({}),
      Response.json({ Response: 1 }),
      Response.json({ ErrorCode: 1 }),
      success(null),
      success("1"),
      success({}),
      new Response("stack trace", { status: 502 }),
    ]) {
      network.mockResolvedValueOnce(response);
      expect((await post()).reply).toMatchObject({
        ok: false,
        code: "unknown",
      });
    }
  });
});

describe("bulk confirmation", () => {
  const result = (itemInstanceId: string, equipStatus = 1) => ({
    itemInstanceId,
    equipStatus,
  });
  it("allows reordered successes and sends the exact requested set", async () => {
    network.mockResolvedValueOnce(
      success({ equipResults: [result(second), result(itemId)] }),
    );
    expect((await post(bulk)).reply).toEqual({ ok: true });
    expect(network.mock.calls[0][0]).toMatch(/\/EquipItems\/$/);
    expect(JSON.parse(String(network.mock.calls[0][1]?.body))).toEqual({
      characterId,
      membershipType: 3,
      itemIds: [itemId, second],
    });
  });
  it("preserves per-item results in request order and remembers a per-item scope refusal", async () => {
    network.mockResolvedValueOnce(
      success({ equipResults: [result(second, 2108), result(itemId)] }),
    );
    const { reply, response } = await post(bulk);
    expect(reply).toMatchObject({
      ok: false,
      code: "partial",
      equipResults: [
        { itemId, code: "ok" },
        { itemId: second, code: "reauth" },
      ],
    });
    expect((await updated(response)).itemActionsReauth).toBe(true);
  });
  it("treats omitted or duplicate IDs as unconfirmed and refuses unexpected or malformed results", async () => {
    for (const equipResults of [
      [result(itemId)],
      [result(itemId), result(second), result(second)],
    ]) {
      network.mockResolvedValueOnce(success({ equipResults }));
      expect((await post(bulk)).reply).toMatchObject({
        ok: false,
        code: "partial",
        equipResults: [
          { itemId, code: "ok" },
          { itemId: second, code: "unknown" },
        ],
      });
    }
    for (const equipResults of [
      [],
      undefined,
      [result(itemId), result(second), result("77")],
      [{ itemInstanceId: itemId }, result(second)],
    ]) {
      network.mockResolvedValueOnce(success({ equipResults }));
      const { reply } = await post(bulk);
      expect(reply).toMatchObject({ ok: false, code: "unknown" });
      expect(JSON.stringify(reply)).not.toContain('"77"');
    }
  });
});
