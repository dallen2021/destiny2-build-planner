import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { catalogIndexBody } from "./catalog";
import { SAMPLE } from "./sample";
import { baseDraft } from "./model";
import { solverInput } from "./solver-input";

// Stable data budgets, independent of CPU speed and concurrent test workers.
// The pinned catalog may grow, so check both absolute and relative sizes.
it("keeps the compact Database index below 1.1 MB and 300 KB gzip", () => {
  const packed = catalogIndexBody("rows1");
  expect(Buffer.byteLength(packed)).toBeLessThan(1_100_000);
  expect(gzipSync(packed).length).toBeLessThan(300_000);
  expect(packed.length).toBeLessThan(catalogIndexBody().length * 0.45);
});

it("keeps display and cosmetic payloads out of a full vault search", () => {
  const hero = SAMPLE.characters[0];
  const gear = SAMPLE.items.filter((i) => i.kind === "armor");
  const items = Array.from({ length: 350 }, (_, i) => {
    const id = String(i + 1);
    const item = gear[i % gear.length];
    return {
      ...item,
      id,
      itemInstanceId: id,
      sockets: [
        ...item.sockets,
        {
          ...item.sockets[0],
          category: "shader",
          description: "cosmetic".repeat(500),
        },
      ],
    };
  });
  for (const allowMods of [false, true]) {
    const projected = solverInput({
      items,
      cls: hero.classType,
      character: hero.id,
      draft: { ...baseDraft(items, hero), allowMods },
      excluded: [],
      offset: [0, 0, 0, 0, 0, 0],
    });
    expect(projected.items).toHaveLength(350);
    const body = JSON.stringify(projected);
    expect(body).not.toContain("cosmetic");
    expect(Buffer.byteLength(body)).toBeLessThan(
      allowMods ? 1_700_000 : 500_000,
    );
  }
});
