import type { ColumnMapping, EventsColumnMapping, ImportFormat } from '../../types/annotation'

export function emptyEventsColumnMapping(): EventsColumnMapping {
  return { startColumn: '', endColumn: '', durationColumn: '' }
}

/**
 * The column mapping matching the legacy standard schema — exposed to the import dialog as
 * the "DARE AI Frames" factory preset (see importPresets.ts, whose
 * `presetMatchesHeaders` is what decides whether to auto-apply it for a given file), and
 * used directly (bypassing the dialog) by useDevTestData.
 *
 * `unusable`/`unclear`/`is_test`/`test_id`/`test_stratum` appear in BOTH lanes' categorical
 * lists: in the original pipeline these five per-frame flags were part of both the
 * tracking and the behaviour grouping key simultaneously, so reproducing that means one
 * header can carry a role in more than one lane.
 *
 * `state`/`test_id`/`test_stratum` are classified as categorical here even though the
 * original pipeline didn't treat them as event-boundary fields — under the new strict
 * two-bucket model there's no "categorical but non-splitting" bucket, so loading the same
 * legacy file through this mapping can now produce different (typically more) event
 * boundaries than before, wherever these fields used to vary within what was one event.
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
    tracking: {
      keyColumn: 'category',
      bboxColumns: ['x0', 'y0', 'x1', 'y1'],
      noDetectionSentinel: '-1',
      categoricalColumns: ['state', 'flags', 'unusable', 'unclear', 'is_test', 'test_id', 'test_stratum'],
      numericalColumns: ['n_traj', 'presence_agreement', 'agreement_median'],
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
    tracking: null,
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
    tracking: null,
  }
}

/** Every column name a mapping references by role, blank ones dropped — the set that has
 * to actually exist in a file's header row for the mapping to parse it at all. */
export function mappingColumns(mapping: ColumnMapping): string[] {
  if (mapping.format === 'events') {
    return [
      mapping.events.startColumn,
      mapping.events.endColumn,
      mapping.events.durationColumn,
      mapping.behaviour.keyColumn,
      ...mapping.behaviour.categoricalColumns,
    ].filter((column) => column !== '')
  }

  const columns = [
    mapping.timeColumn,
    mapping.behaviour.keyColumn,
    ...mapping.behaviour.categoricalColumns,
    ...mapping.behaviour.numericalColumns,
  ]
  if (mapping.tracking) {
    columns.push(
      mapping.tracking.keyColumn,
      ...mapping.tracking.bboxColumns,
      ...mapping.tracking.categoricalColumns,
      ...mapping.tracking.numericalColumns,
    )
  }
  return columns.filter((column) => column !== '')
}

/** The mapping's referenced columns (deduplicated) that aren't actually present in `headers`
 * (case-insensitive) — e.g. a preset built for a different file, or a column renamed/removed
 * since a mapping was saved. Drives the dialog's red "missing" highlighting and import gate. */
export function missingMappingColumns(mapping: ColumnMapping, headers: string[]): string[] {
  const normalizedHeaders = new Set(headers.map((header) => header.trim().toLowerCase()))
  const seen = new Set<string>()
  const missing: string[] = []
  for (const column of mappingColumns(mapping)) {
    const key = column.trim().toLowerCase()
    if (normalizedHeaders.has(key) || seen.has(key)) continue
    seen.add(key)
    missing.push(column)
  }
  return missing
}
