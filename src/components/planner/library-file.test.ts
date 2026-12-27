import { describe, expect, it } from "vitest";
import { baseDraft, type LibraryEntry } from "@/lib/planner/model";
import { loadLibrary, snapshot } from "@/lib/planner/library";
import { validateLibraryWrite } from "@/lib/planner/library-records";
import { SAMPLE } from "@/lib/planner/sample";
import {
  importBuilds,
  readBuilds,
  reviewBuilds,
  type Choice,
} from "./library-file";

const hunter = SAMPLE.characters[0];
const draft = baseDraft(SAMPLE.items, hunter, true);
const build = (id: string, name = id): LibraryEntry =>
  snapshot(id, { ...draft, name }, SAMPLE.items, hunter.id, "v1", "Gunslinger");
const read = (value: unknown) => readBuilds(JSON.stringify(value))!;
const review = (entries: LibraryEntry[], library: LibraryEntry[]) =>
  reviewBuilds(entries, library, SAMPLE.characters);
const pick = (entry: LibraryEntry, choice: Choice) => ({ entry, choice });

describe("reading a file", () => {
  it("accepts one build, a whole library and an empty one", () => {
    expect(read(build("a")).entries).toEqual([build("a")].map(sameTime));
    expect(read([build("a"), build("b")]).entries.map((e) => e.id)).toEqual([
      "a",
      "b",
    ]);
    expect(read([])).toEqual({ entries: [], unreadable: 0 });
  });
  it.each(["", "{", "null", "3", '"text"', "{}", '{"id":"a"}'])(
    "refuses %s",
    (text) => expect(readBuilds(text)).toBeNull(),
  );
  it("keeps the good builds beside damaged ones", () => {
    const wrongTargets = build("b");
    wrongTargets.draft.targets = [999, 0, 0, 0, 0, 0];
    const wrongSlot = build("c");
    wrongSlot.draft.selected.Ship = "1";
    const { entries, unreadable } = read([
      build("a"),
      wrongTargets,
      wrongSlot,
      null,
      7,
    ]);
    expect(entries.map((e) => e.id)).toEqual(["a"]);
    expect(unreadable).toBe(4);
  });
  it("lists a repeated build once", () => {
    expect(
      read([build("a"), build("a"), build("b", "a")]).entries,
    ).toHaveLength(1);
  });
  it("drops pins and mods for gear that an older build no longer selects", () => {
    const old = build("a");
    old.draft.pins = ["gone", draft.selected.Helmet];
    old.draft.mods = { gone: [{ index: 1, hash: 2 }] } as never;
    const { entries } = read(old);
    expect(entries[0].draft.pins).toEqual([draft.selected.Helmet]);
    expect(entries[0].draft.mods).toEqual({});
    expect(review(entries, [])[0].status).toBe("new");
    expect(review(entries, [old])[0].status).toBe("saved");
  });
  it("holds names to the limits of the name field", () => {
    expect(read(build("a", "   ")).entries[0].draft.name).toBe(
      "Untitled build",
    );
    expect(read(build("a", " " + "x".repeat(80))).entries[0].draft.name).toBe(
      "x".repeat(52),
    );
  });
});
// Save times differ between two snapshots.
const sameTime = (e: LibraryEntry) => ({
  ...e,
  saved: expect.any(String) as unknown as string,
});

describe("reviewing builds", () => {
  it("adds a new build by default", () => {
    expect(review([build("a")], [])[0]).toMatchObject({
      status: "new",
      choices: ["add", "skip"],
    });
  });
  it("recognizes a saved build by its plan, also under another id", () => {
    const later = { ...build("z", "a"), saved: "2020-01-01T00:00:00Z" };
    expect(review([later], [build("a")])[0].status).toBe("saved");
  });
  it("never changes a saved build by default", () => {
    const [r] = review([build("a", "Edited")], [build("a")]);
    expect(r.status).toBe("changed");
    expect(r.choices).toEqual(["skip", "add", "replace"]);
  });
  it("lets only one build in the file replace a saved one", () => {
    const rows = review([build("a", "One"), build("a", "Two")], [build("a")]);
    expect(rows.map((r) => r.choices.includes("replace"))).toEqual([
      true,
      false,
    ]);
  });
  it("does not offer a replacement that the library would refuse", () => {
    const partial = build("a", "Fewer");
    delete partial.draft.selected["Kinetic Weapons"];
    const id = draft.selected.Helmet;
    const swapped = build("b", "Other hash");
    swapped.hashes[id] += 1;
    const rows = review([partial, swapped], [build("a"), build("b")]);
    for (const r of rows) expect(r.choices).toEqual(["skip", "add"]);
  });
  it("leaves out builds that can't be used here", () => {
    const stranger = { ...build("a"), character: "gone" };
    const unnamed = build("b");
    delete unnamed.names[draft.selected.Helmet];
    const rows = review([stranger, unnamed], []);
    expect(rows.map((r) => r.status)).toEqual(["guardian", "unusable"]);
    expect(rows.every((r) => !r.choices.length)).toBe(true);
  });
});

describe("importing", () => {
  it("adds first, replaces in place and keeps every other build", () => {
    const library = [build("a"), build("b"), build("c")];
    const edited = build("b", "Edited");
    const result = importBuilds(library, [
      pick(edited, "replace"),
      pick(build("d"), "add"),
      pick(build("e"), "skip"),
    ]);
    expect(result.entries.map((e) => e.draft.name)).toEqual([
      "d",
      "a",
      "Edited",
      "c",
    ]);
    expect(result.written).toEqual(["d", "b"]);
    expect(result.count).toBe(2);
  });
  it("gives a build a new id when its own is taken or empty", () => {
    const { entries } = importBuilds(
      [build("a")],
      ["One", "Two"]
        .map((name) => pick(build("a", name), "add"))
        .concat(pick(build("", "Blank"), "add")),
    );
    const ids = entries.map((e) => e.id);
    expect(ids[3]).toBe("a");
    expect(new Set(ids).size).toBe(4);
    expect(ids.every(Boolean)).toBe(true);
  });
  it("only offers what the library accepts", () => {
    const partial = build("a", "Fewer");
    delete partial.draft.selected["Kinetic Weapons"];
    const unnamed = build("n");
    delete unnamed.names[draft.selected.Helmet];
    const library = [build("a"), build("b")];
    const file = [
      partial,
      build("a", "Again"),
      build("b", "New b"),
      build("", "Blank"),
      unnamed,
      build("c"),
    ];
    const rows = review(file, library);
    for (const choice of ["add", "replace"] as const) {
      const { entries } = importBuilds(
        library,
        rows
          .filter((r) => r.choices.includes(choice))
          .map((r) => pick(r.entry, choice)),
      );
      const text = JSON.stringify(entries);
      expect(() =>
        validateLibraryWrite(JSON.stringify(library), text),
      ).not.toThrow();
      expect(loadLibrary(text)).toHaveLength(entries.length);
    }
  });
});
