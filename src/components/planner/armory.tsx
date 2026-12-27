import { useState, useEffect } from "react";
import { Search } from "lucide-react";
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
  items,
  identify,
  owned,
}: {
  initial: string;
  draft: Draft;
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
  return (
    <section className="inventory arsenal full catalog">
      <div className="search-row">
        <label className="finder">
          <Search size={16} />
          <input
            aria-label="Search Armory"
            type="search"
            placeholder="Name, weapon type, hash…"
            value={q}
            maxLength={100}
            onChange={(e) => {
              query(e.target.value);
              page(0);
            }}
          />
        </label>
        <label className="finder">
          <input
            aria-label="Find roll"
            type="search"
            value={perks}
            maxLength={160}
            placeholder="Find roll · e.g. Explosive Payload, Firefly"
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
      <p className="quiet">
        Public definitions · Find up to four perks separated by commas. Matches
        use distinct sockets in the manifest pool. Drop eligibility can vary.
      </p>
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
        <div className="blank">
          Couldn’t load Armory.{" "}
          <button className="outline" onClick={search.retry}>
            Retry
          </button>
        </div>
      ) : !list ? (
        <p role="status">Searching definitions…</p>
      ) : (
        <>
          <div className="line-title">
            <h3>{list.count.toLocaleString("en")} definitions</h3>
            <small>{list.version}</small>
          </div>
          {!list.count && (
            <div className="blank">
              No matching definitions.{" "}
              <button
                className="text-link"
                onClick={() => {
                  query("");
                  filter("");
                  choose("");
                  page(0);
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          <div className="catalog-grid">
            {list.results.map((i) => {
              const count = items.filter((a) => a.itemHash === i.hash).length;
              return (
                <button key={i.hash} onClick={() => open(i.hash)}>
                  <GameImage path={i.icon} />
                  <span>
                    <small>
                      {i.type} · {i.damage ?? i.slot}
                    </small>
                    <strong className={i.rarity === "Exotic" ? "gold" : ""}>
                      {i.name}
                    </strong>
                    <small>
                      #{i.hash}
                      {count ? " · " + count + " copies" : ""}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          {list.count > 40 && (
            <div className="buttons">
              <button
                className="outline"
                disabled={!offset}
                onClick={() => page(offset - 40)}
              >
                Previous
              </button>
              {offset + 1}–{offset + list.results.length}
              <button
                className="outline"
                disabled={list.count <= offset + 40}
                onClick={() => page(offset + 40)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
