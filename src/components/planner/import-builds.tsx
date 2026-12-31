import { useId, useMemo, useState } from "react";
import { FileUp } from "lucide-react";
import type { LibraryEntry } from "@/lib/planner/model";
import type { SavedBuildsProps } from "./saved-builds-props";
import { checkBuild, explain, waiting, type Coverage } from "./build-check";
import {
  importBuilds,
  reviewBuilds,
  type BuildFile,
  type Choice,
} from "./library-file";
import { Modal, Select } from "./parts";
import styles from "./saved-builds.module.css";

const count = (n: number, noun: string) =>
  n + " " + noun + (n === 1 ? "" : "s");

function when(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

const blocked = {
  saved: "Already saved.",
  guardian: "Its Guardian isn’t on this account.",
  unusable: "Can’t be imported. Some of its gear can’t be identified.",
};
const label: Record<Choice, string> = {
  skip: "Don’t import",
  add: "Keep both",
  replace: "Replace saved build",
};

// The builds are missing while the file is read, and a problem in words when it
// can't be used.
export type ImportFile = { name: string; builds?: BuildFile | string };

export function ImportBuilds({
  file,
  library,
  inventory,
  version,
  sample,
  onImport,
  onChoose,
  close,
}: {
  file: ImportFile;
  library: LibraryEntry[];
  inventory: Coverage;
  version: string;
  sample: boolean;
  onImport: SavedBuildsProps["onImport"];
  onChoose: () => void;
  close: () => void;
}) {
  const [chosen, choose] = useState<Record<number, Choice>>({});
  const [pending, submitting] = useState<AbortController>();
  const id = useId();
  // Choices belong to one file. Another tab can also change the build behind
  // one, so ask again then, but never bring back a build that was turned down.
  const [asked, ask] = useState({ file, library });
  if (asked.file !== file || asked.library !== library) {
    ask({ file, library });
    choose(
      asked.file === file
        ? Object.fromEntries(
            Object.entries(chosen).filter(([, c]) => c === "skip"),
          )
        : {},
    );
  }
  const { builds } = file;
  const read = typeof builds === "object";
  const rows = useMemo(
    () =>
      typeof builds === "object"
        ? reviewBuilds(builds.entries, library, inventory.characters ?? []).map(
            (review) => ({
              ...review,
              build: checkBuild(review.entry, inventory, version),
            }),
          )
        : [],
    [builds, library, inventory, version],
  );
  const picks = rows
    .map(({ entry, choices }, i) => ({
      entry,
      choice: chosen[i] ?? choices[0] ?? "skip",
    }))
    .filter((p) => p.choice !== "skip");
  const unreadable = read ? builds.unreadable : 0;

  return (
    <Modal
      title="Import builds"
      close={() => {
        pending?.abort();
        close();
      }}
      wide
    >
      {pending && <p role="status">Waiting to import builds…</p>}
      {!read ? (
        <p
          className={builds ? "negative" : "quiet"}
          role={builds ? "alert" : "status"}
        >
          {builds ?? "Reading " + file.name + "…"}
        </p>
      ) : (
        <p className="quiet">
          {count(rows.length, "build")} in {file.name}. Builds go into this
          device’s library. Your draft and in-game loadouts don’t change.
        </p>
      )}
      {unreadable > 0 && (
        <p className="negative" role="alert">
          {count(unreadable, "damaged build")} in this file can’t be read.
        </p>
      )}
      <ul className="piece-list" role="list" inert={!!pending}>
        {rows.map(({ entry, status, prior, choices, build }, i) => {
          const name = entry.draft.name;
          const open = status === "new" || status === "changed";
          const problems = open ? explain(build.issues) : [];
          const empty = build.gear.filter((g) => g.state === "empty").length;
          const choice = chosen[i] ?? choices[0];
          const set = (next: Choice) => choose((c) => ({ ...c, [i]: next }));
          const text = (
            <>
              <strong>{name}</strong>
              <span id={id + i} className={styles.details}>
                <small>
                  {[build.character?.className, entry.subclass]
                    .filter(Boolean)
                    .join(" · ") || "Guardian not found"}
                  {!prior &&
                    " · " +
                      (when(entry.saved)
                        ? "Saved " + when(entry.saved)
                        : "Save date unknown")}
                </small>
                {open ? (
                  <small
                    className={
                      problems.length
                        ? waiting(build.issues)
                          ? "gold"
                          : "negative"
                        : undefined
                    }
                  >
                    {problems.join(" ") ||
                      (empty
                        ? "All saved gear found. " +
                          count(empty, "empty slot") +
                          "."
                        : "All gear found.")}
                  </small>
                ) : (
                  <small>
                    {status === "guardian" && sample
                      ? "Sign in to its Bungie account to import this build."
                      : blocked[status]}
                  </small>
                )}
                {prior && (
                  <small className="gold">
                    Different from your saved “{prior.draft.name}”. Yours is
                    from {when(prior.saved) ?? "an unknown date"}, this one from{" "}
                    {when(entry.saved) ?? "an unknown date"}.
                  </small>
                )}
              </span>
            </>
          );
          return (
            <li key={i} className={styles.incoming}>
              {status === "new" ? (
                <label>
                  <input
                    type="checkbox"
                    aria-label={"Import " + name}
                    aria-describedby={id + i}
                    checked={choice === "add"}
                    onChange={(e) => set(e.target.checked ? "add" : "skip")}
                  />
                  <span>{text}</span>
                </label>
              ) : (
                <div data-off={!open || undefined}>{text}</div>
              )}
              {status === "changed" && (
                <Select
                  label={"What to do with " + name}
                  describedBy={id + i}
                  value={choice}
                  onChange={(v) => set(v as Choice)}
                >
                  {choices.map((c) => (
                    <option key={c} value={c}>
                      {label[c]}
                    </option>
                  ))}
                </Select>
              )}
            </li>
          );
        })}
      </ul>
      <div className="buttons sticky">
        <button
          type="button"
          className="ghost"
          disabled={!!pending}
          onClick={onChoose}
        >
          <FileUp size={16} aria-hidden="true" />
          Choose another file
        </button>
        {read && (
          <button
            type="button"
            className="primary"
            disabled={!!pending || !picks.length}
            onClick={async () => {
              const request = new AbortController();
              submitting(request);
              await onImport(importBuilds(library, picks), request);
              submitting(undefined);
            }}
          >
            {picks.length
              ? "Import " + count(picks.length, "build")
              : rows.some((r) => r.choices.length)
                ? "No builds selected"
                : "Nothing to import"}
          </button>
        )}
      </div>
    </Modal>
  );
}
