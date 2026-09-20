import { create } from 'zustand'

export type EventLane = 'tracking' | 'behaviour'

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
