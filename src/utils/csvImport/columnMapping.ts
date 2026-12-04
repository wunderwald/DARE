import type { ColumnMapping, EventsColumnMapping, ImportFormat, TrackingColumnMapping } from '../../types/annotation'
import { DEFAULT_CONFIDENCE_THRESHOLD } from '../uncertainty'

export function emptyEventsColumnMapping(): EventsColumnMapping {
  return { startColumn: '', endColumn: '', durationColumn: '' }
}

/**
 * The behaviour column mapping matching the legacy standard schema (the old combined
 * behaviour + tracking CSVs) — exposed to the import dialog as the "DARE AI Frames" factory
 * preset (see importPresets.ts, whose `presetMatchesHeaders` is what decides whether to
 * auto-apply it for a given file). Tracking columns in such a file are ignored here — they can be imported
 * separately through the tracking importer (see legacyTrackingColumnMapping below).
 *
 * `state`/`test_id`/`test_stratum` are classified as categorical here even though the
 * original pipeline didn't treat them as event-boundary fields — under the strict
 * two-bucket model there's no "categorical but non-splitting" bucket, so loading the same
 * legacy file through this mapping can produce different (typically more) event
 * boundaries than the original pipeline did.
 */
export function legacyStandardColumnMapping(): ColumnMapping {
  return {
    format: 'frames',
    timeColumn: 'time_s',
    timeUnit: 'seconds',
    events: emptyEventsColumnMapping(),
    behaviour: {
      keyColumn: 'behaviour',
      categoricalColumns: ['analysis_class', 'unusable', 'unclear', 'is_test', 'test_id', 'test_stratum'],
      numericalColumns: [],
    },
  }
}

/** The column mapping matching the event-segments schema used by `ce_*_segments_*.csv`
 * sample files — exposed to the import dialog as the "DARE AI Events" factory preset.
 * `video_id`/`start_utc` are left untagged (an identifier and a redundant wall-clock
 * timestamp, not per-event metadata worth surfacing), `end_s` is preferred over
 * `duration_s` for the end time since it needs no addition to use. */
export function eventsStandardColumnMapping(): ColumnMapping {
  return {
    format: 'events',
    timeColumn: '',
    timeUnit: 'seconds',
    events: { startColumn: 'start_s', endColumn: 'end_s', durationColumn: '' },
    behaviour: {
      keyColumn: 'label',
      categoricalColumns: ['video_agrees', 'tag_agrees', 'bird_in_frame'],
      numericalColumns: [],
    },
  }
}

/** The column mapping for the AI pipeline's `*_steps.csv` files: one row per fixed-length
 * step (start_s/end_s, 0.2 s apart), exposed as the "DARE AI Steps" factory preset. Read as
 * 'frames' format on `start_s` so consecutive steps with the same label and metadata merge
 * into one event — reading each row as its own event would give hundreds of 0.2 s events.
 * `sources` is a list column ("feral;kin;yolo"), so a change in which models agree splits
 * the event; `confidence` varies step by step, so it's numerical (plotted, never splits).
 * `n_sources` is left out: it's just the length of `sources`. */
export function stepsStandardColumnMapping(): ColumnMapping {
  return {
    format: 'frames',
    timeColumn: 'start_s',
    timeUnit: 'seconds',
    events: emptyEventsColumnMapping(),
    behaviour: {
      keyColumn: 'label',
      categoricalColumns: ['truth', 'acc_tag'],
      listColumns: ['sources'],
      numericalColumns: ['confidence'],
    },
    confidence: { column: 'confidence', threshold: DEFAULT_CONFIDENCE_THRESHOLD },
  }
}

/** Starting point for a file that doesn't match the known standard schema — forces an
 * explicit choice for every role rather than silently guessing at one. */
export function emptyColumnMapping(format: ImportFormat = 'frames'): ColumnMapping {
  return {
    format,
    timeColumn: '',
    timeUnit: 'seconds',
    events: emptyEventsColumnMapping(),
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
  }
}

/** The tracking mapping for the AI pipeline's `*_boxes.csv` files (session, frame_idx,
 * native_frame, time_s, x0..y1, state) — exposed as the "DARE AI Boxes" tracking preset.
 * `state` is the event key, so every distinct state value ("sam3", "absent", ...) becomes
 * its own kind of tracking event, and "-1" coordinates mean "no box this frame". */
export function boxesTrackingColumnMapping(): TrackingColumnMapping {
  return {
    timeColumn: 'time_s',
    timeUnit: 'seconds',
    keyColumn: 'state',
    bboxColumns: ['x0', 'y0', 'x1', 'y1'],
    noDetectionSentinel: '-1',
    categoricalColumns: [],
    numericalColumns: [],
  }
}

/** The tracking half of the legacy combined schema (see legacyStandardColumnMapping) —
 * exposed as the "DARE AI Frames (tracking)" preset, so old combined files can still
 * provide bounding boxes, imported as their own tracking file. `unusable`/`unclear`/
 * `is_test`/`test_id`/`test_stratum` are categorical in both this and the behaviour
 * mapping: the original pipeline used these per-frame flags in both grouping keys. */
export function legacyTrackingColumnMapping(): TrackingColumnMapping {
  return {
    timeColumn: 'time_s',
    timeUnit: 'seconds',
    keyColumn: 'category',
    bboxColumns: ['x0', 'y0', 'x1', 'y1'],
    noDetectionSentinel: '-1',
    categoricalColumns: ['state', 'flags', 'unusable', 'unclear', 'is_test', 'test_id', 'test_stratum'],
    numericalColumns: ['n_traj', 'presence_agreement', 'agreement_median'],
  }
}

export function emptyTrackingColumnMapping(): TrackingColumnMapping {
  return {
    timeColumn: '',
    timeUnit: 'seconds',
    keyColumn: '',
    bboxColumns: ['', '', '', ''],
    noDetectionSentinel: '-1',
    categoricalColumns: [],
    numericalColumns: [],
  }
}

/** Every column name a mapping references by role, blank ones dropped — the set that has
 * to actually exist in a file's header row for the mapping to parse it at all. */
export function mappingColumns(mapping: ColumnMapping): string[] {
  const confidenceColumn = mapping.confidence?.column ?? ''
  if (mapping.format === 'events') {
    return [
      confidenceColumn,
      mapping.events.startColumn,
      mapping.events.endColumn,
      mapping.events.durationColumn,
      mapping.behaviour.keyColumn,
      ...mapping.behaviour.categoricalColumns,
      ...(mapping.behaviour.listColumns ?? []),
    ].filter((column) => column !== '')
  }

  return [
    confidenceColumn,
    mapping.timeColumn,
    mapping.behaviour.keyColumn,
    ...mapping.behaviour.categoricalColumns,
    ...(mapping.behaviour.listColumns ?? []),
    ...mapping.behaviour.numericalColumns,
  ].filter((column) => column !== '')
}

/** Tracking counterpart of mappingColumns. */
export function trackingMappingColumns(mapping: TrackingColumnMapping): string[] {
  return [
    mapping.timeColumn,
    mapping.keyColumn,
    ...mapping.bboxColumns,
    ...mapping.categoricalColumns,
    ...(mapping.listColumns ?? []),
    ...mapping.numericalColumns,
  ].filter((column) => column !== '')
}

/** The given columns (deduplicated) that aren't actually present in `headers`
 * (case-insensitive) — e.g. a preset built for a different file, or a column renamed/removed
 * since a mapping was saved. Drives the dialogs' red "missing" highlighting and import gate. */
export function missingColumns(columns: string[], headers: string[]): string[] {
  const normalizedHeaders = new Set(headers.map((header) => header.trim().toLowerCase()))
  const seen = new Set<string>()
  const missing: string[] = []
  for (const column of columns) {
    const key = column.trim().toLowerCase()
    if (normalizedHeaders.has(key) || seen.has(key)) continue
    seen.add(key)
    missing.push(column)
  }
  return missing
}

export function missingMappingColumns(mapping: ColumnMapping, headers: string[]): string[] {
  return missingColumns(mappingColumns(mapping), headers)
}

export function missingTrackingMappingColumns(mapping: TrackingColumnMapping, headers: string[]): string[] {
  return missingColumns(trackingMappingColumns(mapping), headers)
}
