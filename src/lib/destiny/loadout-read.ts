import type {
  DestinyDefinitionBundle,
  DestinyProfileResponse,
} from "./inventory";
import { enabledData } from "./profile-coverage";

export type GameLoadout = {
  slot: number;
  name?: string;
  icon?: string;
  gear: string[];
  missing: number;
};

// A loadout index is scoped to one Guardian. Keep empty positions as gaps,
// and never copy socket choices into a draft or an exported saved build.
export function gameLoadouts(
  profile: DestinyProfileResponse,
  id: string,
  defs: DestinyDefinitionBundle,
) {
  const rows = enabledData(profile.characterLoadouts)?.[id]?.loadouts;
  if (!Array.isArray(rows)) return;
  const results: GameLoadout[] = [];
  for (const [index, row] of rows.entries()) {
    if (!Array.isArray(row?.items)) return;
    const gear: string[] = [];
    let missing = 0;
    for (const i of row.items) {
      const key: unknown = i?.itemInstanceId;
      if (key === "0" || key === 0) {
        missing++;
        continue;
      }
      if (typeof key !== "string" || !/^[1-9]\d*$/.test(key)) return;
      gear.push(key);
    }
    if (!gear.length) continue;
    const name = defs.loadoutNames?.[row.nameHash ?? 0]?.name;
    const icon = defs.loadoutIcons?.[row.iconHash ?? 0]?.iconImagePath;
    results.push({
      slot: index + 1,
      ...(name && { name }),
      ...(icon && { icon }),
      gear,
      missing,
    });
  }
  return results;
}
