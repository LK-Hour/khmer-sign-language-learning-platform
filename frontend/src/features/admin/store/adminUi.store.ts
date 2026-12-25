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
  /**
   * A one-off request to bring a sidebar row into view and focus it, e.g. from a
   * breadcrumb whose section has no page of its own. `nonce` lets the same row be
   * requested twice in a row. Not persisted.
   */
  navFocusRequest: { id: string; nonce: number } | null;
  /** Open the branch `path` (root → node, inclusive) and ask the sidebar to focus its last node. */
  revealNavNode: (path: string[]) => void;
  /** Called by the sidebar row once it has handled the request. */
  clearNavFocusRequest: () => void;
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
      navFocusRequest: null,
      revealNavNode: (path) => {
        const id = path[path.length - 1];
        if (!id) return;
        set({
          expandedNavIds: [...new Set(path)],
          navFocusRequest: { id, nonce: Date.now() },
        });
      },
      clearNavFocusRequest: () => set({ navFocusRequest: null }),
    }),
    {
      name: "admin-ui-storage",
      version: 1,
      // The focus request is a transient UI signal; only layout preferences are kept.
      partialize: ({ track, curriculumTab, expandedNavIds }) => ({
        track,
        curriculumTab,
        expandedNavIds,
      }),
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
