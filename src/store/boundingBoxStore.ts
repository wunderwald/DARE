import { create } from 'zustand'
import type { EventDetailsSelection } from './eventDetailsStore'

/**
 * Which loaded tracking file feeds the bounding-box overlay in VideoPane, and what the
 * box's hover card shows — set from the Files section of the I/O pane (VideoPane itself
 * just reads this). At most one tracking file can be the source at a time, hence a single
 * id rather than a set.
 *
 * Tracking and behaviour data always come from separate files, so the hover card's
 * behaviour option names its own (file, lane) pair rather than reusing the tracking file.
 */
interface BoundingBoxState {
  sourceFileId: string | null
  /** null (the default, and currently the only option — the I/O pane's picker for this was
   * removed): the source tracking file's own tracking event/metadata. Otherwise the event at
   * the current time in this behaviour file's lane; the overlay still supports that. */
  cardSource: EventDetailsSelection | null
  /** Smooth box movement between tracking samples (see utils/boxInterpolation.ts) instead
   * of holding each sample until the next one. Switched in the I/O pane. */
  interpolate: boolean
  setSource: (fileId: string | null) => void
  setInterpolate: (interpolate: boolean) => void
  setCardSource: (cardSource: EventDetailsSelection | null) => void
}

export const useBoundingBoxStore = create<BoundingBoxState>((set) => ({
  sourceFileId: null,
  cardSource: null,
  interpolate: true,
  setSource: (fileId) => set({ sourceFileId: fileId }),
  setInterpolate: (interpolate) => set({ interpolate }),
  setCardSource: (cardSource) => set({ cardSource }),
}))
