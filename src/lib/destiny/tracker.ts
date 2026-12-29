import type { DestinyProfileResponse, NormalizedSocket } from "./inventory";
import { enabledData } from "./profile-coverage";

// Public DestinyObjectiveDefinition.progressDescription and tracker pairs.
// An inactive alternative's progress belongs to a different counter.
const trackers: Record<number, [number, string]> = {
  2302094943: [2579044636, "Enemies Defeated"],
  38912240: [74070459, "Crucible Opponents Defeated"],
};
export function installedTracker(
  profile: DestinyProfileResponse,
  id: string | undefined,
  sockets: NormalizedSocket[],
) {
  if (!id) return;
  const socket = sockets.find(
    (s) => s.isEnabled && s.isVisible && trackers[s.plugHash],
  );
  if (!socket) return;
  const [hash, label] = trackers[socket.plugHash];
  const list = enabledData(profile.itemComponents?.plugObjectives)?.[id]
    ?.objectivesPerPlug?.[socket.plugHash];
  const matches = Array.isArray(list)
    ? list.filter((o) => o?.objectiveHash === hash && o.visible !== false)
    : [];
  const count = matches.length === 1 ? matches[0].progress : undefined;
  if (count != null && Number.isSafeInteger(count) && count >= 0)
    return { index: socket.index, label, count };
}
