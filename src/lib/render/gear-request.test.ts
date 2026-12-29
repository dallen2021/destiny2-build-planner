import { expect, it } from "vitest";
import { gearRequest, gearUrl, paletteUrl } from "./gear-request";

it("keeps shaders and applied dyes separate from the geometry request", () => {
  const plain = gearRequest(gearUrl({ hash: "200" }, false));
  const dyed = gearRequest(
    gearUrl({ hash: "200", dyes: [1, 2, 0, 8], shader: "42" }, false),
  );
  expect(dyed.key).toBe(plain.key);
  expect(dyed.applied).toEqual([1, 2, 8]);
  expect(paletteUrl(dyed.shader)).toBe("/api/render/gear/42?format=dye1");
  expect(gearRequest(gearUrl({ hash: "200" }, true)).key).toBe(
    "/api/render/gear/200?format=rig1&compact=1&body=1&materials=2",
  );
  expect(plain.key).toContain("body=0");
});
