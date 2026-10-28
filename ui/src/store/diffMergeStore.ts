import { create } from 'zustand'
import type { EventLane } from './eventDetailsStore'

export interface DiffMergeSelection {
  resolveFileId: string
  resolveLane: EventLane
  /** Null until either the user picks one or a resolve-lane selection successfully
   * auto-suggests one from its diff file's own DiffInfo.base (see DiffMergePane). */
  dataFileId: string | null
  dataLane: EventLane | null
}

interface DiffMergeState {
  /** Selected (resolve file/lane, data file/lane) per Diff Merge panel, keyed by dockview
   * panel id — mirrors diffResolverStore.ts's selectionByPaneId. Absent means "no selection
   * yet," falling back to the pane's own first-available choice plus its auto-suggestion. */
  selectionByPaneId: Record<string, DiffMergeSelection>
  setSelection: (paneId: string, selection: DiffMergeSelection) => void
}

export const useDiffMergeStore = create<DiffMergeState>((set) => ({
  selectionByPaneId: {},

  setSelection: (paneId, selection) =>
    set((state) => ({ selectionByPaneId: { ...state.selectionByPaneId, [paneId]: selection } })),
}))
