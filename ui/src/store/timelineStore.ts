import { create } from 'zustand'

export type TimelineEventType = 'durational' | 'momentary'

export interface TimelineCategory {
  id: string
  name: string
  color: string
  type: TimelineEventType
}

export interface TimelineEvent {
  id: string
  categoryId: string
  start: number
  /** null marks a momentary (point-in-time) event. */
  end: number | null
}

export const PALETTE = [
  '#4f8fef',
  '#e8710a',
  '#1aa260',
  '#d93025',
  '#a142f4',
  '#00b8d9',
  '#f2c744',
  '#ee6fa5',
]

interface TimelineState {
  csvFileName: string | null
  categories: TimelineCategory[]
  events: TimelineEvent[]

  loadFromCsv: (fileName: string, categories: TimelineCategory[], events: TimelineEvent[]) => void
  addCategory: () => void
  updateCategory: (id: string, patch: Partial<Pick<TimelineCategory, 'name' | 'color' | 'type'>>) => void
  removeCategory: (id: string) => void
}

export const useTimelineStore = create<TimelineState>((set) => ({
  csvFileName: null,
  categories: [],
  events: [],

  loadFromCsv: (fileName, categories, events) => set({ csvFileName: fileName, categories, events }),

  addCategory: () =>
    set((state) => ({
      categories: [
        ...state.categories,
        {
          id: crypto.randomUUID(),
          name: 'New Category',
          color: PALETTE[state.categories.length % PALETTE.length],
          type: 'durational',
        },
      ],
    })),

  updateCategory: (id, patch) =>
    set((state) => ({
      categories: state.categories.map((category) =>
        category.id === id ? { ...category, ...patch } : category,
      ),
    })),

  removeCategory: (id) =>
    set((state) => ({
      categories: state.categories.filter((category) => category.id !== id),
      events: state.events.filter((event) => event.categoryId !== id),
    })),
}))
