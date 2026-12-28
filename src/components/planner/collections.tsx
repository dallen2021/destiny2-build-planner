import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { CollectionSource } from "@/lib/planner/armor-pool";
import { Select } from "./parts";

type Group = {
  nodeHash: number;
  name: string;
  exotics: boolean;
  count: number;
};
type Skipped = { restricted: number; unknown: number; missingStats: number };
type Fault = {
  text: string;
  fix: "retry" | "connect" | "refresh";
  at?: number;
};
type State = {
  // The Guardian and the exact sync these answers belong to.
  hero: string;
  sync: unknown;
  busy?: boolean;
  groups?: Group[];
  node?: number;
  source?: CollectionSource;
  skipped?: Skipped;
  fault?: Fault;
};
export type Collections = ReturnType<typeof useCollections>;

const faultOf = (status: number, message: string, wait: number): Fault =>
  status === 401 || status === 403
    ? { text: message, fix: "connect" }
    : status === 409
      ? { text: message, fix: "refresh" }
      : status === 429
        ? { text: message, fix: "retry", at: Date.now() + wait * 1000 }
        : { text: message, fix: "retry" };

// Nothing is asked before the player opts in, and then one group at a time. An
// answer only counts for the Guardian and the sync it was asked for.
export function useCollections(
  hero: string,
  sync: { manifestVersion: string },
  live: boolean,
) {
  const [state, set] = useState<State>();
  const request = useRef<AbortController>(undefined);
  const { manifestVersion } = sync;
  useEffect(() => () => request.current?.abort(), [hero, sync]);
  const load = useCallback(
    async (from: Pick<State, "groups">, node?: number) => {
      request.current?.abort();
      const mine = (request.current = new AbortController());
      const base: State = { hero, sync, groups: from.groups, node };
      const done = (next: State) => !mine.signal.aborted && set(next);
      set({ ...base, busy: true });
      try {
        const res = await fetch("/api/destiny/collections", {
          method: "POST",
          cache: "no-store",
          signal: mine.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            characterId: hero,
            manifestVersion,
            ...(node && { nodeHash: node }),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok)
          return done({
            ...base,
            fault: faultOf(
              res.status,
              json.error || "Could not check Collections.",
              Number(res.headers.get("Retry-After")) || 30,
            ),
          });
        const scope = node ? json.collections : json;
        if (
          scope?.characterId !== hero ||
          scope.manifestVersion !== manifestVersion ||
          (node ? json.nodeHash !== node : !Array.isArray(json.groups))
        )
          return done({
            ...base,
            fault: {
              text: "Collections answered for another sync.",
              fix: "refresh",
            },
          });
        done(
          node
            ? { ...base, source: json.collections, skipped: json.skipped }
            : { ...base, groups: json.groups },
        );
      } catch {
        done({
          ...base,
          fault: { text: "Could not reach Collections.", fix: "retry" },
        });
      }
    },
    [hero, sync, manifestVersion],
  );
  const current =
    live && state?.hero === hero && state.sync === sync ? state : undefined;
  return {
    live,
    state: current,
    // It was on, and a refresh made its answers outdated.
    lapsed: live && !current && state?.hero === hero,
    source: current?.source,
    start: () => void load({}),
    choose: (node: number) => void load({ groups: current?.groups }, node),
    retry: () => void load({ groups: current?.groups }, current?.node),
    stop: () => {
      request.current?.abort();
      set(undefined);
    },
  };
}

const plural = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");
function skippedText({ restricted, unknown, missingStats }: Skipped) {
  return [
    restricted && restricted + " you can’t pull",
    unknown && unknown + " Bungie sent no state for",
    missingStats && missingStats + " without all six stats",
  ]
    .filter(Boolean)
    .join(", ");
}

function Retry({ fault, retry }: { fault: Fault; retry: () => void }) {
  const [waiting, wait] = useState(!!fault.at);
  useEffect(() => {
    if (!fault.at) return;
    const id = setTimeout(
      () => wait(false),
      Math.min(Math.max(0, fault.at - Date.now()), 2 ** 31 - 1),
    );
    return () => clearTimeout(id);
  }, [fault]);
  return (
    <button
      type="button"
      className="text-link"
      aria-disabled={waiting || undefined}
      onClick={() => !waiting && retry()}
    >
      <RefreshCw size={14} aria-hidden="true" />
      {waiting ? "Retry in a moment" : "Try again"}
    </button>
  );
}

export function CollectionsPart({
  collections,
  reload,
}: {
  collections: Collections;
  reload: () => void;
}) {
  const { live, state, lapsed, start, stop, choose, retry } = collections;
  if (!live) return null;
  const { busy, groups, node, source, skipped, fault } = state ?? {};
  const on = !!state || lapsed;
  return (
    <div className="collections-part">
      <label className="check-row">
        <input
          type="checkbox"
          checked={on}
          onChange={() => (on ? stop() : start())}
        />
        <span>
          Preview armor from Collections
          <small>
            Adds pieces you could pull from Collections, one group at a time.
            You’d have to get them in game before you can use them in a draft.
          </small>
        </span>
      </label>
      {on && (
        <div className="collections-body">
          {lapsed && (
            <p className="gold">
              Your inventory was refreshed, so Collections has to be checked
              again.{" "}
              <button type="button" className="text-link" onClick={start}>
                Check again
              </button>
            </p>
          )}
          {groups && groups.length > 0 && (
            <div className="pref-row">
              <span>Group</span>
              <Select
                label="Collections group"
                value={String(node ?? "")}
                onChange={(n) => n && choose(Number(n))}
              >
                <option value="">Choose a group</option>
                {groups.map((g) => (
                  <option key={g.nodeHash} value={g.nodeHash}>
                    {g.name} ({g.count})
                  </option>
                ))}
              </Select>
            </div>
          )}
          <p className="quiet" role="status">
            {busy
              ? node
                ? "Checking this group…"
                : "Finding armor groups…"
              : fault
                ? ""
                : source && skipped
                  ? (source.rolls.length
                      ? plural(source.rolls.length, "piece") +
                        " added to the search."
                      : "Nothing in this group can be used.") +
                    (skippedText(skipped)
                      ? " Skipped: " + skippedText(skipped) + "."
                      : "")
                  : groups && !groups.length
                    ? "No armor groups found for this Guardian."
                    : ""}
          </p>
          {fault && (
            <div className="collections-fault" role="alert">
              <p className="negative">{fault.text}</p>
              {fault.fix === "connect" ? (
                <a href="/api/auth/login" className="text-link">
                  Reconnect
                </a>
              ) : fault.fix === "refresh" ? (
                <button type="button" className="text-link" onClick={reload}>
                  Refresh inventory
                </button>
              ) : (
                <Retry key={fault.at} fault={fault} retry={retry} />
              )}
              <button type="button" className="text-link" onClick={stop}>
                Search owned armor only
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
