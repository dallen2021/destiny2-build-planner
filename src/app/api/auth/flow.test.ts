import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, it, vi, expect } from "vitest";
import { GET as login } from "./login/route";
import { GET as callback } from "./callback/route";
import { POST as action } from "../destiny/item-actions/route";
import { GET as inventory } from "../destiny/inventory/route";
import { SESSION_COOKIE_NAME } from "@/lib/session/cookies";
import { unsealSession } from "@/lib/session/session";
import { freshSession } from "@/lib/session/refresh";
import { getBungieConfig } from "@/lib/bungie/config";

const host = "https://dev.d2buildplanner.com";
const endpoint = host + "/api/auth/callback";
const request = (url: string, cookie = "") =>
  new NextRequest(url, { headers: { cookie } });
const network = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubEnv("BUNGIE_API_KEY", "test-key");
  vi.stubEnv("BUNGIE_CLIENT_SECRET", "test-secret");
  vi.stubEnv("BUNGIE_CLIENT_ID", "test-id");
  vi.stubEnv("APP_URL", host);
  vi.stubEnv("OAUTH_REDIRECT_URI", endpoint);
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  vi.stubEnv("ENABLE_GAME_ACTIONS", "");
  vi.stubGlobal("fetch", network);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  network.mockReset();
});
async function start() {
  const response = await login(request(host + "/api/auth/login"));
  const target = new URL(response.headers.get("location")!);
  expect(target.searchParams.get("redirect_uri")).toBe(endpoint);
  const state = target.searchParams.get("state")!;
  const cookie = response.cookies.getAll()[0];
  expect(cookie).toMatchObject({
    httpOnly: true,
    sameSite: "lax",
    maxAge: 600,
    value: state,
  });
  expect(cookie.domain).toBeUndefined();
  return {
    cookie: cookie.name + "=" + state,
    url: endpoint + "?code=test&state=" + state,
  };
}
describe("Sign-in isolation", () => {
  it("prevents cross-environment connections and canonicalizes www before setting state", async () => {
    const prod = await login(
      request("https://d2buildplanner.com/api/auth/login"),
    );
    expect(prod.headers.get("location")).toBe(
      "https://d2buildplanner.com/?auth=config",
    );
    expect(prod.cookies.getAll()).toHaveLength(0);
    const www = await login(
      request("https://www.d2buildplanner.com/api/auth/login"),
    );
    expect(www.headers.get("location")).toBe(
      "https://d2buildplanner.com/api/auth/login",
    );
  });
  it("rejects missing and mismatched state before token exchange", async () => {
    const a = await start();
    const b = await start();
    for (const cookie of ["", b.cookie]) {
      const res = await callback(request(a.url, cookie));
      expect(res.headers.get("location")).toBe(host + "/?auth=state");
    }
    expect(network).not.toHaveBeenCalled();
  });
  it("completes either tab, keeps tokens server-side, selects the primary and refreshes once", async () => {
    const a = await start(),
      b = await start();
    network
      .mockResolvedValueOnce(
        Response.json({
          access_token: "first",
          expires_in: 20,
          refresh_token: "private",
          refresh_expires_in: 5000,
          membership_id: "55",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ErrorCode: 1,
          Response: {
            destinyMemberships: [
              { membershipId: "1", membershipType: 1 },
              { membershipId: "2", membershipType: 3 },
            ],
            primaryMembershipId: "2",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          access_token: "next",
          refresh_token: "other",
          expires_in: 3600,
          refresh_expires_in: 5000,
        }),
      );
    const res = await callback(request(a.url, a.cookie + "; " + b.cookie));
    expect(res.headers.get("location")).toBe(host + "/");
    expect(res.cookies.get(b.cookie.split("=")[0])).toBeUndefined();
    expect(res.cookies.get(a.cookie.split("=")[0])?.value).toBe("");
    const cookie = res.cookies.get(SESSION_COOKIE_NAME)!;
    expect(cookie.httpOnly).toBe(true);
    const session = (await unsealSession(cookie.value))!;
    expect(session.scopes).toEqual([]);
    expect(session.destinyMembership?.membershipId).toBe("2");
    const config = getBungieConfig();
    const sessions = await Promise.all([
      freshSession(session, config),
      freshSession(session, config),
    ]);
    expect(sessions.map((s) => s.accessToken)).toEqual(["next", "next"]);
    expect(network).toHaveBeenCalledTimes(3);
    expect(
      (network.mock.calls[2][1]?.body as URLSearchParams).get("grant_type"),
    ).toBe("refresh_token");
  });
  it("never exposes inventory to a signed-out user or posts live actions by default", async () => {
    const read = await inventory(request(host + "/api/destiny/inventory"));
    expect(read.status).toBe(401);
    expect(read.headers.get("cache-control")).toContain("no-store");
    const post = await action(
      new NextRequest(host + "/api/destiny/item-actions", {
        method: "POST",
        headers: { origin: host },
      }),
    );
    expect(post.status).toBe(403);
    expect(network).not.toHaveBeenCalled();
  });
});
