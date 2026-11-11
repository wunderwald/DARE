export type { EventLane } from '../store/eventDetailsStore'

/** One lane's column assignment: which header is the event-defining key, and
 * which other headers are categorical (constant within an event — a change
 * splits it) vs numerical (free to vary frame-by-frame within an event). */
export interface LaneColumnMapping {
  keyColumn: string
  categoricalColumns: string[]
  numericalColumns: string[]
}

export interface TrackingColumnMapping extends LaneColumnMapping {
  /** x0, y0, x1, y1 header names, in that order. */
  bboxColumns: [string, string, string, string]
  /** An extra "no detection this frame" convention beyond a blank cell — the legacy
   * standard mapping sets this to '-1' to reproduce the original pipeline's sentinel
   * exactly; mappings built from the import dialog leave it unset (blank-cell-only). */
  noDetectionSentinel?: string
}

/** How to interpret the raw text in the time column. 'frames' needs the video's frame rate
 * to convert to seconds — see parseTimeValue in utils/csvImport/timeConversion.ts. */
export type TimeUnit = 'seconds' | 'milliseconds' | 'timecode' | 'frames'

/** 'frames': one row per video frame/timestamp, contiguous same-key rows grouped into
 * events (the original importer). 'events': one row per event already — start/end (or
 * start/duration) read directly off that row, no grouping involved. Never carries tracking
 * data, since there's no per-frame row to hang a bounding box off of. */
export type ImportFormat = 'frames' | 'events'

export interface EventsColumnMapping {
  startColumn: string
  /** At least one of endColumn/durationColumn must be set; endColumn wins if both are. */
  endColumn: string
  durationColumn: string
}

export interface ColumnMapping {
  format: ImportFormat
  /** 'frames' format only. */
  timeColumn: string
  timeUnit: TimeUnit
  /** 'events' format only. */
  events: EventsColumnMapping
  behaviour: LaneColumnMapping
  /** null means the file declared it has no tracking data — always null for 'events'. */
  tracking: TrackingColumnMapping | null
}

export interface LaneFrameMetadata {
  categorical: Record<string, string>
  numerical: Record<string, number | null>
}

/**
 * One row of a loaded file, corresponding to one video frame.
 *
 * Invariant the parser must uphold: `frames[i]` corresponds 1:1, in order, to the raw CSV
 * row `rawRows[i]` stored alongside it in the store (see exportAnnotations.ts, which
 * depends on this for raw-passthrough export).
 *
 * Invariant: `tracking` is non-null on EVERY frame when the file's ColumnMapping.tracking
 * is non-null (the file has a tracking lane), and null on EVERY frame when it's null (the
 * file has none) — never null on some frames and present on others within one file.
 * Per-frame "no detection" is signaled by `tracking.bbox === null`, not by `tracking`
 * itself being null.
 */
export interface GenericFrame {
  frameIdx: number
  timeS: number
  behaviour: { key: string | null } & LaneFrameMetadata
  tracking: ({ bbox: [number, number, number, number] | null; key: string } & LaneFrameMetadata) | null
}

/**
 * One event: a contiguous run of frames sharing the same key + categorical metadata, in
 * one lane. Shape is deliberately exactly what timelineEdits.ts's generic helpers
 * constrain on ({id,start,end,edited} / {id,valid} / {id,validationNote}), so those stay
 * unchanged and keep working against this type with no modification.
 */
export interface GenericEvent {
  id: string
  start: number
  end: number
  /** Frame-index span at build time — like the legacy frameStart/frameEnd, this goes
   * stale the moment an edit cuts or drags a boundary; always recompute from frames via
   * timelineSelectors.ts's findRowRangeForEvent rather than trusting this directly. */
  frameStart: number
  frameEnd: number
  key: string
  /** Snapshot from the event's first frame — constant across the whole event by
   * definition (a change in any of these values is what causes a split). */
  categorical: Record<string, string>
  edited: boolean
  valid: boolean | null
  validationNote: string
  /** Present only on a diff-lane event (see computeDiff.ts) — absent on every ordinary
   * imported event. `key` is a joined summary of every reason this event was raised for
   * ('name' | 'duration' | a metadata field name | 'missing', e.g. "name + duration");
   * `diffOpinions` is the full per-source, per-reason value distribution behind it. */
  diffOpinions?: DiffOpinion[]
  /** True once Diff Resolver's "Commit" has produced a resolve event for this diff event —
   * the diff event itself is kept (not removed) so its place in the lane/Timeline stays
   * visible, just read-only and done. Only an explicit "Delete" in Diff Resolver actually
   * removes a diff event; Commit never does (see timelineStore.ts's commitDiffResolution).
   * Absent/false on every other event, diff or not. */
  diffResolved?: boolean
}

export type ImportFormatTag = 'csv' | 'loopy' | 'solomon' | 'diff'
export type ProvenanceTag = 'human-made' | 'ai-generated'

export interface FileTags {
  format: ImportFormatTag
  provenance: ProvenanceTag
}

/** One source's value for one reason a diff event was raised ('name' | 'duration' |
 * 'missing' | a compared field name), carried by a diff event — see computeDiff.ts. A
 * single diff event bundles every reason its base occurrence disagreed on, so its
 * `diffOpinions` spans multiple reasons at once (filter/group by `reason` to isolate one).
 * `value` is null only for the `missing` reason's entries (a reference with no
 * corresponding event at all). */
export interface DiffOpinion {
  reason: string
  value: string | null
  sourceFileId: string
  sourceFileName: string
  sourceProvenance: ProvenanceTag
  role: 'base' | 'reference'
  /** The full underlying source event this opinion came from — lets Event Details show
   * what each source actually annotated, not just the one field being diffed. Null only
   * for a `missing` reason's absent-reference entries, where there's no event to show. */
  sourceEvent: { key: string; start: number; end: number; categorical: Record<string, string> } | null
}
