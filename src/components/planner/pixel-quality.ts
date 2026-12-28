// Block size, and the pace of a calm and of a lively scene, from best to
// worst. Fluid motion goes first, then density, then the calm pace.
export const levels = [
  { scale: 1, frame: 1000 / 30, quick: 1000 / 60 },
  { scale: 1, frame: 1000 / 30, quick: 1000 / 30 },
  { scale: 1.5, frame: 1000 / 30, quick: 1000 / 30 },
  { scale: 2, frame: 1000 / 30, quick: 1000 / 30 },
  { scale: 2, frame: 1000 / 15, quick: 1000 / 30 },
  { scale: 2.5, frame: 1000 / 8, quick: 1000 / 15 },
];
const batch = 15;
const settle = 4000;
// So many late answers without one on time mean the scene holds the page up.
const stuck = 60;

export type Quality = ReturnType<typeof createQuality>;

// Picks the best level the graphics card can keep up with. It drops after two
// slow batches of frames and climbs after a long easy stretch. Each climb that
// fails doubles the wait for the next one, so the picture cannot flicker.
export function createQuality(software = false) {
  // Without a graphics card the browser copies every frame through the page,
  // so more frames would hold the page up however quickly they are drawn.
  const best = software ? 4 : 0;
  let level = best;
  let total = 0;
  let count = 0;
  let slow = 0;
  let held = 0;
  let quickly = false;
  let easy: number | undefined;
  let climbed = false;
  let wait = 10_000;
  let rest = 0;

  function clear() {
    total = count = slow = 0;
    easy = undefined;
  }
  function move(to: number) {
    level = to;
    clear();
    return true;
  }
  // Ignores the next moments, when other work keeps the card busy too.
  function hold(ms = settle, now = performance.now()) {
    rest = Math.max(rest, now + ms);
    clear();
  }
  // Takes how long the card needed for one frame, and whether the page was free
  // to notice in time. Says whether the level changed.
  function judge(
    cost: number,
    lively: boolean,
    fair = true,
    now = performance.now(),
  ) {
    if (now < rest) return false;
    held = fair ? 0 : held + 1;
    if (held && held < stuck) return false;
    const { scale, frame, quick } = levels[level];
    // Only the first level has a faster pace to give up.
    const fast = lively && !level;
    if (fast !== quickly) {
      quickly = fast;
      total = count = slow = 0;
    }
    total += cost;
    if (++count < batch) return false;
    const mean = total / count;
    total = count = 0;
    if (mean > (fast ? quick : frame) * 1.2) {
      easy = undefined;
      if (++slow < 2 || level === levels.length - 1) return false;
      if (climbed) wait *= 2;
      climbed = false;
      // Calm frames gain nothing from the second level.
      return move(level || fast ? level + 1 : 2);
    }
    slow = 0;
    if (level === best) return false;
    // Smaller blocks cost more. Climb only if the next level should fit.
    const next = levels[level - 1];
    const room = level === 1 ? next.quick : next.frame;
    if (mean * (scale / next.scale) ** 2 > room * 0.9) {
      easy = undefined;
      return false;
    }
    easy ??= now;
    if (now - easy < wait) return false;
    climbed = true;
    return move(level - 1);
  }
  function reset(now = performance.now()) {
    level = best;
    wait = 10_000;
    climbed = false;
    hold(settle, now);
  }
  return {
    judge,
    hold,
    reset,
    get level() {
      return level;
    },
  };
}
