import { create } from 'zustand'

/**
 * View state: transient UI/layout state describing what the user is looking
 * at right now, as opposed to the data inside the panes.
 */
interface ViewState {
  activePaneId: string | null
  setActivePaneId: (paneId: string | null) => void
}

export const usePaneStore = create<ViewState>((set) => ({
  activePaneId: null,
  setActivePaneId: (paneId) => set({ activePaneId: paneId }),
}))
