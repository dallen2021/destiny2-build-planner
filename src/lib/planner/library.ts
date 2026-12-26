import { z } from "zod";
import type { LibraryEntry, Draft, Item } from "./model";
import { selectedOption } from "./model";

const record = z.record(z.string(), z.string());
const schema = z.array(
  z.object({
    id: z.string(),
    character: z.string(),
    saved: z.string(),
    names: record,
    hashes: z.record(z.string(), z.number()),
    version: z.string(),
    rules: z.number(),
    subclass: z.string().optional(),
    draft: z.object({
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
        z.array(z.object({ index: z.number(), hash: z.number() })),
      ),
    }),
  }),
);
export function loadLibrary(value: string | null): LibraryEntry[] {
  return schema.parse(JSON.parse(value ?? "[]"));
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
export function restore(entry: LibraryEntry, items: Item[]) {
  const missing: string[] = [];
  const selected = { ...entry.draft.selected };
  const mods = { ...entry.draft.mods };
  for (const [slot, id] of Object.entries(selected)) {
    const item = items.find(
      (i) =>
        i.id === id && i.itemHash === entry.hashes[id] && i.slotName === slot,
    );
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
