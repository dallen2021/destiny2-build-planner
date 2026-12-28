import type { CharacterSummary } from "@/lib/destiny/inventory";
import { loadLibrary, sameDraft } from "@/lib/planner/library";
import { checkReferences } from "@/lib/planner/library-records";
import {
  SLOTS,
  WEAPONS,
  type Draft,
  type LibraryEntry,
} from "@/lib/planner/model";
import { prune } from "./build-check";

// Browsers store up to 5 Mi UTF-16 units for a site, and one unit takes at most
// three bytes in a file. So every library that can be stored fits, and a larger
// file can't be one.
export const MAX_FILE = 5 * 1024 * 1024 * 3;
const NAME = 52;

export type BuildFile = { entries: LibraryEntry[]; unreadable: number };

// The same limits as the name field.
const title = (draft: Draft) =>
  draft.name.trim().slice(0, NAME) || "Untitled build";
// Older builds can hold pins and mods for gear they no longer select. Those do
// nothing, and the library would refuse the build because of them.
const tidy = (draft: Draft) => ({ ...prune(draft), name: title(draft) });

// The same plan with the same gear. When it was saved doesn't matter.
function sameBuild(a: LibraryEntry, b: LibraryEntry) {
  return (
    a.character === b.character &&
    title(a.draft) === title(b.draft) &&
    sameDraft(tidy(a.draft), tidy(b.draft)) &&
    Object.values(a.draft.selected).every((id) => a.hashes[id] === b.hashes[id])
  );
}

// Whatever sameBuild calls the same has the same key, so only builds that share
// one need the full comparison. Comparing them all would freeze a large library.
const key = ({ character, draft }: LibraryEntry) =>
  JSON.stringify([
    character,
    title(draft),
    draft.targets,
    Object.entries(draft.selected).sort(([a], [b]) => (a < b ? -1 : 1)),
  ]);

function collect(entries: LibraryEntry[] = []) {
  const groups = new Map<string, LibraryEntry[]>();
  const add = (entry: LibraryEntry) => {
    const k = key(entry);
    const group = groups.get(k);
    if (group) group.push(entry);
    else groups.set(k, [entry]);
  };
  entries.forEach(add);
  return {
    add,
    has: (entry: LibraryEntry) =>
      !!groups.get(key(entry))?.some((e) => sameBuild(e, entry)),
  };
}

// Compact, like the stored copy. Spaces for reading could take it past the limit.
export const libraryFile = (entries: LibraryEntry[]) =>
  new Blob([JSON.stringify(entries)], { type: "application/json" });

// Reads one exported build or a whole library. Each build is checked alone, so
// a damaged one doesn't take the others with it. Null when it is neither.
export function readBuilds(text: string): BuildFile | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const entries: LibraryEntry[] = [];
  const known = collect();
  let unreadable = 0;
  for (const one of Array.isArray(value) ? value : [value]) {
    try {
      const [entry] = loadLibrary(JSON.stringify([one]));
      const slots = Object.keys(entry.draft.selected);
      if (!slots.every((s) => SLOTS.includes(s) || WEAPONS.includes(s)))
        throw Error("Unknown slot");
      const build = { ...entry, draft: tidy(entry.draft) };
      if (known.has(build)) continue;
      known.add(build);
      entries.push(build);
    } catch {
      unreadable++;
    }
  }
  return !Array.isArray(value) && !entries.length
    ? null
    : { entries, unreadable };
}

export type Choice = "skip" | "add" | "replace";
export type Review = {
  entry: LibraryEntry;
  status: "new" | "changed" | "saved" | "guardian" | "unusable";
  // The saved build with the same identifier.
  prior?: LibraryEntry;
  // What can be done with it. The first one is the default.
  choices: Choice[];
};

// The library refuses a whole write over one bad build and then turns saving
// off, so anything it would refuse must not be offered here.
export function reviewBuilds(
  entries: LibraryEntry[],
  library: LibraryEntry[],
  characters: CharacterSummary[],
): Review[] {
  const saved = new Map(library.map((e) => [e.id, e]));
  const known = collect(library);
  const seen = new Set<string>();
  return entries.map((entry) => {
    const prior = saved.get(entry.id);
    // Only one build in the file can take the place of a saved one.
    const first = !seen.has(entry.id);
    seen.add(entry.id);
    if (known.has(entry)) return { entry, status: "saved", choices: [] };
    if (!characters.some((c) => c.id === entry.character))
      return { entry, status: "guardian", choices: [] };
    if (!checkReferences(entry).ok)
      return { entry, status: "unusable", choices: [] };
    if (!prior) return { entry, status: "new", choices: ["add", "skip"] };
    const replace = first && checkReferences(entry, prior).ok;
    return {
      entry,
      status: "changed",
      prior,
      choices: replace ? ["skip", "add", "replace"] : ["skip", "add"],
    };
  });
}

export function importBuilds(
  library: LibraryEntry[],
  picks: { entry: LibraryEntry; choice: Choice }[],
) {
  const replacing = new Map(
    picks
      .filter((p) => p.choice === "replace")
      .map((p) => [p.entry.id, p.entry]),
  );
  const ids = new Set(library.map((e) => e.id));
  const added = picks
    .filter((p) => p.choice === "add")
    .map(({ entry }) => {
      // An empty id means "no build is open", so it can't name one.
      const id =
        !entry.id || ids.has(entry.id) ? crypto.randomUUID() : entry.id;
      ids.add(id);
      return { ...entry, id };
    });
  return {
    entries: [...added, ...library.map((e) => replacing.get(e.id) ?? e)],
    // No open draft may keep pointing at one of these. A build that was deleted
    // and comes back under its old id counts as well.
    written: [...added.map((e) => e.id), ...replacing.keys()],
    count: added.length + replacing.size,
  };
}
