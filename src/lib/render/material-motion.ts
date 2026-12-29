// A single phase for all armor, including pieces loaded after a swap. The
// shader's offsets travel an integer number of tiles during one cycle.
const cycleMs = 48_000;
const intervalMs = 1000 / 30;

// The item viewer unmounts its dialog as it closes. Its later "toggle"
// event can fire on a detached node and never reach the document. Listen
// before the change, then read the final state after the DOM commit.
export function watchDialogs(update: () => void) {
  let request: number | undefined;
  function changing(event: Event) {
    if (!(event.target instanceof HTMLDialogElement) || request !== undefined)
      return;
    request = requestAnimationFrame(() => {
      request = undefined;
      update();
    });
  }
  document.addEventListener("beforetoggle", changing, true);
  return () => {
    document.removeEventListener("beforetoggle", changing, true);
    if (request !== undefined) cancelAnimationFrame(request);
  };
}

export function materialMotion(draw: () => void) {
  const phase = { value: 0 };
  let request: number | undefined;
  let last: number | undefined;
  let moving = false;
  let dirty = false;
  let disposed = false;

  function schedule() {
    if (!disposed && request === undefined)
      request = requestAnimationFrame(frame);
  }

  function frame(now: number) {
    request = undefined;
    if (disposed) return;
    // Camera and pose changes get the next frame, even at high refresh
    // rates. Only the ambient material pass is limited to 30 fps.
    const elapsed = last === undefined ? 0 : now - last;
    if (
      dirty ||
      (moving && (last === undefined || elapsed >= intervalMs - 0.5))
    ) {
      if (moving) {
        phase.value = (phase.value + Math.min(elapsed, 100) / cycleMs) % 1;
        last = now;
      }
      dirty = false;
      draw();
    }
    if (moving) schedule();
  }

  return {
    phase,
    render() {
      dirty = true;
      schedule();
    },
    animate(enabled: boolean) {
      if (enabled === moving) return;
      moving = enabled;
      last = undefined;
      if (moving) schedule();
      else if (!dirty && request !== undefined) {
        cancelAnimationFrame(request);
        request = undefined;
      }
    },
    dispose() {
      disposed = true;
      if (request !== undefined) cancelAnimationFrame(request);
      request = undefined;
    },
  };
}
