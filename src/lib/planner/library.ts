import { z } from "zod";
import type { LibraryEntry, Draft, Item } from "./model";
import { selectedOption } from "./model";

const record = z.record(z.string(), z.string());
const schema = z.array(
  z.looseObject({
    id: z.string(),
    character: z.string(),
    saved: z.string(),
    names: record,
    hashes: z.record(z.string(), z.number()),
    version: z.string(),
    rules: z.number(),
    subclass: z.string().optional(),
    draft: z.looseObject({
      name: z.string(),
      selected: record,
      pins: z.array(z.string()),
      excluded: z.array(z.string()),
      targets: z.array(z.number().int().min(0).max(200)).length(6),
      priority: z.number().int().min(0).max(5),
      ranking: z.enum(["stat", "edits", "energy"]).optional(),
      sets: z.record(z.string(), z.number()),
      allowMods: z.boolean(),
      mods: z.record(
        z.string(),
        z.array(z.looseObject({ index: z.number(), hash: z.number() })),
      ),
    }),
  }),
);
export function loadLibrary(value: string | null): LibraryEntry[] {
  const parsed = schema.parse(JSON.parse(value ?? "[]"));
  if (new Set(parsed.map((e) => e.id)).size !== parsed.length)
    throw Error("Duplicate saved build identifier");
  return parsed;
}

export function sameDraft(a: Draft, b: Draft) {
  const canonical = (d: Draft) =>
    JSON.stringify(d, (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
    );
  return canonical(a) === canonical(b);
}

export function snapshot(
  id: string,
  draft: Draft,
  selected: Item[],
  character: string,
  version: string,
  subclass?: string,
): LibraryEntry {
  return {
    id,
    character,
    draft,
    saved: new Date().toISOString(),
    version,
    rules: 1,
    subclass,
    names: Object.fromEntries(selected.map((i) => [i.id, i.name])),
    hashes: Object.fromEntries(selected.map((i) => [i.id, i.itemHash])),
  };
}
// v1 sample instances used local numeric aliases. Never rewrite an account plug.
const oldModIds = [
  [1703647492, 2532323436, 1237786518, 4021790309, 350061697, 2639422088],
  [4183296050, 1180408010, 4204488676, 1435557120, 2724608735, 4287799666],
];
export function restore(entry: LibraryEntry, items: Item[]) {
  const missing: string[] = [];
  const selected = { ...entry.draft.selected };
  const mods = { ...entry.draft.mods };
  for (const [slot, id] of Object.entries(selected)) {
    const item = items.find(
      (i) =>
        i.id === id && i.itemHash === entry.hashes[id] && i.slotName === slot,
    );
    if (id.startsWith("sample-") && mods[id])
      mods[id] = mods[id].map((m) => {
        const n = m.hash - 1000;
        const hash =
          oldModIds[n % 20 === 5 ? 0 : n % 20 === 10 ? 1 : -1]?.[
            Math.floor(n / 20)
          ];
        return hash ? { ...m, hash } : m;
      });
    if (!item || !selectedOption(item, mods[id])) {
      missing.push(entry.names[id] ?? slot);
      delete selected[slot];
      delete mods[id];
    }
  }
  return {
    draft: {
      ...entry.draft,
      selected,
      mods,
      pins: entry.draft.pins.filter((id) =>
        Object.values(selected).includes(id),
      ),
    },
    missing,
  };
}
