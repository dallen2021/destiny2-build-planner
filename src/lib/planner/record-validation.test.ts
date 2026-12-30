import { expect, it, vi } from "vitest";
import {
  abilityDraftFailure,
  readAbilityDraft,
  withAbilityDraft,
} from "./abilities/records";
import { loadLibrary } from "./library-records";
import { baseDraft } from "./model";

// Neither record validation nor the armor worker should pull display tables
// into its dependency graph. Keep these checks independent of bundle names.
vi.mock("./game.json", () => {
  throw Error("Unexpected gear metadata import");
});
vi.mock("./weapon-curves.json", () => {
  throw Error("Unexpected weapon curve import");
});

it("starts the worker without loading weapon display data", async () => {
  const worker = { onmessage: undefined };
  vi.stubGlobal("self", worker);
  try {
    await import("./solver.worker");
    expect(worker.onmessage).toBeTypeOf("function");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("retains the ability validation error and saved-record boundary", () => {
  const draft = baseDraft([], {
    id: "sample",
    className: "Hunter",
    classType: 1,
    light: null,
    emblemBackgroundPath: null,
    stats: [],
  });
  const invalid = {
    plan: {
      version: 1 as const,
      manifestVersion: "test",
      classType: 1 as const,
      subclassHash: 0xffffffff,
      sockets: { "01": 1 },
    },
  };
  expect(readAbilityDraft({ abilities: invalid }).status).toBe("unreadable");
  let failure: unknown;
  try {
    withAbilityDraft(draft, invalid);
  } catch (error) {
    failure = error;
  }
  expect(abilityDraftFailure(failure)).toBe("invalid");
  const saved = {
    id: "one",
    character: "sample",
    saved: "today",
    version: "test",
    rules: 1,
    hashes: {},
    names: {},
    draft: { ...draft, abilities: invalid },
  };
  // An unreadable ability record is recoverable. Invalid armor targets are rejected.
  expect(loadLibrary(JSON.stringify([saved]))).toEqual([saved]);
  saved.draft.targets[0] = 201;
  expect(() => loadLibrary(JSON.stringify([saved]))).toThrow();
});

it("copies a canonical selection and rejects partial or extra fields at every level", () => {
  const artifact = { perkHashes: [2, 3], artifactHash: 1 };
  const plan = {
    sockets: { 8: 9 },
    artifact,
    subclassHash: 4,
    classType: 0,
    version: 1,
    manifestVersion: "old",
  };
  const abilities = { artifactPoints: 0, simulateArtifact: true, plan };
  const parsed = readAbilityDraft({ abilities });
  if (parsed.status !== "stored") throw Error("Expected an intact plan");
  expect(JSON.stringify(parsed.value)).toBe(
    JSON.stringify({
      plan: {
        version: 1,
        manifestVersion: "old",
        classType: 0,
        subclassHash: 4,
        sockets: { 8: 9 },
        artifact: { artifactHash: 1, perkHashes: [2, 3] },
      },
      simulateArtifact: true,
      artifactPoints: 0,
    }),
  );
  for (const bad of [
    { ...abilities, live: true },
    { ...abilities, plan: { ...plan, live: true } },
    { plan: { ...plan, artifact: { ...artifact, live: true } } },
    { plan: { ...plan, artifact: { ...artifact, perkHashes: Array(2) } } },
    { plan: { ...plan, sockets: [] } },
    { plan: { ...plan, sockets: { "1.0": 9 } } },
    { plan: { ...plan, sockets: { 0: NaN } } },
    { plan: { ...plan, artifact: null } },
    { plan: { ...plan, classType: 3 } },
  ])
    expect(readAbilityDraft({ abilities: bad }).status).toBe("unreadable");
  artifact.perkHashes[0] = 11;
  plan.sockets[8] = 10;
  expect(parsed.value.plan.artifact?.perkHashes).toEqual([2, 3]);
  expect(parsed.value.plan.sockets).toEqual({ 8: 9 });
});
