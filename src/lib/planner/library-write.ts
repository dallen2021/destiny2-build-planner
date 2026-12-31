import type { LibraryEntry } from "./model";
import { loadLibrary } from "./library-records";
import { readLocal } from "./storage";
import { fingerprint, libraryRevision } from "./library-revision";

export class LibraryNotSynced extends Error {}

export type LibraryChange =
  | { kind: "save"; entry: LibraryEntry }
  | { kind: "delete"; id: string }
  | { kind: "import"; entries: LibraryEntry[] };

export function changedBuilds(before: LibraryEntry[], latest: LibraryEntry[]) {
  const old = new Map(before.map((e) => [e.id, e]));
  const fresh = new Map(latest.map((e) => [e.id, e]));
  return (id: string) =>
    !!id && JSON.stringify(old.get(id)) !== JSON.stringify(fresh.get(id));
}

// The import review depends on the entire library (duplicates and replacements).
// Individual saves and deletions depend only on the record the user saw.
function apply(
  before: LibraryEntry[],
  latest: LibraryEntry[],
  change: LibraryChange,
) {
  if (change.kind === "import")
    return JSON.stringify(before) === JSON.stringify(latest)
      ? change.entries
      : null;

  const id = change.kind === "save" ? change.entry.id : change.id;
  if (!id || changedBuilds(before, latest)(id)) return null;
  const rest = latest.filter((entry) => entry.id !== id);
  if (change.kind === "delete")
    return rest.length < latest.length ? rest : null;
  return [change.entry, ...rest];
}

// All Guardians on this account share a single document. localStorage cannot
// atomically compare and replace it. Hold the same exclusive lock from the
// first read (including legacy migration) through validation and the write.
export async function writeLibrary(
  storage: Storage,
  legacy: string,
  before: LibraryEntry[],
  change: LibraryChange,
  signal: AbortSignal,
) {
  const key = legacy.replace(":v1:", ":v2:");
  return navigator.locks.request(
    key,
    { mode: "exclusive", signal },
    async () => {
      signal.throwIfAborted();
      const revision = await libraryRevision(key);
      try {
        // Retry only while this tab has an older copy. A timeout never
        // authorizes a write against an unconfirmed version.
        for (const delay of [0, 10, 40, 100, 250, 500, 1000]) {
          if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
          signal.throwIfAborted();
          const local = readLocal(storage, legacy);
          if (
            revision.expected !== undefined &&
            (local.initial === null ||
              (await fingerprint(local.initial)) !== revision.expected)
          )
            continue;
          const latest = loadLibrary(local.initial);
          const next = apply(before, latest, change);
          if (!next) return { latest, saved: null };
          const saved = loadLibrary(JSON.stringify(next));
          const mark = await fingerprint(JSON.stringify(saved));
          await revision.publish(mark, () => {
            signal.throwIfAborted();
            local.save(saved);
          });
          return { latest, saved };
        }
        throw new LibraryNotSynced();
      } finally {
        revision.close();
      }
    },
  );
}
