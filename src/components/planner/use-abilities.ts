import { useEffect, useState } from "react";

type Chunk = typeof import("./abilities");
// Defer speculative work on a fresh planner. A stored plan or a request to
// open the editor always takes precedence over the idle callback.
export function useAbilityChunk(wanted: boolean, urgent = true) {
  const [chunk, setChunk] = useState<Chunk>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!wanted || chunk || failed) return;
    let live = true;
    let task: number | undefined;
    function load() {
      if (!live) return;
      import("./abilities").then(
        (loaded) => live && setChunk(loaded),
        () => live && fail(true),
      );
    }
    function schedule() {
      if (!urgent && document.hidden) return;
      document.removeEventListener("visibilitychange", schedule);
      if (!urgent && typeof window.requestIdleCallback === "function")
        task = window.requestIdleCallback(load, { timeout: 450 });
      else load();
    }
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", schedule);
      if (task !== undefined) window.cancelIdleCallback(task);
    };
  }, [wanted, urgent, chunk, failed]);
  return { chunk, failed };
}
