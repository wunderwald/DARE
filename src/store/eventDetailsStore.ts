import { create } from 'zustand'

/** 'tracking' is the one reserved lane id (the fixed, optional tracking event stream);
 * every other string is a dynamic behaviour-lane id — 'behaviour' for every format with
 * exactly one behaviour lane (plain CSV, Solomon Coder), or a Loopy file's own category
 * name (e.g. 'focal_duration') when a file declares more than one. Only unique WITHIN one
 * file — two different loaded files can have a lane with the same id, hence selection
 * always being a (fileId, lane) pair below, never a bare lane id. */
export type EventLane = string

export interface EventDetailsSelection {
  fileId: string
  lane: EventLane
}

interface EventDetailsState {
  /** Selected (file, lane) per Event Details panel, keyed by dockview panel id — absent
   * means "no selection yet", falling back to the first loaded file/lane in the pane
   * itself. */
  selectionByPaneId: Record<string, EventDetailsSelection>
  setSelection: (paneId: string, selection: EventDetailsSelection) => void
}

export const useEventDetailsStore = create<EventDetailsState>((set) => ({
  selectionByPaneId: {},

  setSelection: (paneId, selection) =>
    set((state) => ({ selectionByPaneId: { ...state.selectionByPaneId, [paneId]: selection } })),
}))
