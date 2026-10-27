import { create } from 'zustand'

/** 'tracking' is the one reserved lane id (the fixed, optional tracking event stream);
 * every other string is a dynamic behaviour-lane id — 'behaviour' for every format with
 * exactly one behaviour lane (plain CSV, Solomon Coder), or a Loopy file's own category
 * name (e.g. 'focal_duration') when a file declares more than one. */
export type EventLane = string

interface EventDetailsState {
  /** Selected lane per Event Details panel (keyed by dockview panel id); defaults to 'tracking' when unset. */
  laneByPaneId: Record<string, EventLane>
  setLane: (paneId: string, lane: EventLane) => void
}

export const useEventDetailsStore = create<EventDetailsState>((set) => ({
  laneByPaneId: {},

  setLane: (paneId, lane) =>
    set((state) => ({ laneByPaneId: { ...state.laneByPaneId, [paneId]: lane } })),
}))
