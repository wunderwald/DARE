import { create } from 'zustand'
import type { EventLane } from './eventDetailsStore'

export interface DiffResolverSelection {
  diffFileId: string
  lane: EventLane
  /** The diff event currently being resolved, by id — not a raw index, so it survives the
   * underlying events array changing shape after a Commit (which removes one event and may
   * shift every later index). Null once the lane runs out of events to step through. */
  currentEventId: string | null
}

interface DiffResolverState {
  /** Selected (diff file, lane, current event) per Diff Resolver panel, keyed by dockview
   * panel id — mirrors eventDetailsStore.ts's selectionByPaneId. Absent means "no selection
   * yet," falling back to the first loaded diff file/lane/event in the pane itself. */
  selectionByPaneId: Record<string, DiffResolverSelection>
  setSelection: (paneId: string, selection: DiffResolverSelection) => void
}

export const useDiffResolverStore = create<DiffResolverState>((set) => ({
  selectionByPaneId: {},

  setSelection: (paneId, selection) =>
    set((state) => ({ selectionByPaneId: { ...state.selectionByPaneId, [paneId]: selection } })),
}))
