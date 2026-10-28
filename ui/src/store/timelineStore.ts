import { create } from 'zustand'
import { resizeEventEdge, setEventNote, setEventValidation, splitEventAt } from './timelineEdits'
import { frameDurationOf } from './timelineSelectors'
import { usePlaybackStore } from './playbackStore'
import type { ColumnMapping, EventLane, FileTags, GenericEvent, GenericFrame } from '../types/annotation'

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

/** Present only on a `LoadedFile` created by committing a diff resolution (see
 * DiffResolverPane) — absent on every other file, diff files included. `sourceDiffFileId`
 * is the diff file this resolve file was (and keeps being) resolved from — looked up each
 * commit so every resolution for the same diff file lands in the same resolve file/lane
 * rather than creating a new one each time. */
export interface ResolveInfo {
  sourceDiffFileId: string
}

/** True for a computed file (a diff result or a resolve result) — never a real import.
 * The one place "is this read-only, like IOPane/TimelinePane/EventDetailsPane all need to
 * know" is decided, so a resolve file automatically gets the exact same treatment a diff
 * file already does, per "the events of the resolve lane are — like diff events —
 * read-only." */
export function isComputedFile(file: LoadedFile): boolean {
  return file.diffInfo !== undefined || file.resolveInfo !== undefined
}

/** A computed (diff or resolve) file's own placeholder column mapping — never used to
 * re-parse (neither kind of file comes from a column mapping at all), kept only so
 * `columnMapping` stays non-null for UI consistency (e.g. IOPane's
 * `columnMapping.tracking !== null` check correctly reads false). */
function computedFileColumnMapping(): ColumnMapping {
  return {
    timeColumn: '',
    timeUnit: 'seconds',
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
    tracking: null,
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
   * plain CSV and Solomon Coder imports, one entry per distinct category for Loopy, or one
   * entry (a `diff_<category>` lane) for a computed diff file. */
  behaviourLanes: Record<string, GenericEvent[]>
  /** null when this file declared it has no tracking data. */
  trackingEvents: GenericEvent[] | null
  /** Present only on a file created by "Create Diff Events" — see DiffInfo. */
  diffInfo?: DiffInfo
  /** Present only on a file created by committing a diff resolution — see ResolveInfo. */
  resolveInfo?: ResolveInfo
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
   * explicit "Delete" (discardDiffEvent below) ever removes a diff event — and
   * finds-or-creates the matching resolve file (one per diff file, reused across commits)
   * to append the resolved event into. Done as a single set() — not separate calls — so
   * there's never an intermediate state where the diff event is marked resolved but its
   * resolve event isn't there yet. */
  commitDiffResolution: (params: {
    diffFileId: string
    diffLane: EventLane
    diffEventId: string
    resolveFileName: string
    resolveLaneId: EventLane
    resolveEvent: GenericEvent
  }) => { resolveFileId: string }
  /** Diff Resolver's "Delete" — discards one diff event with no resolve event spawned for
   * it, otherwise identical to commitDiffResolution's own removal half (including the
   * same auto-delete-the-now-empty-diff-file behavior). */
  discardDiffEvent: (params: { diffFileId: string; diffLane: EventLane; diffEventId: string }) => { diffFileDeleted: boolean }
  /** Removes one loaded file — the "bin" button in the I/O pane's Files list, and in the
   * Diff Source pane's Diff Results list. */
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
          diffInfo,
        },
      },
    }))
    return id
  },

  commitDiffResolution: ({ diffFileId, diffLane, diffEventId, resolveFileName, resolveLaneId, resolveEvent }) => {
    let resolveFileId = ''

    set((state) => {
      const diffFile = state.filesById[diffFileId]
      if (!diffFile) return state

      let fileOrder = state.fileOrder
      const filesById: Record<string, LoadedFile> = {
        ...state.filesById,
        [diffFileId]: {
          ...diffFile,
          behaviourLanes: {
            ...diffFile.behaviourLanes,
            [diffLane]: (diffFile.behaviourLanes[diffLane] ?? []).map((event) =>
              event.id === diffEventId ? { ...event, diffResolved: true } : event,
            ),
          },
        },
      }

      let resolveFile = fileOrder.map((id) => filesById[id]).find((file) => file.resolveInfo?.sourceDiffFileId === diffFileId)
      if (!resolveFile) {
        resolveFile = {
          id: crypto.randomUUID(),
          csvFileName: resolveFileName,
          session: null,
          columnMapping: computedFileColumnMapping(),
          rawHeaders: [],
          rawRows: [],
          // 'human-made': a resolve file is the adjudicated result of a human stepping
          // through each disagreement, even though individual opinions behind it may have
          // come from AI sources.
          tags: { format: 'resolve', provenance: 'human-made' },
          frames: [],
          behaviourLanes: {},
          trackingEvents: null,
          resolveInfo: { sourceDiffFileId: diffFileId },
        }
        fileOrder = [...fileOrder, resolveFile.id]
      }
      resolveFileId = resolveFile.id

      filesById[resolveFile.id] = {
        ...resolveFile,
        behaviourLanes: {
          ...resolveFile.behaviourLanes,
          [resolveLaneId]: [...(resolveFile.behaviourLanes[resolveLaneId] ?? []), resolveEvent],
        },
      }

      return { fileOrder, filesById }
    })

    return { resolveFileId }
  },

  discardDiffEvent: ({ diffFileId, diffLane, diffEventId }) => {
    let diffFileDeleted = false
    set((state) => {
      const removal = removeDiffEvent(state, diffFileId, diffLane, diffEventId)
      diffFileDeleted = removal.diffFileDeleted
      return { fileOrder: removal.fileOrder, filesById: removal.filesById }
    })
    return { diffFileDeleted }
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
