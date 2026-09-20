import { create } from 'zustand'
import type { DockviewApi } from 'dockview-react'

interface LayoutState {
  api: DockviewApi | null
  setApi: (api: DockviewApi | null) => void

  /** Which registry `component` ids are currently docked, so the Add Panes menu can disable already-open ones. */
  dockedComponents: Set<string>
  addDockedComponent: (component: string) => void
  removeDockedComponent: (component: string) => void
}

export const useLayoutStore = create<LayoutState>((set) => ({
  api: null,
  setApi: (api) => set({ api }),

  dockedComponents: new Set(),
  addDockedComponent: (component) =>
    set((state) => ({ dockedComponents: new Set(state.dockedComponents).add(component) })),
  removeDockedComponent: (component) =>
    set((state) => {
      const next = new Set(state.dockedComponents)
      next.delete(component)
      return { dockedComponents: next }
    }),
}))
