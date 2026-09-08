import { create } from 'zustand'

/**
 * Session state: data owned by individual panes that should survive as long
 * as the app session runs (e.g. edits made in a pane's text area), keyed by
 * dockview panel id.
 */
interface SessionState {
  paneContent: Record<string, string>
  setPaneContent: (paneId: string, content: string) => void
}

/**
 * View state: transient UI/layout state describing what the user is looking
 * at right now, as opposed to the data inside the panes.
 */
interface ViewState {
  activePaneId: string | null
  setActivePaneId: (paneId: string | null) => void
}

type PaneStore = SessionState & ViewState

export const usePaneStore = create<PaneStore>((set) => ({
  paneContent: {},
  setPaneContent: (paneId, content) =>
    set((state) => ({
      paneContent: { ...state.paneContent, [paneId]: content },
    })),

  activePaneId: null,
  setActivePaneId: (paneId) => set({ activePaneId: paneId }),
}))
