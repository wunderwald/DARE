import { create } from 'zustand'

/** One row of the per-frame AI-generated spec CSV. The durable source of
 * truth for both timeline lanes below and, later, the bounding-box overlay
 * in the video pane (looked up by the current playhead frame). */
export interface AnnotationFrame {
  frameIdx: number
  timeS: number
  /** null when no bounding box is available for this frame. */
  bbox: [number, number, number, number] | null
  state: string
  category: string
  flags: string[]
  nTraj: number
  presenceAgreement: number | null
  agreementMedian: number | null
  /** null when no behaviour is tagged for this frame. */
  behaviour: string | null
  analysisClass: string | null
  unusable: boolean
  unclear: boolean
  isTest: boolean
  testId: string | null
  testStratum: string | null
}

export interface TrackingEvent {
  id: string
  start: number
  end: number
  frameStart: number
  frameEnd: number
  /** Tracking-quality label from the CSV's `category` column (e.g. single/high/conflict); drives coloring. */
  category: string
  /** `state` from the event's first frame; the displayed event name (state is per-frame and
   * doesn't cause event splits, so frames within one event could technically disagree — this
   * is a representative snapshot, not a guarantee). */
  state: string
  unusable: boolean
  unclear: boolean
  isTest: boolean
  testId: string | null
  testStratum: string | null
}

export interface BehaviourEvent {
  id: string
  start: number
  end: number
  frameStart: number
  frameEnd: number
  behaviour: string
  analysisClass: string | null
  unusable: boolean
  unclear: boolean
  isTest: boolean
  testId: string | null
  testStratum: string | null
}

interface TimelineState {
  csvFileName: string | null
  session: string | null
  frames: AnnotationFrame[]
  trackingEvents: TrackingEvent[]
  behaviourEvents: BehaviourEvent[]

  loadAnnotations: (
    fileName: string,
    data: { session: string | null; frames: AnnotationFrame[]; trackingEvents: TrackingEvent[]; behaviourEvents: BehaviourEvent[] },
  ) => void
}

export const useTimelineStore = create<TimelineState>((set) => ({
  csvFileName: null,
  session: null,
  frames: [],
  trackingEvents: [],
  behaviourEvents: [],

  loadAnnotations: (fileName, data) =>
    set({
      csvFileName: fileName,
      session: data.session,
      frames: data.frames,
      trackingEvents: data.trackingEvents,
      behaviourEvents: data.behaviourEvents,
    }),
}))
