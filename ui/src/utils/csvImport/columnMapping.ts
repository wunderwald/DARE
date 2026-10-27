import type { ColumnMapping } from '../../types/annotation'

/** The exact column set the original (pre-generalization) pipeline always produced. */
export const LEGACY_STANDARD_COLUMNS = [
  'session',
  'frame_idx',
  'native_frame',
  'time_s',
  'x0',
  'y0',
  'x1',
  'y1',
  'state',
  'category',
  'flags',
  'n_traj',
  'presence_agreement',
  'agreement_median',
  'behaviour',
  'analysis_class',
  'unusable',
  'unclear',
  'is_test',
  'test_id',
  'test_stratum',
] as const

/** True if `headers` contains every legacy standard column (case-insensitive) — a
 * superset match, not an exact one, so a file with one extra column (e.g. a notes
 * column some export tool tacked on) doesn't lose standard-schema auto-detection. */
export function isLegacyStandardSchema(headers: string[]): boolean {
  const normalized = new Set(headers.map((header) => header.trim().toLowerCase()))
  return LEGACY_STANDARD_COLUMNS.every((column) => normalized.has(column))
}

/**
 * The column mapping matching the legacy standard schema — auto-filled by the import
 * dialog whenever `isLegacyStandardSchema` is true, and used directly (bypassing the
 * dialog) by useDevTestData.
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
    timeColumn: 'time_s',
    timeUnit: 'seconds',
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

/** Starting point for a file that doesn't match the known standard schema — forces an
 * explicit choice for every role rather than silently guessing at one. */
export function emptyColumnMapping(): ColumnMapping {
  return {
    timeColumn: '',
    timeUnit: 'seconds',
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
    tracking: null,
  }
}
