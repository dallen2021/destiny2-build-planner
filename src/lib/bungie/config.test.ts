import { describe, expect, it } from "vitest";
import { getOAuthRedirectUri } from "./config";

describe("callback allowlist", () => {
  const dev = "https://dev.d2buildplanner.com";
  const prod = "https://d2buildplanner.com";
  const path = "/api/auth/callback";
  it("requires a matching configured origin or exact callback on stable hosts", () => {
    expect(getOAuthRedirectUri(dev, dev + path)).toBe(dev + path);
    expect(getOAuthRedirectUri(prod, undefined, prod)).toBe(prod + path);
    expect(getOAuthRedirectUri(dev)).toBeNull();
    expect(getOAuthRedirectUri(prod, dev + path)).toBeNull();
    expect(getOAuthRedirectUri(dev, dev + path, prod)).toBeNull();
    expect(getOAuthRedirectUri(dev, dev + path + "/")).toBeNull();
    expect(getOAuthRedirectUri("https://example.vercel.app")).toBeNull();
    expect(getOAuthRedirectUri("http://localhost:3000")).toBe("http://localhost:3000" + path);
  });
});
