import { useCallback, useEffect, useState } from "react";

type Chunk = typeof import("./abilities");
// The ability catalog is a quarter of a megabyte. It loads after the page.
export function useAbilityChunk(wanted: boolean) {
  const [chunk, setChunk] = useState<Chunk>();
  const [failed, fail] = useState(false);
  const load = useCallback(
    () =>
      import("./abilities").then(
        (loaded) => {
          setChunk(loaded);
          fail(false);
        },
        () => fail(true),
      ),
    [],
  );
  useEffect(() => {
    if (wanted && !chunk) void load();
  }, [wanted, chunk, load]);
  return { chunk, failed, retry: load };
}
