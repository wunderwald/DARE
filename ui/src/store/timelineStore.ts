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

/** One loaded annotation file's worth of state. Keyed in the store by a generated `id`
 * (not `csvFileName`) so two identically-named files — a realistic scenario once you're
 * diffing two raters' copies of the same file — can both be loaded as independent
 * entries. */
export interface LoadedFile {
  id: string
  csvFileName: string
  session: string | null
  columnMapping: ColumnMapping
  rawHeaders: string[]
  rawRows: string[][]
  tags: FileTags
  frames: GenericFrame[]
  /** Keyed by lane id — exactly one entry (DEFAULT_BEHAVIOUR_LANE_ID = 'behaviour') for
   * plain CSV and Solomon Coder imports, one entry per distinct category for Loopy. */
  behaviourLanes: Record<string, GenericEvent[]>
  /** null when this file declared it has no tracking data. */
  trackingEvents: GenericEvent[] | null
}

interface TimelineState {
  /** Insertion order — the only thing that gives the file collection a stable, meaningful
   * UI ordering (object key order isn't a contract to rely on). */
  fileOrder: string[]
  filesById: Record<string, LoadedFile>

  /** Adds a newly-parsed file to the collection — never replaces what's already loaded.
   * Returns the new file's id (e.g. so a caller can auto-activate it as something). */
  loadAnnotations: (fileName: string, data: LoadedAnnotations, tags: FileTags) => string
  /** Removes one loaded file — the "bin" button in the I/O pane's Files list. */
  unloadAnnotations: (fileId: string) => void
  /** Splits the event at `atTime` into two, unless that's within one frame of either edge. */
  splitEvent: (fileId: string, lane: EventLane, eventId: string, atTime: number) => void
  /** Drags one edge of an event to `time`; `minTime`/`maxTime` bound the very first/last
   * event in the lane, which has no neighbor on that side to clamp against instead. */
  resizeEventEdge: (
    fileId: string,
    lane: EventLane,
    eventId: string,
    edge: 'start' | 'end',
    time: number,
    minTime: number,
    maxTime: number,
  ) => void
  /** Sets valid to the given verdict, or back to null (unreviewed) if that same verdict was already selected (toggle off). */
  setEventValidation: (fileId: string, lane: EventLane, eventId: string, valid: boolean) => void
  setEventNote: (fileId: string, lane: EventLane, eventId: string, note: string) => void
}

/** Reads/writes whichever of trackingEvents/behaviourLanes[lane] `lane` names, within one
 * file — the one place the lane branching happens, instead of it being duplicated at every
 * call site. A tracking edit is a no-op if the file has no tracking lane; an edit against an
 * unknown fileId or lane id (e.g. stale, from a since-unloaded file) is likewise a no-op. */
function updateLaneEvents(
  state: TimelineState,
  fileId: string,
  lane: EventLane,
  update: (events: GenericEvent[]) => GenericEvent[],
): Pick<TimelineState, 'filesById'> {
  const file = state.filesById[fileId]
  if (!file) return { filesById: state.filesById }

  if (lane === 'tracking') {
    if (file.trackingEvents === null) return { filesById: state.filesById }
    return { filesById: { ...state.filesById, [fileId]: { ...file, trackingEvents: update(file.trackingEvents) } } }
  }
  const laneEvents = file.behaviourLanes[lane]
  if (laneEvents === undefined) return { filesById: state.filesById }
  return {
    filesById: { ...state.filesById, [fileId]: { ...file, behaviourLanes: { ...file.behaviourLanes, [lane]: update(laneEvents) } } },
  }
}

export const useTimelineStore = create<TimelineState>((set) => ({
  fileOrder: [],
  filesById: {},

  loadAnnotations: (fileName, data, tags) => {
    const id = crypto.randomUUID()
    set((state) => ({
      fileOrder: [...state.fileOrder, id],
      filesById: {
        ...state.filesById,
        [id]: {
          id,
          csvFileName: fileName,
          session: data.session,
          columnMapping: data.mapping,
          rawHeaders: data.rawHeaders,
          rawRows: data.rawRows,
          tags,
          frames: data.frames,
          behaviourLanes: data.behaviourLanes,
          trackingEvents: data.trackingEvents,
        },
      },
    }))
    return id
  },

  unloadAnnotations: (fileId) =>
    set((state) => {
      const { [fileId]: _removed, ...rest } = state.filesById
      return { fileOrder: state.fileOrder.filter((id) => id !== fileId), filesById: rest }
    }),

  splitEvent: (fileId, lane, eventId, atTime) =>
    set((state) => {
      const file = state.filesById[fileId]
      if (!file) return {}
      return updateLaneEvents(state, fileId, lane, (events) =>
        splitEventAt(events, eventId, atTime, frameDurationOf(file.frames, usePlaybackStore.getState().fps)),
      )
    }),

  resizeEventEdge: (fileId, lane, eventId, edge, time, minTime, maxTime) =>
    set((state) => {
      const file = state.filesById[fileId]
      if (!file) return {}
      return updateLaneEvents(state, fileId, lane, (events) =>
        resizeEventEdge(events, eventId, edge, time, frameDurationOf(file.frames, usePlaybackStore.getState().fps), minTime, maxTime),
      )
    }),

  setEventValidation: (fileId, lane, eventId, valid) =>
    set((state) => updateLaneEvents(state, fileId, lane, (events) => setEventValidation(events, eventId, valid))),

  setEventNote: (fileId, lane, eventId, note) =>
    set((state) => updateLaneEvents(state, fileId, lane, (events) => setEventNote(events, eventId, note))),
}))
