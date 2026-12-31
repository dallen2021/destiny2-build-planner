import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLibrary, snapshot } from "./library";
import { baseDraft } from "./model";
import { SAMPLE } from "./sample";
import {
  LibraryNotSynced,
  writeLibrary,
  type LibraryChange,
} from "./library-write";

// Use an in-memory revision store. Digest values are opaque to the writer.
const revisions = vi.hoisted(() => new Map<string, string>());
vi.mock("./library-revision", () => ({
  fingerprint: async (raw: string) => raw,
  libraryRevision: async (key: string) => ({
    expected: revisions.get(key),
    publish: async (mark: string, write: () => void) => {
      write();
      revisions.set(key, mark);
    },
    close: () => {},
  }),
}));

const hero = SAMPLE.characters[0];
const plan = baseDraft(SAMPLE.items, hero, true);
const build = (id: string, name = id) =>
  snapshot(
    id,
    { ...plan, name },
    SAMPLE.items,
    hero.id,
    SAMPLE.manifestVersion,
  );
// The planner displays parsed records, whose key order can differ from a snapshot.
const [original] = loadLibrary(JSON.stringify([build("seed")]));
const legacy = "d2bp:builds:v1:0:sample";
const key = "d2bp:builds:v2:0:sample";
const seed = JSON.stringify([original]);

// Model two tabs which rendered the same library before either lock was
// granted. Any reads or writes outside the exclusive section fail the test.
function fixture(source = key, value = seed) {
  const data = new Map([[source, value]]);
  let locked = false;
  const storage = {
    getItem(k: string) {
      expect(locked).toBe(true);
      return data.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      expect(locked).toBe(true);
      data.set(k, v);
    },
  } as Storage;
  let tail: Promise<unknown> = Promise.resolve();
  const request = vi.fn(
    (name: string, options: LockOptions, run: () => unknown) => {
      expect(name).toBe(key);
      expect(options.mode).toBe("exclusive");
      const job = tail.then(async () => {
        locked = true;
        try {
          return await run();
        } finally {
          locked = false;
        }
      });
      tail = job.catch(() => {});
      return job;
    },
  );
  vi.stubGlobal("navigator", { locks: { request } });
  return {
    data,
    read: () => JSON.parse(data.get(key)!),
    submit: (change: LibraryChange) =>
      writeLibrary(
        storage,
        legacy,
        [original],
        change,
        new AbortController().signal,
      ),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  revisions.delete(key);
});

describe("saved library transactions", () => {
  it.each([key, legacy])(
    "keeps both concurrent additions and the original from %s",
    async (source) => {
      const { data, read, submit } = fixture(source);
      const a = build("a"),
        b = build("b");
      const results = await Promise.all(
        [a, b].map((entry) => submit({ kind: "save", entry })),
      );
      expect(results.every((r) => r.saved)).toBe(true);
      expect(read()).toEqual([b, a, original]);
      if (source === legacy) expect(data.get(legacy)).toBe(seed);
    },
  );

  it("preserves unrelated edits and never recreates a deleted record", async () => {
    const { read, submit } = fixture();
    const added = build("new");
    await submit({ kind: "delete", id: original.id });
    await submit({ kind: "save", entry: added });
    const stale = await submit({ kind: "save", entry: build("seed", "stale") });
    expect(stale.saved).toBeNull();
    expect(read()).toEqual([added]);
  });

  it("refuses stale updates, deletes and whole-library imports", async () => {
    const { read, submit } = fixture();
    const winner = build("seed", "winner");
    const stale = build("seed", "stale");
    await submit({ kind: "save", entry: winner });
    expect((await submit({ kind: "save", entry: stale })).saved).toBeNull();
    expect((await submit({ kind: "delete", id: "seed" })).saved).toBeNull();
    expect(
      (await submit({ kind: "import", entries: [stale, build("new")] })).saved,
    ).toBeNull();
    expect(read()).toEqual([winner]);
  });

  it("preserves a concurrent import on the next individual save and delete", async () => {
    const { read, submit } = fixture();
    const imported = build("imported"),
      added = build("a");
    await submit({ kind: "import", entries: [imported, original] });
    await submit({ kind: "save", entry: added });
    await submit({ kind: "delete", id: "seed" });
    expect(read()).toEqual([added, imported]);
  });

  it("waits for a stale renderer to see the preceding write", async () => {
    const { data, read, submit } = fixture();
    const other = build("other");
    const committed = JSON.stringify([other, original]);
    revisions.set(key, committed);
    const added = build("new");
    const saving = submit({ kind: "save", entry: added });
    setTimeout(() => data.set(key, committed), 15);
    expect((await saving).saved).toEqual([added, other, original]);
    expect(read()).toEqual([added, other, original]);
  });

  it("never treats a timeout as permission to overwrite a newer revision", async () => {
    vi.useFakeTimers();
    const { data, submit } = fixture();
    revisions.set(key, "never visible");
    const saving = submit({ kind: "delete", id: "seed" });
    const rejected = expect(saving).rejects.toBeInstanceOf(LibraryNotSynced);
    await vi.runAllTimersAsync();
    await rejected;
    expect(data.get(key)).toBe(seed);
  });

  it("refuses damaged storage and validates the serialized replacement", async () => {
    const bad = fixture(key, "unreadable");
    await expect(
      bad.submit({ kind: "save", entry: build("a") }),
    ).rejects.toThrow();
    expect(bad.data.get(key)).toBe("unreadable");
    const { data, submit } = fixture();
    const broken = { ...build("a"), hashes: {} };
    await expect(submit({ kind: "save", entry: broken })).rejects.toThrow(
      /unresolved/,
    );
    expect(data.get(key)).toBe(seed);
  });
});
