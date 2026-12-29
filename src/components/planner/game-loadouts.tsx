import { useMemo } from "react";
import type {
  CharacterSummary,
  NormalizedDestinyItem as Item,
} from "@/lib/destiny/inventory";
import { indexItemCopies } from "@/lib/destiny/item-copies";
import { GameImage } from "./parts";

export function GameLoadouts({
  characters,
  items,
  partial,
}: {
  characters: CharacterSummary[];
  items: Item[];
  partial?: boolean;
}) {
  const copies = useMemo(() => indexItemCopies(items), [items]);
  return (
    <section className="live-loadouts">
      <h3>In-game loadouts</h3>
      <p>
        Read only ·{" "}
        {partial
          ? "Incomplete sync. Some gear may be missing."
          : "Gear from your latest sync. Saved plugs and cosmetics may differ."}
      </p>
      {characters.map((c) => (
        <div key={c.id}>
          <h4>{c.className}</h4>
          {c.gameLoadouts == null ? (
            <p>Loadouts unavailable from Bungie.</p>
          ) : !c.gameLoadouts.length ? (
            <p>No loadouts reported.</p>
          ) : (
            c.gameLoadouts.map((row) => (
              <details key={row.slot}>
                <summary>
                  {row.icon && <GameImage path={row.icon} />}Loadout {row.slot}
                  {row.name && " · " + row.name}
                </summary>
                <ul>
                  {row.gear.map((key, index) => {
                    const item = copies.get(key);
                    return (
                      <li key={index}>
                        {item ? (
                          <>
                            <GameImage path={item.icon} />
                            <span>
                              {item.name}
                              <small>
                                {item.slotName} · {item.location}
                              </small>
                            </span>
                          </>
                        ) : (
                          "Item unavailable in this sync"
                        )}
                      </li>
                    );
                  })}
                </ul>
                {row.missing > 0 && (
                  <p>{row.missing} empty or unresolved slots</p>
                )}
              </details>
            ))
          )}
        </div>
      ))}
    </section>
  );
}
