import type { CharacterSummary } from "@/lib/destiny/inventory";
import type { Item, LibraryEntry } from "@/lib/planner/model";
import type { Working } from "./draft-record";
import type { importBuilds } from "./library-file";

export type SavedBuildsProps = {
  entries: LibraryEntry[];
  items: Item[];
  characters: CharacterSummary[];
  // Whether Bungie sent everything. Gear that is not here may still arrive.
  partial?: boolean;
  manifestMissingDefinitionCount?: number;
  activeId: string;
  sample: boolean;
  readOnly: boolean;
  // Definitions in use now, to compare with the ones a build was saved with.
  manifestVersion: string;
  onOpen: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
  onExport: (entry: LibraryEntry) => void;
  onExportAll: () => void;
  // The library after an import, and the ids of the builds it wrote.
  onImport: (
    result: ReturnType<typeof importBuilds>,
    request: AbortController,
  ) => void | Promise<void>;
  onPlanner: () => void;
  // Unsaved builds, at most one per Guardian, and the way back to one.
  drafts?: Working[];
  onResume?: (guardian: string) => void;
  // The Guardian in the planner. Tells which unsaved build is open there.
  activeGuardian?: string;
};
