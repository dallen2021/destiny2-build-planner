import { useMemo, useState } from "react";
import { FileUp } from "lucide-react";
import type { LibraryEntry } from "@/lib/planner/model";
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
    ? "at an unknown time"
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
  // The problem in words when the file could not be used.
  file: { name: string; builds: BuildFile | string };
  library: LibraryEntry[];
  inventory: Coverage;
  version: string;
  sample: boolean;
  onImport: (result: ReturnType<typeof importBuilds>) => void;
  onChoose: () => void;
  close: () => void;
}) {
  const [chosen, choose] = useState<Record<number, Choice>>({});
  // Choices belong to one file. Another tab can also change the build behind
  // one, so ask again then.
  const [asked, ask] = useState({ file, library });
  if (asked.file !== file || asked.library !== library) {
    ask({ file, library });
    choose({});
  }
  const { builds } = file;
  const failed = typeof builds === "string";
  const rows = useMemo(
    () =>
      typeof builds === "string"
        ? []
        : reviewBuilds(builds.entries, library, inventory.characters ?? []).map(
            (review) => ({
              ...review,
              build: checkBuild(review.entry, inventory, version),
            }),
          ),
    [builds, library, inventory, version],
  );
  const picks = rows
    .map(({ entry, choices }, i) => ({
      entry,
      choice: chosen[i] ?? choices[0] ?? "skip",
    }))
    .filter((p) => p.choice !== "skip");
  const unreadable = failed ? 0 : builds.unreadable;

  return (
    <Modal title="Import builds" close={close} wide>
      {failed ? (
        <p className="negative" role="alert">
          {builds}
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
      <ul className="piece-list" role="list">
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
              <small>
                {[build.character?.className, entry.subclass]
                  .filter(Boolean)
                  .join(" · ") || "Guardian not found"}
                {!prior && " · Saved " + when(entry.saved)}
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
                  Different from your saved “{prior.draft.name}”. Yours is from{" "}
                  {when(prior.saved)}, this one from {when(entry.saved)}.
                </small>
              )}
            </>
          );
          return (
            <li key={i} className={styles.incoming}>
              {status === "new" ? (
                <label>
                  <input
                    type="checkbox"
                    aria-label={"Import " + name}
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
        <button type="button" className="ghost" onClick={onChoose}>
          <FileUp size={16} aria-hidden="true" />
          Choose another file
        </button>
        {!failed && (
          <button
            type="button"
            className="primary"
            disabled={!picks.length}
            onClick={() => onImport(importBuilds(library, picks))}
          >
            {picks.length
              ? "Import " + count(picks.length, "build")
              : "Nothing to import"}
          </button>
        )}
      </div>
    </Modal>
  );
}
