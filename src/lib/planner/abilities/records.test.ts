// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkBuildSave,
  loadLibrary,
  reconcileBuild,
  sameDraft,
  snapshot,
} from "../library";
import { baseDraft, type Draft } from "../model";
import { SAMPLE } from "../sample";
import { readLocal } from "../storage";
import {
  abilityDraftFailure,
  createPlan,
  evaluatePlan,
  openAbilityDraft,
  readAbilityDraft,
  withAbilityDraft,
  type AbilityDraft,
} from ".";

const hero = SAMPLE.characters[0];
const base = baseDraft(SAMPLE.items, hero);
const gear = SAMPLE.items.filter((i) => i.id === base.selected[i.slotName]);
const key = "d2bp:builds:v1:0:sample";
const latest = key.replace(":v1:", ":v2:");
const build = (draft: Draft, id = "build") =>
  snapshot(id, draft, gear, hero.id, SAMPLE.manifestVersion, "Gunslinger");
function choices(): AbilityDraft {
  const plan = createPlan(2240888816);
  plan.sockets[5] = 3066103998;
  plan.sockets[7] = 1051276349;
  plan.artifact = {
    artifactHash: 2894222926,
    perkHashes: [4217417018, 4217417017],
  };
  return { plan, artifactPoints: 3 };
}
const planned = withAbilityDraft(base, choices());

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("ability plans saved with gear", () => {
  it("round trips v1, update, copy and export without relabeling the equipped subclass", () => {
    const original = JSON.stringify([build(base)]);
    localStorage.setItem(key, original);
    const store = readLocal(localStorage, key);
    const [legacy] = loadLibrary(store.initial);
    expect(readAbilityDraft(legacy.draft)).toEqual({ status: "none" });
    const value = choices();
    const draft = withAbilityDraft(legacy.draft, value);
    value.plan.sockets[7] = 1;
    const entry = build(draft);
    const copy = build(
      withAbilityDraft(draft, { plan: createPlan(4282591831) }),
      "other",
    );
    store.save([entry, copy]);
    expect(localStorage.getItem(key)).toBe(original);
    const [saved, other] = loadLibrary(readLocal(localStorage, key).initial);
    expect(saved.subclass).toBe("Gunslinger");
    expect(JSON.parse(JSON.stringify(saved)).draft.abilities).toEqual(
      choices(),
    );
    expect(other.draft.abilities).toEqual({ plan: createPlan(4282591831) });
    const waiting = reconcileBuild(saved, {
      ...SAMPLE,
      items: [],
      partial: true,
    });
    expect(waiting.issues.length).toBeGreaterThan(0);
    expect(waiting.plan.abilities).toEqual(choices());
    const restored = reconcileBuild(saved, SAMPLE, waiting.plan);
    expect(restored.issues).toEqual([]);
    expect(readAbilityDraft(restored.active)).toEqual({
      status: "stored",
      value: choices(),
    });
    expect(sameDraft(draft, restored.plan)).toBe(true);
  });

  it("ignores perk order but tracks ability, budget and artifact edits without mutating", () => {
    const value = choices();
    value.plan.artifact!.perkHashes.reverse();
    expect(sameDraft(planned, withAbilityDraft(base, value))).toBe(true);
    expect(planned.abilities).toEqual(choices());
    value.artifactPoints = 0;
    expect(sameDraft(planned, withAbilityDraft(base, value))).toBe(false);
    value.artifactPoints = 3;
    value.plan.artifact!.perkHashes.pop();
    expect(sameDraft(planned, withAbilityDraft(base, value))).toBe(false);
    const next = choices();
    delete next.plan.sockets[7];
    expect(sameDraft(planned, withAbilityDraft(base, next))).toBe(false);
    expect(sameDraft(withAbilityDraft(planned, null), base)).toBe(true);
  });

  it("keeps stale and temporarily invalid choices for repair", () => {
    const value = choices();
    delete value.plan.sockets[5];
    expect(evaluatePlan(value.plan).issues).toContainEqual({
      code: "fragment-overflow",
    });
    for (const version of [value.plan.manifestVersion, "old-manifest"]) {
      value.plan.manifestVersion = version;
      const entry = build(withAbilityDraft(base, value));
      readLocal(localStorage, key).save([entry]);
      const [stored] = loadLibrary(localStorage.getItem(latest));
      expect(stored.draft.abilities).toEqual(value);
    }
  });

  it("blocks accidental omission on update, allows explicit removal and respects a newer tab", () => {
    const store = readLocal(localStorage, key);
    store.save([build(planned)]);
    const stale = readLocal(localStorage, key);
    expect(checkBuildSave(base, gear, hero.id, build(planned))).toMatchObject({
      ok: false,
      abilityError: expect.stringMatching(/remove/),
    });
    expect(() => store.save([build(base)])).toThrow(/remove/);
    store.save([build(withAbilityDraft(planned, null))]);
    expect(() => stale.save([build(planned)])).toThrow(/changed/);
    expect(
      readAbilityDraft(loadLibrary(localStorage.getItem(latest))[0].draft)
        .status,
    ).toBe("none");
  });

  it("keeps an unsupported entry intact while allowing edits to another build", () => {
    const future = build({
      ...base,
      abilities: { plan: { version: 20, extra: "preserve" } },
    });
    localStorage.setItem(latest, JSON.stringify([future]));
    const store = readLocal(localStorage, key);
    const [old] = loadLibrary(store.initial);
    expect(readAbilityDraft(old.draft).status).toBe("unreadable");
    store.save([old, build(planned, "other")]);
    expect(loadLibrary(localStorage.getItem(latest))[0]).toEqual(future);
    expect(() => store.save([{ ...old, saved: "changed" }])).toThrow(
      /ability plan/,
    );
  });

  it("keeps the integer boundaries and draft field order used by the worker", () => {
    const value = choices();
    value.plan.sockets = { 0: 1, 2147483647: 4294967295 };
    value.simulateArtifact = true;
    value.artifactPoints = 2147483647;
    const stored = readAbilityDraft({ abilities: value });
    expect(stored).toEqual({ status: "stored", value });
    expect(JSON.stringify(withAbilityDraft(base, value).abilities)).toBe(
      JSON.stringify({
        plan: value.plan,
        simulateArtifact: true,
        artifactPoints: 2147483647,
      }),
    );
  });

  it.each([
    { ...choices(), artifactProgress: { active: [] } },
    { ...choices(), equipped: { item: {} } },
    { plan: { ...choices().plan, sockets: { "-1": 123 } } },
    { plan: { ...choices().plan, sockets: { "07": 123 } } },
    { plan: { ...choices().plan, sockets: { "2147483648": 1 } } },
    { plan: { ...choices().plan, manifestVersion: "has spaces" } },
    { plan: { ...choices().plan, subclassHash: 0 } },
    { ...choices(), simulateArtifact: false },
    { ...choices(), artifactPoints: 2147483648 },
    { ...choices(), artifactPoints: 1.25 },
    { plan: { ...choices().plan, subclassHash: 4294967296 } },
    {
      plan: {
        ...choices().plan,
        artifact: { artifactHash: 1, perkHashes: [null] },
      },
    },
    { ...choices(), artifactPoints: -1 },
  ])(
    "rejects malformed or account-only fields %# before writing",
    (abilities) => {
      expect(readAbilityDraft({ abilities }).status).toBe("unreadable");
      expect(() =>
        readLocal(localStorage, key).save([build({ ...base, abilities })]),
      ).toThrow(/ability plan/);
      expect(localStorage.length).toBe(0);
    },
  );
});

describe("working copy", () => {
  const open = () => openAbilityDraft(localStorage, SAMPLE, hero.id);
  function failure(run: () => void) {
    try {
      run();
    } catch (error) {
      return abilityDraftFailure(error);
    }
    throw Error("Expected an ability draft failure");
  }
  it.each(["{broken", JSON.stringify(choices())])(
    "replaces in one write and preserves the exact prior bytes on quota failure %#",
    (old) => {
      const { key } = open();
      localStorage.setItem(key, old);
      const copy = open();
      const next = { ...choices(), artifactPoints: 5 };
      const remove = vi.spyOn(Storage.prototype, "removeItem");
      const set = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementationOnce(() => {
          throw new DOMException("Quota", "QuotaExceededError");
        });
      expect(failure(() => copy.replace(next))).toBe("full");
      expect(localStorage.getItem(key)).toBe(old);
      copy.replace(next);
      expect(open().initial).toEqual({ status: "stored", value: next });
      expect(set).toHaveBeenCalledTimes(2);
      expect(remove).not.toHaveBeenCalled();
      copy.save(choices());
      copy.clear();
      expect(open().initial.status).toBe("none");
    },
  );
  it("keeps unreadable bytes through routine saves and rejects stale recovery", () => {
    const { key } = open();
    localStorage.setItem(key, "{");
    const first = open();
    expect(failure(() => first.save(choices()))).toBe("unreadable");
    expect(localStorage.getItem(key)).toBe("{");
    const other = { ...choices(), artifactPoints: 7 };
    open().replace(other);
    expect(failure(() => first.replace(choices()))).toBe("changed");
    expect(failure(() => first.clear())).toBe("changed");
    expect(open().initial).toEqual({ status: "stored", value: other });
  });
  it("rejects a wrong class or invalid replacement before writing", () => {
    const copy = open();
    copy.save(choices());
    const other = choices();
    other.plan.classType = hero.classType === 0 ? 1 : 0;
    const bad = { ...choices(), artifactPoints: -1 };
    const write = vi.spyOn(Storage.prototype, "setItem");
    expect(failure(() => copy.replace(other))).toBe("invalid");
    expect(failure(() => copy.replace(bad))).toBe("invalid");
    expect(failure(() => copy.save(bad))).toBe("invalid");
    expect(write).not.toHaveBeenCalled();
    expect(open().initial).toEqual({ status: "stored", value: choices() });
  });
  it("distinguishes storage denial from quota and conflicts without reading again", () => {
    const copy = open();
    const get = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementationOnce(() => {
        throw new DOMException("Denied", "SecurityError");
      });
    expect(failure(() => copy.save(choices()))).toBe("unavailable");
    expect(get).toHaveBeenCalledTimes(1);
    expect(abilityDraftFailure(Error("Quota"))).toBe("unavailable");
    copy.save(choices());
    expect(open().initial.status).toBe("stored");
  });
  it("isolates Guardians and memberships, including sample and adjacent 64-bit account IDs", () => {
    const first = open();
    expect(first.initial.status).toBe("none");
    expect(localStorage.length).toBe(0);
    first.save(choices());
    expect(open().initial).toEqual({ status: "stored", value: choices() });
    const titan = openAbilityDraft(
      localStorage,
      SAMPLE,
      SAMPLE.characters[1].id,
    );
    expect(titan.initial.status).toBe("none");
    expect(() => titan.save(choices())).toThrow(/class/);
    const account = (membershipId: string, membershipType = 3) =>
      openAbilityDraft(
        localStorage,
        { ...SAMPLE, membershipId, membershipType },
        hero.id,
      );
    const forOne = account("6917529450000000000");
    expect(forOne.initial.status).toBe("none");
    forOne.save(choices());
    expect(account("6917529450000000001").initial.status).toBe("none");
    expect(account("6917529450000000000", 2).initial.status).toBe("none");
    first.clear();
    expect(open().initial.status).toBe("none");
    expect(account("6917529450000000000").initial.status).toBe("stored");
  });
  it("prevents a stale tab overwriting or clearing newer edits", () => {
    const first = open();
    open().save(choices());
    expect(() => first.clear()).toThrow(/changed/);
    expect(() => first.save(choices())).toThrow(/changed/);
    const stale = open();
    open().clear();
    expect(() => stale.save(choices())).toThrow(/changed/);
  });
  it("preserves damaged bytes and supports retrying a failed storage write", () => {
    const key = open().key;
    localStorage.setItem(key, "{");
    const damaged = open();
    expect(damaged.initial.status).toBe("unreadable");
    expect(() => damaged.save(choices())).toThrow(/Unreadable/);
    expect(localStorage.getItem(key)).toBe("{");
    damaged.clear();
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw Error("Quota");
    });
    expect(() => damaged.save(choices())).toThrow("Quota");
    damaged.save(choices());
    expect(open().initial.status).toBe("stored");
  });
});
