// Save only on an explicit edit. A second tab must never silently erase an
// updated library, or replace a damaged document with an empty array.
export function readLocal(storage: Storage, legacy: string) {
  const key = legacy.replace(":v1:", ":v2:");
  const latest = storage.getItem(key);
  const initial = latest ?? storage.getItem(legacy);
  let expected = initial;
  let migrated = latest !== null;
  return {
    initial,
    save(next: unknown) {
      if (
        storage.getItem(key) !== (migrated ? expected : null) ||
        (!migrated && storage.getItem(legacy) !== expected)
      )
        throw Error("Local data changed");
      const encoded = JSON.stringify(next);
      storage.setItem(key, encoded);
      expected = encoded;
      migrated = true;
    },
  };
}
