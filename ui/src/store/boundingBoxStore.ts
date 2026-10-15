import { create } from 'zustand'
import type { EventLane } from './eventDetailsStore'

/**
 * Which loaded file's data feeds the bounding-box overlay in VideoPane, and which of
 * that file's categories shows up in the hover card — set from the Files section of the
 * I/O pane (VideoPane itself just reads this, it no longer owns the toggle). At most one
 * file can be the source at a time, hence a single id rather than a set.
 */
interface BoundingBoxState {
  sourceFileId: string | null
  lane: EventLane
  setSource: (fileId: string | null) => void
  setLane: (lane: EventLane) => void
}

export const useBoundingBoxStore = create<BoundingBoxState>((set) => ({
  sourceFileId: null,
  lane: 'tracking',
  setSource: (fileId) => set({ sourceFileId: fileId }),
  setLane: (lane) => set({ lane }),
}))
