import type { ColumnMapping } from '../../types/annotation'

/**
 * The column mapping matching the legacy standard schema — exposed to the import dialog as
 * the "DARE AI Annotations" factory preset (see importPresets.ts, whose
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
