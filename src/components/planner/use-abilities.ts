import { useEffect, useState } from "react";

type Chunk = typeof import("./abilities");
// The ability catalog is a quarter of a megabyte. It loads after the page.
export function useAbilityChunk(wanted: boolean) {
  const [chunk, setChunk] = useState<Chunk>();
  // The bundler remembers a failed download, so only a reload gets a new one.
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!wanted || chunk || failed) return;
    let live = true;
    import("./abilities").then(
      (loaded) => live && setChunk(loaded),
      () => live && fail(true),
    );
    return () => {
      live = false;
    };
  }, [wanted, chunk, failed]);
  return { chunk, failed };
}
