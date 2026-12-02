import { create } from 'zustand'
import { resizeEventEdge, setEventKey, setEventNote, setEventValidation, splitEventAt } from './timelineEdits'
import { frameDurationOf } from './timelineSelectors'
import { usePlaybackStore } from './playbackStore'
import { normalizeMergedEvent } from '../utils/eventMerge'
import type { ColumnMapping, EventLane, FileTags, GenericEvent, GenericFrame, TrackingColumnMapping } from '../types/annotation'

/** One (file, category) pair that contributed to a diff result — see computeDiff.ts. */
export interface DiffSourceDescriptor {
  fileId: string
  fileName: string
  category: string
}

/** Present only on a `LoadedFile` created by "Create Diff Events" (see DiffSourcePane) —
 * absent on every real imported file. Kept alongside the file so the Diff Source pane's own
 * "Diff Results" list can describe what went into it, and so it can be deleted the same way
 * as any other loaded file (unloadAnnotations). */
export interface DiffInfo {
  base: DiffSourceDescriptor
  references: DiffSourceDescriptor[]
  /** Categorical fields actually compared, beyond the always-compared name/duration. */
  comparedFields: string[]
  toleranceS: number
}

/** True for a computed (diff) file — never a real import. The one place "is this read-only,
 * like IOPane/TimelinePane/EventDetailsPane all need to know" is decided. A resolve lane
 * lives inside the very same file as the diff lane it was resolved from (see
 * commitDiffResolution/deriveResolveLaneId below), so it's automatically covered by this
 * same check too — there's no separate "resolve file" kind to also test for. */
export function isComputedFile(file: LoadedFile): boolean {
  return file.diffInfo !== undefined
}

/** The fixed prefix DiffSourcePane gives every diff lane's id (`diff_<category>`) — shared
 * here so `isDiffLaneId`/`deriveResolveLaneId` and DiffSourcePane's own lane-id construction
 * never drift apart. */
export const DIFF_LANE_PREFIX = 'diff_'
/** Resolve lanes are never freely named — always this prefix plus whatever
 * deriveResolveLaneId strips off the diff lane's own id. */
export const RESOLVE_LANE_PREFIX = 'resolve_'

/** True for a diff file's own diff lane (carries diffOpinions-shaped events) — false for a
 * resolve lane living alongside it in the very same file (carries ordinary resolved
 * events), and false for every lane of a non-diff file too. Lets a per-file "is this a diff
 * file" check (isComputedFile/diffInfo) be refined to "which of this file's lanes am I
 * actually looking at" wherever both kinds of lane can appear side by side — see
 * EventDetailsPane's DiffLaneDetails/LaneDetails branch. */
export function isDiffLaneId(laneId: string): boolean {
  return laneId.startsWith(DIFF_LANE_PREFIX)
}

/** Diff Resolver's own lane-naming rule: the resolve lane for a given diff lane replaces
 * that lane id's leading "diff_" with "resolve_" (never blindly concatenates — a diff lane
 * id is always `diff_<category>` by construction, per DiffSourcePane, but this stays
 * defensive the same way the old deriveResolveFileName did). */
export function deriveResolveLaneId(diffLaneId: string): string {
  return diffLaneId.startsWith(DIFF_LANE_PREFIX) ? `${RESOLVE_LANE_PREFIX}${diffLaneId.slice(DIFF_LANE_PREFIX.length)}` : `${RESOLVE_LANE_PREFIX}${diffLaneId}`
}

/** Diff Merge's own lane lives alongside diff_X/resolve_X in that very same file, named by
 * the same "swap the prefix" rule. */
export const MERGED_LANE_PREFIX = 'merged_'

export function isResolveLaneId(laneId: string): boolean {
  return laneId.startsWith(RESOLVE_LANE_PREFIX)
}

/** See deriveResolveLaneId — same defensive-prefix-swap rule, one step further. */
export function deriveMergedLaneId(resolveLaneId: string): string {
  return resolveLaneId.startsWith(RESOLVE_LANE_PREFIX)
    ? `${MERGED_LANE_PREFIX}${resolveLaneId.slice(RESOLVE_LANE_PREFIX.length)}`
    : `${MERGED_LANE_PREFIX}${resolveLaneId}`
}

/** True for a tracking file — bounding boxes plus one tracking lane, never any behaviour
 * lanes (tracking and behaviour data are always imported from separate files, see
 * trackingAnnotationParser.ts). */
export function isTrackingFile(file: LoadedFile): boolean {
  return file.tags.format === 'tracking'
}

/** A computed (diff or resolve) file's own placeholder column mapping — never used to
 * re-parse (neither kind of file comes from a column mapping at all), kept only so
 * `columnMapping` stays non-null for UI consistency. */
function computedFileColumnMapping(): ColumnMapping {
  return {
    format: 'frames',
    timeColumn: '',
    timeUnit: 'seconds',
    events: { startColumn: '', endColumn: '', durationColumn: '' },
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
  }
}

export type { GenericEvent, GenericFrame } from '../types/annotation'

interface LoadedAnnotations {
  session: string | null
  frames: GenericFrame[]
  behaviourLanes: Record<string, GenericEvent[]>
  trackingEvents: GenericEvent[] | null
  rawHeaders: string[]
  rawRows: string[][]
  mapping: ColumnMapping
  trackingMapping: TrackingColumnMapping | null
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
   * plain CSV imports, one per selected column for Solomon Coder, one entry per distinct
   * category for Loopy, empty for a tracking file, or for a
   * computed diff file one `diff_<category>` lane plus (once at least one of its events has
   * been resolved) its sibling `resolve_<category>` lane — see deriveResolveLaneId. */
  behaviourLanes: Record<string, GenericEvent[]>
  /** Non-null only for a tracking file (see isTrackingFile) — every other file has none. */
  trackingEvents: GenericEvent[] | null
  /** The column roles a tracking file was imported with (e.g. which numerical columns to
   * plot in Event Details) — null for every non-tracking file. */
  trackingMapping: TrackingColumnMapping | null
  /** Present only on a file created by "Create Diff Events" — see DiffInfo. */
  diffInfo?: DiffInfo
}

interface TimelineState {
  /** Insertion order — the only thing that gives the file collection a stable, meaningful
   * UI ordering (object key order isn't a contract to rely on). */
  fileOrder: string[]
  filesById: Record<string, LoadedFile>

  /** Adds a newly-parsed file to the collection — never replaces what's already loaded.
   * Returns the new file's id (e.g. so a caller can auto-activate it as something). */
  loadAnnotations: (fileName: string, data: LoadedAnnotations, tags: FileTags) => string
  /** Adds a computed diff result as its own file — mirrors loadAnnotations, but for
   * "Create Diff Events" (see DiffSourcePane/computeDiff.ts) rather than a parsed import.
   * One lane, like a plain CSV/Solomon Coder import — each diff event already bundles
   * every reason its own base occurrence disagreed on (see buildDiffEvents), rather than
   * being split across one lane per reason. Returns the new file's id. */
  loadDiffResult: (name: string, laneId: string, events: GenericEvent[], diffInfo: DiffInfo) => string
  /** The one atomic action behind Diff Resolver's "Commit": marks one event in a diff
   * file's lane as resolved (`diffResolved: true`) — it's kept, never removed; only the
   * explicit "Delete" (discardDiffEvent below) ever removes a diff event — and appends the
   * resolved event into that SAME file's resolve lane (created on first use). Done as a
   * single set() — not separate calls — so there's never an intermediate state where the
   * diff event is marked resolved but its resolve event isn't there yet. */
  commitDiffResolution: (params: {
    diffFileId: string
    diffLane: EventLane
    diffEventId: string
    resolveLaneId: EventLane
    resolveEvent: GenericEvent
  }) => void
  /** Diff Resolver's "Delete" — discards one diff event with no resolve event spawned for
   * it, otherwise identical to commitDiffResolution's own removal half (including the
   * same auto-delete-the-now-empty-diff-file behavior). */
  discardDiffEvent: (params: { diffFileId: string; diffLane: EventLane; diffEventId: string }) => { diffFileDeleted: boolean }
  /** Diff Merge's "Merge": writes a freshly computed events array (see
   * utils/diff/mergeResolved.ts) into one lane of one file — the same file the resolve lane
   * it was computed from lives in, under its own `merged_<category>` lane id (see
   * deriveMergedLaneId). A plain overwrite, not an append: re-merging after resolving more
   * diff events is expected, and just replaces whatever the merged lane held before, since
   * its contents are entirely derived from its two source lanes each time. */
  writeMergedLane: (params: { fileId: string; laneId: EventLane; events: GenericEvent[] }) => void
  /** Removes one loaded file — the "bin" button in the I/O pane's Files list, and in the
   * Diff Source pane's Diff Results list. */
  unloadAnnotations: (fileId: string) => void
  /** Splits the event at `atTime` into two, unless that's within one frame of either edge. */
  splitEvent: (fileId: string, lane: EventLane, eventId: string, atTime: number) => void
  /** Replaces one behaviour lane's events wholesale — the Merge Events pane's Apply/Unmerge.
   * Tracking lanes are left alone (merging is behaviour-only). */
  replaceLaneEvents: (fileId: string, lane: EventLane, events: GenericEvent[]) => void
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
  /** Relabels one behaviour event (Event Details' label dropdown) and marks it edited.
   * Tracking events keep their labels — those come from the tracker's own state column. */
  setEventKey: (fileId: string, lane: EventLane, eventId: string, key: string) => void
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

/** After a split or resize, a merged event's members are trimmed to its new span (members
 * left with no length are discarded) — see normalizeMergedEvent. Also covers a merged
 * neighbour that a resize pushed. */
function withNormalizedMergedEvents(events: GenericEvent[]): GenericEvent[] {
  return events.some((event) => event.members) ? events.map(normalizeMergedEvent) : events
}

/** The shared removal half of commitDiffResolution/discardDiffEvent: strips one event out
 * of a diff file's lane and auto-deletes that file once it's empty across every lane. */
function removeDiffEvent(
  state: TimelineState,
  diffFileId: string,
  diffLane: EventLane,
  diffEventId: string,
): { fileOrder: string[]; filesById: Record<string, LoadedFile>; diffFileDeleted: boolean } {
  const diffFile = state.filesById[diffFileId]
  if (!diffFile) return { fileOrder: state.fileOrder, filesById: state.filesById, diffFileDeleted: false }

  const updatedDiffFile: LoadedFile = {
    ...diffFile,
    behaviourLanes: {
      ...diffFile.behaviourLanes,
      [diffLane]: (diffFile.behaviourLanes[diffLane] ?? []).filter((event) => event.id !== diffEventId),
    },
  }
  const diffFileNowEmpty = Object.values(updatedDiffFile.behaviourLanes).every((events) => events.length === 0)

  let fileOrder = state.fileOrder
  const filesById = { ...state.filesById }

  if (diffFileNowEmpty) {
    delete filesById[diffFileId]
    fileOrder = fileOrder.filter((id) => id !== diffFileId)
  } else {
    filesById[diffFileId] = updatedDiffFile
  }

  return { fileOrder, filesById, diffFileDeleted: diffFileNowEmpty }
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
          trackingMapping: data.trackingMapping,
        },
      },
    }))
    return id
  },

  loadDiffResult: (name, laneId, events, diffInfo) => {
    const id = crypto.randomUUID()
    set((state) => ({
      fileOrder: [...state.fileOrder, id],
      filesById: {
        ...state.filesById,
        [id]: {
          id,
          csvFileName: name,
          session: null,
          columnMapping: computedFileColumnMapping(),
          rawHeaders: [],
          rawRows: [],
          tags: { format: 'diff', provenance: 'ai-generated' },
          frames: [],
          behaviourLanes: { [laneId]: events },
          trackingEvents: null,
          trackingMapping: null,
          diffInfo,
        },
      },
    }))
    return id
  },

  commitDiffResolution: ({ diffFileId, diffLane, diffEventId, resolveLaneId, resolveEvent }) =>
    set((state) => {
      const diffFile = state.filesById[diffFileId]
      if (!diffFile) return state

      return {
        filesById: {
          ...state.filesById,
          [diffFileId]: {
            ...diffFile,
            behaviourLanes: {
              ...diffFile.behaviourLanes,
              [diffLane]: (diffFile.behaviourLanes[diffLane] ?? []).map((event) =>
                event.id === diffEventId ? { ...event, diffResolved: true } : event,
              ),
              [resolveLaneId]: [...(diffFile.behaviourLanes[resolveLaneId] ?? []), resolveEvent],
            },
          },
        },
      }
    }),

  discardDiffEvent: ({ diffFileId, diffLane, diffEventId }) => {
    let diffFileDeleted = false
    set((state) => {
      const removal = removeDiffEvent(state, diffFileId, diffLane, diffEventId)
      diffFileDeleted = removal.diffFileDeleted
      return { fileOrder: removal.fileOrder, filesById: removal.filesById }
    })
    return { diffFileDeleted }
  },

  writeMergedLane: ({ fileId, laneId, events }) =>
    set((state) => {
      const file = state.filesById[fileId]
      if (!file) return state
      return {
        filesById: {
          ...state.filesById,
          [fileId]: { ...file, behaviourLanes: { ...file.behaviourLanes, [laneId]: events } },
        },
      }
    }),

  unloadAnnotations: (fileId) =>
    set((state) => {
      const { [fileId]: _removed, ...rest } = state.filesById
      return { fileOrder: state.fileOrder.filter((id) => id !== fileId), filesById: rest }
    }),

  replaceLaneEvents: (fileId, lane, events) =>
    set((state) => (lane === 'tracking' ? {} : updateLaneEvents(state, fileId, lane, () => events))),

  splitEvent: (fileId, lane, eventId, atTime) =>
    set((state) => {
      const file = state.filesById[fileId]
      if (!file) return {}
      return updateLaneEvents(state, fileId, lane, (events) =>
        withNormalizedMergedEvents(splitEventAt(events, eventId, atTime, frameDurationOf(file.frames, usePlaybackStore.getState().fps))),
      )
    }),

  resizeEventEdge: (fileId, lane, eventId, edge, time, minTime, maxTime) =>
    set((state) => {
      const file = state.filesById[fileId]
      if (!file) return {}
      return updateLaneEvents(state, fileId, lane, (events) =>
        withNormalizedMergedEvents(
          resizeEventEdge(events, eventId, edge, time, frameDurationOf(file.frames, usePlaybackStore.getState().fps), minTime, maxTime),
        ),
      )
    }),

  setEventValidation: (fileId, lane, eventId, valid) =>
    set((state) => updateLaneEvents(state, fileId, lane, (events) => setEventValidation(events, eventId, valid))),

  setEventNote: (fileId, lane, eventId, note) =>
    set((state) => updateLaneEvents(state, fileId, lane, (events) => setEventNote(events, eventId, note))),

  setEventKey: (fileId, lane, eventId, key) =>
    set((state) =>
      lane === 'tracking' ? {} : updateLaneEvents(state, fileId, lane, (events) => setEventKey(events, eventId, key)),
    ),
}))
