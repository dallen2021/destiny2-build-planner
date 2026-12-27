import { useState, useEffect } from "react";
import { Crosshair, Search } from "lucide-react";
import type { catalogSearch, catalogDetail } from "@/lib/planner/catalog";
import type { Item, Draft } from "@/lib/planner/model";
import { game } from "@/lib/planner/gear";
import { parseRoll, rollLink } from "@/lib/planner/roll-link";
import { Inspector } from "./inspection";
import { GameImage, Select } from "./parts";

type SearchPage = ReturnType<typeof catalogSearch>;
type Detail = NonNullable<ReturnType<typeof catalogDetail>>;
function useLookup<T>(key: string) {
  const [answer, set] = useState<{ key: string; data?: T; error?: boolean }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!key) return;
    const abort = new AbortController();
    const id = setTimeout(
      async () => {
        try {
          const res = await fetch("/api/destiny/catalog?" + key, {
            signal: abort.signal,
          });
          if (!res.ok) throw Error();
          const data = await res.json();
          if (!abort.signal.aborted) set({ key, data });
        } catch {
          if (!abort.signal.aborted) set({ key, error: true });
        }
      },
      key.startsWith("hash=") ? 0 : 200,
    );
    return () => {
      clearTimeout(id);
      abort.abort();
    };
  }, [key, attempt]);
  return {
    answer: answer?.key === key ? answer : undefined,
    retry: () => {
      set(undefined);
      retry((n) => n + 1);
    },
  };
}
export function Armory({
  initial,
  draft,
  gear,
  items,
  identify,
  owned,
}: {
  initial: string;
  draft: Draft;
  gear: Item[];
  items: Item[];
  identify: (i: Item) => string;
  owned: (i: Item) => void;
}) {
  const [q, query] = useState(initial);
  const [perks, filter] = useState("");
  const [kind, choose] = useState("");
  const [offset, page] = useState(0);
  const [params, visit] = useState<URLSearchParams>();
  useEffect(() => {
    const read = () => visit(new URLSearchParams(location.search));
    const timer = setTimeout(read, 0);
    window.addEventListener("popstate", read);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", read);
    };
  }, []);
  const hash = params?.get("item");
  const search = useLookup<SearchPage>(
    new URLSearchParams({ q, kind, perks, offset: String(offset) }).toString(),
  );
  const entry = useLookup<Detail>(
    hash ? "hash=" + encodeURIComponent(hash) : "",
  );
  const list = search.answer?.data;
  const data = entry.answer?.data;
  const roll =
    data && params ? parseRoll(params, data.item, data.version) : null;
  function open(h: number) {
    const url = rollLink(h, [], game.version);
    if (hash) history.replaceState({ ...history.state }, "", url);
    else history.pushState({ ...history.state, armory: true }, "", url);
    visit(new URLSearchParams(location.search));
  }
  function close() {
    if (history.state?.armory) history.back();
    else {
      history.replaceState({ ...history.state }, "", "/?view=catalog");
      visit(new URLSearchParams());
    }
  }
  function turn(next: number) {
    page(next);
    window.scrollTo(0, 0);
  }
  const asked = perks
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <section className="arsenal catalog" aria-label="Armory">
      <div className="browser-tools">
        <div className="search-row">
          <label className="finder">
            <Search size={16} aria-hidden="true" />
            <input
              aria-label="Search Armory"
              type="search"
              placeholder="Name, type or hash"
              value={q}
              maxLength={100}
              onChange={(e) => {
                query(e.target.value);
                page(0);
              }}
            />
          </label>
          <label className="finder">
            <Crosshair size={16} aria-hidden="true" />
            <input
              aria-label="Find roll"
              aria-describedby="roll-help"
              type="search"
              value={perks}
              maxLength={160}
              placeholder="Perks, e.g. Explosive Payload, Firefly"
              onChange={(e) => {
                filter(e.target.value);
                page(0);
              }}
            />
          </label>
          <Select
            label="Item type"
            value={kind}
            onChange={(v) => {
              choose(v);
              page(0);
            }}
          >
            <option value="">All gear</option>
            <option value="weapon">Weapons</option>
            <option value="armor">Armor</option>
          </Select>
        </div>
        {asked.length > 1 && (
          <div className="chips">
            <span>Must roll together:</span>
            {asked.slice(0, 4).map((p, i) => (
              <span className="chip" key={i}>
                {p}
              </span>
            ))}
            {asked.length > 4 && (
              <span className="negative">Only the first four are used.</span>
            )}
          </div>
        )}
        <p className="quiet" id="roll-help">
          Every public weapon and armor definition. Separate up to four perks
          with commas. A match means the perks fit in different sockets, not
          that the roll can drop.
        </p>
      </div>
      {hash && !data && (
        <div role="status" className="notice">
          {entry.answer?.error ? "Definition unavailable" : "Loading item…"}
          {entry.answer?.error && <button onClick={entry.retry}>Retry</button>}
          <button onClick={close}>Close</button>
        </div>
      )}
      {data && roll === null && (
        <div className="notice" role="alert">
          Roll unavailable for this manifest version.
          <button onClick={() => open(data.item.itemHash)}>
            View base item
          </button>
          <button onClick={close}>Close</button>
        </div>
      )}
      {data && roll && (
        <Inspector
          key={data.item.itemHash}
          item={data.item}
          draft={draft}
          gear={gear}
          all={items}
          identify={identify}
          close={close}
          catalog={{
            open,
            versions: data.versions,
            roll,
            owned,
            onRoll: (mods) =>
              history.replaceState(
                { ...history.state },
                "",
                rollLink(data.item.itemHash, mods, data.version),
              ),
          }}
        />
      )}
      {search.answer?.error ? (
        <div className="blank" role="alert">
          <h3>Couldn’t load the Armory</h3>
          <p>Check your connection and try again.</p>
          <button className="ghost" onClick={search.retry}>
            Retry
          </button>
        </div>
      ) : !list ? (
        <p className="searching" role="status">
          Searching definitions…
        </p>
      ) : (
        <>
          <div className="rule">
            <h2 role="status">
              {list.count.toLocaleString("en")}{" "}
              {list.count === 1 ? "definition" : "definitions"}
            </h2>
            <span>Manifest {list.version.split("-")[0]}</span>
          </div>
          {!list.count && (
            <div className="blank">
              <h3>No matching definitions</h3>
              <p>Check the spelling, or search with fewer perks.</p>
              <button
                className="ghost"
                onClick={() => {
                  query("");
                  filter("");
                  choose("");
                  page(0);
                }}
              >
                Clear all
              </button>
            </div>
          )}
          <div className="catalog-grid">
            {list.results.map((i) => {
              const count = items.filter((a) => a.itemHash === i.hash).length;
              return (
                <button key={i.hash} onClick={() => open(i.hash)}>
                  <span
                    className="tile-icon"
                    data-rarity={i.rarity.toLowerCase()}
                  >
                    <GameImage path={i.icon} className="tile-face" />
                  </span>
                  <span className="cell-info">
                    <strong data-exotic={i.rarity === "Exotic" || undefined}>
                      {i.name}
                    </strong>
                    <small>
                      {i.damage && (
                        <GameImage path={game.damage[i.damage]?.icon} />
                      )}
                      {[i.type, i.damage ?? i.slot]
                        .filter((t, n, all) => t && all.indexOf(t) === n)
                        .join(" · ")}
                    </small>
                    <small>
                      #{i.hash}
                      {count > 0 && (
                        <span className="ice">
                          {" "}
                          · {count} {count === 1 ? "copy" : "copies"} owned
                        </span>
                      )}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          {list.count > 40 && (
            <nav className="pages" aria-label="Results pages">
              <button
                className="ghost"
                disabled={!offset}
                onClick={() => turn(offset - 40)}
              >
                Previous
              </button>
              <span>
                {offset + 1}–{offset + list.results.length} of{" "}
                {list.count.toLocaleString("en")}
              </span>
              <button
                className="ghost"
                disabled={list.count <= offset + 40}
                onClick={() => turn(offset + 40)}
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
