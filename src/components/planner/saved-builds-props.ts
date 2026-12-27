import type { CharacterSummary } from "@/lib/destiny/inventory";
import type { Item, LibraryEntry } from "@/lib/planner/model";

export type SavedBuildsProps = {
  entries: LibraryEntry[];
  items: Item[];
  characters: CharacterSummary[];
  activeId: string;
  sample: boolean;
  readOnly: boolean;
  // Definitions in use now, to compare with the ones a build was saved with.
  manifestVersion: string;
  onOpen: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
  onExport: (entry: LibraryEntry) => void;
  onPlanner: () => void;
};
