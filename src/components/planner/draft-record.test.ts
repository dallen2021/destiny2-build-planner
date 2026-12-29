// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlan } from "@/lib/planner/abilities";
import { withAbilityDraft } from "@/lib/planner/abilities/records";
import { baseDraft } from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { newSource } from "./build-check";
import { copyFailure, openCopy, openLegacy, workingId } from "./draft-record";

const [hunter, titan] = SAMPLE.characters;
const account = { ...SAMPLE, membershipType: 3, membershipId: "1000" };
const draft = baseDraft(SAMPLE.items, hunter, true);
const entry = { ...newSource(hunter.id, draft), id: workingId };
const build = { ...entry, id: "a", saved: "then" };
const open = (id = hunter.id, from = account) =>
  openCopy(localStorage, from, id);
const reason = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return copyFailure(error);
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the copy of an unsaved build", () => {
  it("returns the draft and the build it edits", () => {
    open().save({ entry, build });
    expect(open().value).toEqual({ entry, build });
    open().save({ entry });
    expect(open().value).toEqual({ entry });
  });
  it("belongs to one account and Guardian", () => {
    open().save({ entry });
    expect(open(titan.id).value).toBeUndefined();
    expect(
      open(hunter.id, { ...account, membershipId: "2" }).value,
    ).toBeUndefined();
    expect(open(hunter.id, SAMPLE as typeof account).value).toBeUndefined();
    expect(reason(() => open(titan.id).save({ entry }))).toBe("invalid");
    expect(reason(() => open("nobody"))).toBe("invalid");
  });
  it("never writes over bytes it doesn’t know", () => {
    const [mine, theirs] = [open(), open()];
    theirs.save({ entry });
    const raw = localStorage.getItem(theirs.key);
    expect(reason(() => mine.save({ entry, build }))).toBe("changed");
    expect(reason(() => mine.clear())).toBe("changed");
    expect(localStorage.getItem(mine.key)).toBe(raw);
  });
  it.each([
    "{broken",
    "[]",
    JSON.stringify([build]),
    JSON.stringify([{ ...entry, character: titan.id }]),
    JSON.stringify([{ ...entry, draft: { ...draft, targets: [1] } }]),
  ])("leaves %.20s alone until it is replaced", (raw) => {
    const { key } = open();
    localStorage.setItem(key, raw);
    const copy = open();
    expect(copy.value).toBeUndefined();
    expect(copy.unreadable).toBe(true);
    expect(reason(() => copy.save({ entry }))).toBe("unreadable");
    expect(localStorage.getItem(key)).toBe(raw);
    copy.replace({ entry });
    expect(open().value).toEqual({ entry });
  });
  it("keeps the stored bytes when a write fails, and can try again", () => {
    const copy = open();
    copy.save({ entry });
    const raw = localStorage.getItem(copy.key);
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    const set = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementationOnce(() => {
        throw new DOMException("No", "QuotaExceededError");
      });
    expect(reason(() => copy.replace({ entry, build }))).toBe("full");
    expect(localStorage.getItem(copy.key)).toBe(raw);
    const bad = { ...entry, draft: { ...draft, targets: [999] } };
    expect(reason(() => copy.replace({ entry: bad }))).toBe("invalid");
    expect(set).toHaveBeenCalledTimes(1);
    copy.replace({ entry, build });
    expect(open().value).toEqual({ entry, build });
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("planned abilities from an earlier version", () => {
  const key = "d2bp:abilities:v1:3:1000:" + hunter.id;
  const plan = createPlan(2240888816);
  it("are read, and cleared only when asked", () => {
    localStorage.setItem(key, JSON.stringify({ plan }));
    const old = openLegacy(localStorage, account, hunter.id);
    expect(withAbilityDraft(draft, old.abilities!).abilities).toEqual({ plan });
    expect(localStorage.getItem(key)).not.toBeNull();
    old.clear();
    expect(localStorage.getItem(key)).toBeNull();
  });
  it("stay when nobody can read them or another tab changed them", () => {
    localStorage.setItem(key, "{broken");
    openLegacy(localStorage, account, hunter.id).clear();
    expect(localStorage.getItem(key)).toBe("{broken");
    localStorage.setItem(key, JSON.stringify({ plan }));
    const old = openLegacy(localStorage, account, hunter.id);
    localStorage.setItem(key, JSON.stringify({ plan, artifactPoints: 3 }));
    old.clear();
    expect(localStorage.getItem(key)).toContain("artifactPoints");
  });
});
