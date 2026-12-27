import type { CharacterSummary } from "@/lib/destiny/inventory";
import type { Item, LibraryEntry } from "@/lib/planner/model";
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
  // The library after an import, and the ids of the builds it replaced.
  onImport: (result: ReturnType<typeof importBuilds>) => void;
  onPlanner: () => void;
};
