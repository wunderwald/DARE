import { create } from 'zustand'
import { resizeEventEdge, setEventNote, setEventValidation, splitEventAt } from './timelineEdits'
import { frameDurationOf } from './timelineSelectors'
import { usePlaybackStore } from './playbackStore'
import type { ColumnMapping, EventLane, FileTags, GenericEvent, GenericFrame } from '../types/annotation'

export type { GenericEvent, GenericFrame } from '../types/annotation'

interface LoadedAnnotations {
  session: string | null
  frames: GenericFrame[]
  behaviourLanes: Record<string, GenericEvent[]>
  trackingEvents: GenericEvent[] | null
  rawHeaders: string[]
  rawRows: string[][]
  mapping: ColumnMapping
}

interface TimelineState {
  csvFileName: string | null
  session: string | null
  columnMapping: ColumnMapping | null
  rawHeaders: string[]
  rawRows: string[][]
  tags: FileTags | null
  frames: GenericFrame[]
  /** Keyed by lane id — exactly one entry (DEFAULT_BEHAVIOUR_LANE_ID = 'behaviour') for
   * plain CSV and Solomon Coder imports, one entry per distinct category for Loopy. */
  behaviourLanes: Record<string, GenericEvent[]>
  /** null when the loaded file declared it has no tracking data. */
  trackingEvents: GenericEvent[] | null

  loadAnnotations: (fileName: string, data: LoadedAnnotations, tags: FileTags) => void
  /** Clears the loaded CSV back to the initial empty state — the "bin" button in the I/O
   * pane's Files list. */
  unloadAnnotations: () => void
  /** Splits the event at `atTime` into two, unless that's within one frame of either edge. */
  splitEvent: (lane: EventLane, eventId: string, atTime: number) => void
  /** Drags one edge of an event to `time`; `minTime`/`maxTime` bound the very first/last
   * event in the lane, which has no neighbor on that side to clamp against instead. */
  resizeEventEdge: (lane: EventLane, eventId: string, edge: 'start' | 'end', time: number, minTime: number, maxTime: number) => void
  /** Sets valid to the given verdict, or back to null (unreviewed) if that same verdict was already selected (toggle off). */
  setEventValidation: (lane: EventLane, eventId: string, valid: boolean) => void
  setEventNote: (lane: EventLane, eventId: string, note: string) => void
}

/** Reads/writes whichever of trackingEvents/behaviourLanes[lane] `lane` names — the one
 * place the lane branching happens, instead of it being duplicated at every call site. A
 * tracking edit is a no-op if the file has no tracking lane; an edit against an unknown
 * (e.g. stale, from a since-replaced file) lane id is likewise a no-op. */
function updateLaneEvents(
  state: TimelineState,
  lane: EventLane,
  update: (events: GenericEvent[]) => GenericEvent[],
): Pick<TimelineState, 'trackingEvents' | 'behaviourLanes'> {
  if (lane === 'tracking') {
    if (state.trackingEvents === null) return { trackingEvents: null, behaviourLanes: state.behaviourLanes }
    return { trackingEvents: update(state.trackingEvents), behaviourLanes: state.behaviourLanes }
  }
  const laneEvents = state.behaviourLanes[lane]
  if (laneEvents === undefined) return { trackingEvents: state.trackingEvents, behaviourLanes: state.behaviourLanes }
  return { trackingEvents: state.trackingEvents, behaviourLanes: { ...state.behaviourLanes, [lane]: update(laneEvents) } }
}

export const useTimelineStore = create<TimelineState>((set) => ({
  csvFileName: null,
  session: null,
  columnMapping: null,
  rawHeaders: [],
  rawRows: [],
  tags: null,
  frames: [],
  behaviourLanes: {},
  trackingEvents: null,

  loadAnnotations: (fileName, data, tags) =>
    set({
      csvFileName: fileName,
      session: data.session,
      columnMapping: data.mapping,
      rawHeaders: data.rawHeaders,
      rawRows: data.rawRows,
      tags,
      frames: data.frames,
      behaviourLanes: data.behaviourLanes,
      trackingEvents: data.trackingEvents,
    }),

  unloadAnnotations: () =>
    set({
      csvFileName: null,
      session: null,
      columnMapping: null,
      rawHeaders: [],
      rawRows: [],
      tags: null,
      frames: [],
      behaviourLanes: {},
      trackingEvents: null,
    }),

  splitEvent: (lane, eventId, atTime) =>
    set((state) =>
      updateLaneEvents(state, lane, (events) =>
        splitEventAt(events, eventId, atTime, frameDurationOf(state.frames, usePlaybackStore.getState().fps)),
      ),
    ),

  resizeEventEdge: (lane, eventId, edge, time, minTime, maxTime) =>
    set((state) =>
      updateLaneEvents(state, lane, (events) =>
        resizeEventEdge(events, eventId, edge, time, frameDurationOf(state.frames, usePlaybackStore.getState().fps), minTime, maxTime),
      ),
    ),

  setEventValidation: (lane, eventId, valid) =>
    set((state) => updateLaneEvents(state, lane, (events) => setEventValidation(events, eventId, valid))),

  setEventNote: (lane, eventId, note) =>
    set((state) => updateLaneEvents(state, lane, (events) => setEventNote(events, eventId, note))),
}))
