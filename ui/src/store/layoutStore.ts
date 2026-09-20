import { create } from 'zustand'
import type { DockviewApi } from 'dockview-react'

interface LayoutState {
  api: DockviewApi | null
  setApi: (api: DockviewApi | null) => void

  /** How many panels of each registry `component` are currently docked (can be >1 for non-singleton panes). */
  dockedCounts: Record<string, number>
  incrementDocked: (component: string) => void
  decrementDocked: (component: string) => void
}

export const useLayoutStore = create<LayoutState>((set) => ({
  api: null,
  setApi: (api) => set({ api }),

  dockedCounts: {},
  incrementDocked: (component) =>
    set((state) => ({
      dockedCounts: { ...state.dockedCounts, [component]: (state.dockedCounts[component] ?? 0) + 1 },
    })),
  decrementDocked: (component) =>
    set((state) => ({
      dockedCounts: {
        ...state.dockedCounts,
        [component]: Math.max(0, (state.dockedCounts[component] ?? 0) - 1),
      },
    })),
}))
