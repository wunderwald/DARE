import { create } from 'zustand'
import { resizeEventEdge, setEventNote, setEventValidation, splitEventAt } from './timelineEdits'
import type { ColumnMapping, EventLane, FileTags, GenericEvent, GenericFrame } from '../types/annotation'

export type { GenericEvent, GenericFrame } from '../types/annotation'

interface LoadedAnnotations {
  session: string | null
  frames: GenericFrame[]
  behaviourEvents: GenericEvent[]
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
  behaviourEvents: GenericEvent[]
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

/** Reads/writes whichever of trackingEvents/behaviourEvents `lane` names — the one place
 * the lane branching happens, instead of it being duplicated at every call site. A
 * tracking edit is a no-op if the file has no tracking lane. */
function updateLaneEvents(
  state: TimelineState,
  lane: EventLane,
  update: (events: GenericEvent[]) => GenericEvent[],
): Pick<TimelineState, 'trackingEvents' | 'behaviourEvents'> {
  if (lane === 'tracking') {
    if (state.trackingEvents === null) return { trackingEvents: null, behaviourEvents: state.behaviourEvents }
    return { trackingEvents: update(state.trackingEvents), behaviourEvents: state.behaviourEvents }
  }
  return { trackingEvents: state.trackingEvents, behaviourEvents: update(state.behaviourEvents) }
}

export const useTimelineStore = create<TimelineState>((set) => ({
  csvFileName: null,
  session: null,
  columnMapping: null,
  rawHeaders: [],
  rawRows: [],
  tags: null,
  frames: [],
  behaviourEvents: [],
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
      behaviourEvents: data.behaviourEvents,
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
      behaviourEvents: [],
      trackingEvents: null,
    }),

  splitEvent: (lane, eventId, atTime) =>
    set((state) => updateLaneEvents(state, lane, (events) => splitEventAt(events, eventId, atTime, frameDurationOf(state.frames)))),

  resizeEventEdge: (lane, eventId, edge, time, minTime, maxTime) =>
    set((state) =>
      updateLaneEvents(state, lane, (events) =>
        resizeEventEdge(events, eventId, edge, time, frameDurationOf(state.frames), minTime, maxTime),
      ),
    ),

  setEventValidation: (lane, eventId, valid) =>
    set((state) => updateLaneEvents(state, lane, (events) => setEventValidation(events, eventId, valid))),

  setEventNote: (lane, eventId, note) =>
    set((state) => updateLaneEvents(state, lane, (events) => setEventNote(events, eventId, note))),
}))

function frameDurationOf(frames: GenericFrame[]): number {
  return frames.length > 1 ? frames[1].timeS - frames[0].timeS : 0.04
}
