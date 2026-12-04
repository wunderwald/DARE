export type { EventLane } from '../store/eventDetailsStore'

/** One lane's column assignment: which header is the event-defining key, and
 * which other headers are categorical (constant within an event — a change
 * splits it) vs numerical (free to vary frame-by-frame within an event). */
export interface LaneColumnMapping {
  keyColumn: string
  categoricalColumns: string[]
  /** Categorical columns whose cells are semicolon-separated lists (e.g. `sources` =
   * "feral;kin;yolo") — stored as string arrays, and like any categorical column a change
   * in the list splits the event. Kept apart from categoricalColumns (never in both).
   * Optional: absent means none. */
  listColumns?: string[]
  numericalColumns: string[]
}

/** One categorical value: plain text, or for a list column (see
 * LaneColumnMapping.listColumns) the cell's trimmed, non-empty list items in file order. */
export type CategoricalValue = string | string[]

/** How to interpret the raw text in the time column. 'frames' needs the video's frame rate
 * to convert to seconds — see parseTimeValue in utils/csvImport/timeConversion.ts. */
export type TimeUnit = 'seconds' | 'milliseconds' | 'timecode' | 'frames'

/** Column roles of a tracking file — always its own file, separate from any behaviour/event
 * data (see utils/csvImport/trackingAnnotationParser.ts). One row per sampled frame, one
 * bounding box per row. Every row with a non-blank key belongs to a tracking event,
 * including rows with no bounding box (e.g. `state` = "absent"), so stretches without a
 * visible box still show up as events of their own. */
export interface TrackingColumnMapping extends LaneColumnMapping {
  timeColumn: string
  timeUnit: TimeUnit
  /** x0, y0, x1, y1 header names, in that order. */
  bboxColumns: [string, string, string, string]
  /** An extra "no detection this frame" convention beyond a blank cell — e.g. '-1', the
   * AI pipeline's sentinel for "no box". Unset means blank-cell-only. */
  noDetectionSentinel?: string
}

/** 'frames': one row per video frame/timestamp, contiguous same-key rows grouped into
 * events (the original importer). 'events': one row per event already — start/end (or
 * start/duration) read directly off that row, no grouping involved. */
export type ImportFormat = 'frames' | 'events'

export interface EventsColumnMapping {
  startColumn: string
  /** At least one of endColumn/durationColumn must be set; endColumn wins if both are. */
  endColumn: string
  durationColumn: string
}

/** Which column holds per-row confidence values (0–1) and below which value an event counts
 * as uncertain — see utils/uncertainty.ts. An event is uncertain when ANY confidence value
 * within its span is below the threshold. */
export interface ConfidenceSettings {
  column: string
  threshold: number
}

export interface ColumnMapping {
  format: ImportFormat
  /** 'frames' format only. */
  timeColumn: string
  timeUnit: TimeUnit
  /** 'events' format only. */
  events: EventsColumnMapping
  behaviour: LaneColumnMapping
  /** Uncertain-event detection for the behaviour lane — absent/null means off. */
  confidence?: ConfidenceSettings | null
}

export interface LaneFrameMetadata {
  categorical: Record<string, CategoricalValue>
  numerical: Record<string, number | null>
}

/**
 * One row of a loaded file, corresponding to one video frame.
 *
 * Invariant the parser must uphold: `frames[i]` corresponds 1:1, in order, to the raw CSV
 * row `rawRows[i]` stored alongside it in the store (see exportAnnotations.ts, which
 * depends on this for raw-passthrough export).
 *
 * Invariant: `tracking` is non-null on EVERY frame of a tracking file (tags.format
 * 'tracking', see trackingAnnotationParser.ts) and null on EVERY frame of any other file —
 * tracking and behaviour data never share a file. A tracking file's frames carry an empty
 * `behaviour` ({ key: null, ... }). Per-frame "no detection" is signaled by
 * `tracking.bbox === null`, not by `tracking` itself being null.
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
  categorical: Record<string, CategoricalValue>
  edited: boolean
  valid: boolean | null
  validationNote: string
  /** 'events' format only: the row's own confidence value, when the file's mapping has a
   * confidence column (see ConfidenceSettings). 'frames' format events read confidence off
   * their frames instead, so it stays correct after an edit moves their boundaries. */
  confidence?: number | null
  /** Present only on a merged ("meta") event made by the Merge Events pane (see
   * utils/eventMerge.ts): the original pre-merge events it consists of, in time order. The
   * meta event spans them all and is shown and edited as one event; its validation and note
   * are copied to every member. Members never have members of their own. */
  members?: GenericEvent[]
  /** Only on a member of a merged event that was absorbed as a "flicker" (a short event
   * between two events of another label): its label before the merge relabeled it. */
  originalKey?: string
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

export type ImportFormatTag = 'csv' | 'loopy' | 'solomon' | 'tracking' | 'diff'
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
  sourceEvent: { key: string; start: number; end: number; categorical: Record<string, CategoricalValue> } | null
}
