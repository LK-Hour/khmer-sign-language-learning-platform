import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { AdminTrack } from "../api/types";
import { toggleAccordionPath } from "../components/sidebar/navUtils";

export type AdminEntityTab = "units" | "chapters" | "lessons";

interface AdminUiState {
  track: AdminTrack;
  curriculumTab: AdminEntityTab;
  /** Set of nav node IDs that are currently expanded */
  expandedNavIds: string[];
  setTrack: (track: AdminTrack) => void;
  setCurriculumTab: (tab: AdminEntityTab) => void;
  /**
   * Toggle a nav node accordion-style: only one branch stays open per level.
   * `ancestorIds` is the path from the root down to the node's parent.
   */
  toggleNavNode: (id: string, ancestorIds?: string[]) => void;
  /** Replace the expanded set (used to reveal the active route's branch) */
  expandNavNodes: (ids: string[]) => void;
}

/** Branches open the first time the sidebar is shown: Learning Management. */
const DEFAULT_EXPANDED_NAV_IDS = ["learning-mgmt"];

export const useAdminUiStore = create<AdminUiState>()(
  persist(
    (set) => ({
      track: "finger",
      curriculumTab: "units",
      expandedNavIds: DEFAULT_EXPANDED_NAV_IDS,
      setTrack: (track) => set({ track }),
      setCurriculumTab: (curriculumTab) => set({ curriculumTab }),
      toggleNavNode: (id, ancestorIds = []) =>
        set((state) => ({
          expandedNavIds: toggleAccordionPath(state.expandedNavIds, id, ancestorIds),
        })),
      expandNavNodes: (ids) =>
        set(() => ({
          expandedNavIds: [...new Set(ids)],
        })),
    }),
    {
      name: "admin-ui-storage",
      version: 1,
      // v0 defaulted to everything collapsed. Give browsers that stored that empty state the
      // new default once; a sidebar the admin had already arranged is left as it was.
      migrate: (persisted) => {
        const state = persisted as Partial<AdminUiState>;
        return {
          ...state,
          expandedNavIds: state.expandedNavIds?.length
            ? state.expandedNavIds
            : DEFAULT_EXPANDED_NAV_IDS,
        } as AdminUiState;
      },
    },
  ),
);

/** Shared track toggle (curriculum + exercises). Survives hot reload via persist. */
export function useAdminTrack(): [AdminTrack, (track: AdminTrack) => void] {
  const track = useAdminUiStore((state) => state.track);
  const setTrack = useAdminUiStore((state) => state.setTrack);
  return [track, setTrack];
}

/** Units / chapters / lessons tab on the curriculum page. */
export function useAdminEntityTab(): [AdminEntityTab, (tab: AdminEntityTab) => void] {
  const tab = useAdminUiStore((state) => state.curriculumTab);
  const setTab = useAdminUiStore((state) => state.setCurriculumTab);
  return [tab, setTab];
}
