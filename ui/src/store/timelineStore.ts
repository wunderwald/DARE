import { create } from 'zustand'
import { resizeEventEdge, setEventNote, setEventValidation, splitEventAt } from './timelineEdits'


export interface AnnotationFrame {
  frameIdx: number
  /** Kept only for re-emitting a faithful "extended CSV" export later — not used for anything else. */
  nativeFrame: number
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
  /** True once this event has been cut or had an edge dragged, as opposed to coming straight from the CSV. */
  edited: boolean
  /** null = not yet reviewed by a human; true/false = the reviewer's verdict (clicked Valid/Invalid). */
  valid: boolean | null
  /** Free-text reviewer note. Exported only against the event's first frame later, to avoid repeating it on every row. */
  validationNote: string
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
  /** True once this event has been cut or had an edge dragged, as opposed to coming straight from the CSV. */
  edited: boolean
  /** null = not yet reviewed by a human; true/false = the reviewer's verdict (clicked Valid/Invalid). */
  valid: boolean | null
  /** Free-text reviewer note. Exported only against the event's first frame later, to avoid repeating it on every row. */
  validationNote: string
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
  /** Clears the loaded CSV back to the initial empty state — the "bin" button in the I/O
   * pane's Files list. */
  unloadAnnotations: () => void
  /** Splits the event at `atTime` into two, unless that's within one frame of either edge. */
  splitTrackingEvent: (eventId: string, atTime: number) => void
  splitBehaviourEvent: (eventId: string, atTime: number) => void
  /** Drags one edge of an event to `time`; `minTime`/`maxTime` bound the very first/last
   * event in the lane, which has no neighbor on that side to clamp against instead. */
  resizeTrackingEventEdge: (eventId: string, edge: 'start' | 'end', time: number, minTime: number, maxTime: number) => void
  resizeBehaviourEventEdge: (eventId: string, edge: 'start' | 'end', time: number, minTime: number, maxTime: number) => void
  /** Sets valid to the given verdict, or back to null (unreviewed) if that same verdict was already selected (toggle off). */
  setTrackingEventValidation: (eventId: string, valid: boolean) => void
  setBehaviourEventValidation: (eventId: string, valid: boolean) => void
  setTrackingEventNote: (eventId: string, note: string) => void
  setBehaviourEventNote: (eventId: string, note: string) => void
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

  unloadAnnotations: () =>
    set({
      csvFileName: null,
      session: null,
      frames: [],
      trackingEvents: [],
      behaviourEvents: [],
    }),

  splitTrackingEvent: (eventId, atTime) =>
    set((state) => ({
      trackingEvents: splitEventAt(state.trackingEvents, eventId, atTime, frameDurationOf(state.frames)),
    })),

  splitBehaviourEvent: (eventId, atTime) =>
    set((state) => ({
      behaviourEvents: splitEventAt(state.behaviourEvents, eventId, atTime, frameDurationOf(state.frames)),
    })),

  resizeTrackingEventEdge: (eventId, edge, time, minTime, maxTime) =>
    set((state) => ({
      trackingEvents: resizeEventEdge(
        state.trackingEvents,
        eventId,
        edge,
        time,
        frameDurationOf(state.frames),
        minTime,
        maxTime,
      ),
    })),

  resizeBehaviourEventEdge: (eventId, edge, time, minTime, maxTime) =>
    set((state) => ({
      behaviourEvents: resizeEventEdge(
        state.behaviourEvents,
        eventId,
        edge,
        time,
        frameDurationOf(state.frames),
        minTime,
        maxTime,
      ),
    })),

  setTrackingEventValidation: (eventId, valid) =>
    set((state) => ({ trackingEvents: setEventValidation(state.trackingEvents, eventId, valid) })),

  setBehaviourEventValidation: (eventId, valid) =>
    set((state) => ({ behaviourEvents: setEventValidation(state.behaviourEvents, eventId, valid) })),

  setTrackingEventNote: (eventId, note) =>
    set((state) => ({ trackingEvents: setEventNote(state.trackingEvents, eventId, note) })),

  setBehaviourEventNote: (eventId, note) =>
    set((state) => ({ behaviourEvents: setEventNote(state.behaviourEvents, eventId, note) })),
}))

function frameDurationOf(frames: AnnotationFrame[]): number {
  return frames.length > 1 ? frames[1].timeS - frames[0].timeS : 0.04
}
