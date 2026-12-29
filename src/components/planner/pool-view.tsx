import { useRef, useState, type ReactNode } from "react";
import type { ArmorCandidate, armorPool } from "@/lib/planner/armor-pool";
import { SLOTS, type Item } from "@/lib/planner/model";
import { Face } from "./exotic-picker";
import { useEscape } from "./parts";
import { listed } from "./stat-check";

type Pool = ReturnType<typeof armorPool>;
type Source = ArmorCandidate["source"];
type Reason = NonNullable<ArmorCandidate["reason"]>;

// Postmaster gear never takes part, so it is listed with what is left out.
const columns: [Source, string, string][] = [
  ["equipped", "Worn", "Equipped"],
  ["carried", "Bags", "Carried"],
  ["vault", "Vault", "Vault"],
  ["otherGuardian", "Others", "On other Guardians"],
  ["collections", "Collect.", "Collections previews"],
];
const reasons: [Reason, string, string][] = [
  [
    "postmaster",
    "In the Postmaster",
    "Collect these in game, then refresh to include them.",
  ],
  [
    "stats",
    "Missing stat readings",
    "Bungie hasn’t sent a stat your goals need. Refresh to check again.",
  ],
  [
    "identity",
    "Can’t be told apart",
    "Bungie sent conflicting copies. Refresh to check again.",
  ],
  ["excluded", "Excluded by you", "Change this in the piece’s details."],
  [
    "filtered",
    "Tagged Slop or changed",
    "Remove the Slop tag to include a piece, or choose a changed copy again.",
  ],
  ["pin", "Slot is pinned", "Another piece is pinned in this slot."],
  ["exotic", "Ruled out by your Exotic", "Only the required Exotic fits."],
  [
    "unavailable",
    "Equip restrictions",
    "Vault armor is included. These copies have a restriction or need another check.",
  ],
  ["class", "For other classes", "Another class wears these."],
];
const pieces = (n: number) => n + (n === 1 ? " piece" : " pieces");

const said: Record<Source, string> = {
  equipped: "equipped",
  carried: "carried",
  vault: "in the Vault",
  otherGuardian: "on other Guardians",
  postmaster: "in the Postmaster",
  collections: "previewed from Collections",
};
// Slots without a single usable piece. No search can fill those.
export const emptySlots = ({ rows }: Pool) =>
  SLOTS.filter(
    (slot) => !rows.some((r) => !r.reason && r.item.slotName === slot),
  );

// What a search would look at right now, in words.
export function SearchScope({
  pool,
  partial,
  sample,
  syncedAt,
  blocked,
  children,
}: {
  pool: Pool;
  partial: boolean;
  sample: boolean;
  syncedAt?: string;
  // Something stops the search, so nothing would be looked at.
  blocked: boolean;
  children?: ReactNode;
}) {
  const { rows } = pool;
  const usable = rows.filter((r) => !r.reason);
  const from = columns.flatMap(([source]) => {
    const n = usable.filter((r) => r.source === source).length;
    return n ? [n + " " + said[source]] : [];
  });
  const left = reasons.flatMap(([reason, name]) => {
    const n = rows.filter((r) => r.reason === reason).length;
    return n ? [name + " (" + n + ")"] : [];
  });
  if (!rows.some((r) => r.roll)) left.push("Collections");
  return (
    <section className="scope" aria-label="Search scope" tabIndex={-1}>
      <h3>What gets searched</h3>
      <dl>
        <div>
          <dt>Searched</dt>
          <dd>
            {blocked
              ? "Nothing yet. The note by Optimize says why."
              : from.length
                ? pieces(usable.length) + ": " + listed(from)
                : "No armor"}
          </dd>
        </div>
        {left.length > 0 && (
          <div>
            <dt>Left out</dt>
            <dd>
              <ul role="list">
                {left.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        <div>
          <dt>Inventory</dt>
          <dd className={partial ? "gold" : undefined}>
            {sample
              ? "Sample data, not your account"
              : partial
                ? "Partial sync, so some armor can be missing"
                : "Full sync"}
            {!sample &&
              syncedAt &&
              " · " +
                new Date(syncedAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
            {children}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function PoolView({
  pool,
  identify,
  partial,
  startOpen,
}: {
  pool: Pool;
  identify: (i: Item) => string;
  // Bungie left something out of this sync.
  partial: boolean;
  startOpen?: boolean;
}) {
  const [shown, show] = useState<Reason>();
  const { rows } = pool;
  const usable = rows.filter((r) => !r.reason);
  const owned = rows.filter((r) => !r.roll);
  const used = usable.filter((r) => !r.roll).length;
  const heads = columns.filter(
    ([source]) =>
      source !== "collections" || rows.some((r) => r.source === source),
  );
  const single = SLOTS.filter(
    (slot) => usable.filter((r) => r.item.slotName === slot).length === 1,
  );
  const none = emptySlots(pool);
  const why = reasons.flatMap(([reason, name, note]) => {
    const list = rows.filter((r) => r.reason === reason);
    return list.length ? [{ reason, name, note, list }] : [];
  });
  const open = why.find((w) => w.reason === shown);
  const restrictions = new Map<string, number>();
  if (open?.reason === "unavailable") {
    for (const { restriction } of open.list) {
      if (restriction)
        restrictions.set(restriction, (restrictions.get(restriction) ?? 0) + 1);
    }
  }
  const [inside, enter] = useState(false);
  const chips = useRef<HTMLDivElement>(null);
  useEscape(inside && !!open, () => {
    chips.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
    show(undefined);
  });
  const others = owned.filter((r) => r.reason === "class").length;
  return (
    <details
      className="fold pool"
      open={startOpen}
      onFocus={() => enter(true)}
      onBlur={() => enter(false)}
    >
      <summary>
        Armor searched{" "}
        <small>
          {pool.error ? (
            "Can’t search yet"
          ) : (
            <>
              {used} of {pieces(owned.length - others)} you own
              {usable.length > used &&
                " · " + (usable.length - used) + " from Collections"}
            </>
          )}
        </small>
      </summary>
      <p className="quiet">
        Searches all Guardians and the Vault. Planning a piece doesn’t move it.
        Each result respects set requirements and the one Exotic limit.
      </p>
      {partial && (
        <p className="gold">
          Bungie hasn’t sent your whole inventory yet, so some armor can be
          missing here.
        </p>
      )}
      {none.length > 0 && (
        <p className="negative">Nothing usable for {listed(none)}.</p>
      )}
      {single.length > 0 && (
        <p className="gold">
          Only one choice for {listed(single)}, so{" "}
          {single.length === 1 ? "that slot is" : "those slots are"} fixed.
        </p>
      )}
      <table className="diff">
        <thead>
          <tr>
            <th scope="col">Slot</th>
            {heads.map(([source, short, long]) => (
              <th scope="col" key={source} title={long} aria-label={long}>
                {short}
              </th>
            ))}
            <th scope="col">Total</th>
            <th scope="col">Left out</th>
          </tr>
        </thead>
        <tbody>
          {SLOTS.map((slot) => {
            const here = rows.filter((r) => r.item.slotName === slot);
            const count = here.filter((r) => !r.reason).length;
            return (
              <tr key={slot} data-low={count < 2 || undefined}>
                <th scope="row">{slot}</th>
                {heads.map(([source]) => {
                  const n = here.filter(
                    (r) => r.source === source && !r.reason,
                  ).length;
                  return (
                    <td key={source} className={n ? undefined : "quiet"}>
                      {n}
                    </td>
                  );
                })}
                <td>
                  <b>{count}</b>
                </td>
                <td className="quiet">
                  {here.filter((r) => r.reason && r.reason !== "class").length}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {why.length > 0 && (
        <>
          <h4>Left out, and why</h4>
          <div className="pool-reasons" ref={chips}>
            {why.map((w) => (
              <button
                key={w.reason}
                type="button"
                className="chip"
                aria-pressed={shown === w.reason}
                onClick={() => show(shown === w.reason ? undefined : w.reason)}
              >
                {w.name} <b>{w.list.length}</b>
              </button>
            ))}
          </div>
        </>
      )}
      {open && (
        <section aria-label={open.name}>
          <p className="quiet">{open.note}</p>
          {restrictions.size > 0 && (
            <p>
              {Array.from(
                restrictions,
                ([label, n]) => label + " (" + n + ")",
              ).join(" · ")}
            </p>
          )}
          <ul className="piece-list pool-list" role="list" tabIndex={0}>
            {open.list.map((r, i) => (
              <li key={r.id + i}>
                <Face icon={r.item.icon} rarity={r.item.rarity} />
                <div>
                  <strong>{r.item.name}</strong>
                  <small>
                    {r.item.slotName} ·{" "}
                    {r.roll ? "Collections" : identify(r.item)}
                    {r.missingStats && " · No " + listed(r.missingStats)}
                  </small>
                  {r.restriction && <small>{r.restriction}</small>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </details>
  );
}
