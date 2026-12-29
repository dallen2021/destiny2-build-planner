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
