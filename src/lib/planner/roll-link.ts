import { validRoll } from "./gear";
import type { Item, Mod } from "./model";

export function parseRoll(
  params: URLSearchParams,
  item: Item,
  version: string,
) {
  if (
    ["item", "v", "roll"].some((key) => params.getAll(key).length > 1) ||
    (params.has("item") && params.get("item") !== String(item.itemHash))
  )
    return null;
  const text = params.get("roll");
  if (!text) return [];
  if (
    params.get("v") !== version ||
    text.length > 512 ||
    !/^\d+-\d+(,\d+-\d+)*$/.test(text)
  )
    return null;
  const choices = text.split(",").map((pair) => {
    const [index, hash] = pair.split("-").map(Number);
    return { index, hash };
  });
  if (!validRoll(item, choices)) return null;
  // Enhanced previews must name their exact public definition. Never
  // interpret one against an owned copy, even if it has the same plug.
  if (
    (item.location !== "catalog" || !params.has("item")) &&
    choices.some(
      (c) =>
        item.sockets
          .find((s) => s.index === c.index)
          ?.reusablePlugs.find((p) => p.plugHash === c.hash)?.enhanced,
    )
  )
    return null;
  return choices;
}
export function rollLink(hash: number, mods: Mod[], version: string) {
  const p = new URLSearchParams({
    view: "catalog",
    item: String(hash),
    v: version,
  });
  if (mods.length)
    p.set("roll", mods.map((c) => c.index + "-" + c.hash).join(","));
  return "/?" + p.toString();
}
