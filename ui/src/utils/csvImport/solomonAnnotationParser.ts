import type { ColumnMapping, GenericEvent, GenericFrame } from '../../types/annotation'
import type { ParsedGenericAnnotations } from './genericAnnotationParser'
import { DEFAULT_BEHAVIOUR_LANE_ID, buildColumnIndex, buildGenericAnnotationsFromTable, requireColumnIndex } from './genericAnnotationParser'
import { parseCsvTable } from './csvTable'

/** True if any row's cell in this column is a semicolon-joined list — Solomon Coder codes
 * multiple subjects at once, and any column that varies per subject stores its values as
 * `segment[N] = subject N's value` (most segments blank, since only one or a few subjects
 * exhibit a given behaviour at a given sample). A column that's never semicolon-joined is a
 * plain scalar shared across every subject (e.g. the real time axis) — this is a
 * structural, per-file test, not a hardcoded column name. */
function isListColumn(rows: string[][], columnIdx: number): boolean {
  return rows.some((row) => (row[columnIdx] ?? '').includes(';'))
}

function listColumnIndices(headers: string[], rows: string[][]): Set<number> {
  return new Set(headers.map((_, i) => i).filter((i) => isListColumn(rows, i)))
}

/** How many subjects this file codes — the longest semicolon-joined list found in any list
 * column. Every list column is expected to share this length, but each row is read
 * defensively (out-of-range segments are treated as blank) in case an export is
 * inconsistent. */
export function detectSolomonSubjectCount(headers: string[], rows: string[][]): number {
  const listColumns = listColumnIndices(headers, rows)
  let max = 1
  for (const columnIdx of listColumns) {
    for (const row of rows) {
      const segments = (row[columnIdx] ?? '').split(';')
      if (segments.length > max) max = segments.length
    }
  }
  return max
}

/** Resolves every per-subject list column down to one subject's value, leaving scalar
 * columns untouched. Row count/order is unchanged — a per-cell substitution, not a filter
 * — so `frames[i] <-> rawRows[i]` stays 1:1 by row identity afterward. */
function extractSubjectTable(headers: string[], rows: string[][], subjectIndex: number): string[][] {
  const listColumns = listColumnIndices(headers, rows)
  return rows.map((row) =>
    row.map((cell, i) => {
      if (!listColumns.has(i)) return cell
      const segments = cell.split(';')
      return (segments[subjectIndex] ?? '').trim()
    }),
  )
}

/** Every header except the real time axis — "Time" is always exactly that one reserved
 * column name (confirmed against real exports; after csvTable's header dedup there's never
 * more than one column literally named "Time"), so everything else is a candidate category
 * the dialog lets the user check/uncheck, one lane per checked column. No column names are
 * hardcoded beyond "Time" itself — this doesn't assume anything about a lab's ethogram. */
export function solomonCategoryColumns(headers: string[]): string[] {
  const timeIdx = buildColumnIndex(headers).get('time')
  return headers.filter((_, i) => i !== timeIdx)
}

/** A single-column, metadata-free mapping — Solomon events have only a name, no
 * categorical/numerical tags — used once per selected column via
 * buildGenericAnnotationsFromTable's existing contiguous-same-value grouping, reused
 * rather than reimplemented. */
function columnMappingFor(column: string): ColumnMapping {
  return {
    timeColumn: 'Time',
    timeUnit: 'seconds',
    behaviour: { keyColumn: column, categoricalColumns: [], numericalColumns: [] },
    tracking: null,
  }
}

/** Descriptive-only — Solomon's real lanes are built per selected column below (one call to
 * buildGenericAnnotationsFromTable each), not through one shared mapping, since there's no
 * single "key column" once more than one column is selected. Kept only so `columnMapping`
 * stays non-null for UI consistency (e.g. IOPane's `columnMapping.tracking !== null`
 * check) — never used to re-parse. */
function solomonColumnMapping(): ColumnMapping {
  return {
    timeColumn: 'Time',
    timeUnit: 'seconds',
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
    tracking: null,
  }
}

/**
 * Parses a Solomon Coder file for one subject: `selectedColumns` (from
 * solomonCategoryColumns) each become their own lane, grouped by nothing but "the column's
 * own value stays the same" — no categorical/numerical metadata, matching the format (each
 * column is an independent ethogram dimension, not one lane with sub-tags).
 */
export function parseSolomonAnnotationCsv(text: string, subjectIndex: number, selectedColumns: string[]): ParsedGenericAnnotations {
  const { headers, rows: rawRows } = parseCsvTable(text)
  const timeIdx = requireColumnIndex(buildColumnIndex(headers), 'Time')
  const subjectRows = extractSubjectTable(headers, rawRows, subjectIndex)

  // Built directly from the (always-scalar) Time column, independent of which columns are
  // selected — real per-sample frames, not sparse synthetic boundaries, since Solomon data
  // genuinely is periodic.
  const frames: GenericFrame[] = subjectRows.map((row, i) => ({
    frameIdx: i,
    timeS: Number(row[timeIdx]),
    behaviour: { key: null, categorical: {}, numerical: {} },
    tracking: null,
  }))

  const behaviourLanes: Record<string, GenericEvent[]> = {}
  for (const column of selectedColumns) {
    const result = buildGenericAnnotationsFromTable(headers, subjectRows, columnMappingFor(column))
    behaviourLanes[column] = result.behaviourLanes[DEFAULT_BEHAVIOUR_LANE_ID] ?? []
  }

  const sessionIdx = buildColumnIndex(headers).get('session')
  const session = rawRows.length > 0 && sessionIdx !== undefined ? (rawRows[0][sessionIdx] ?? '').trim() || null : null

  return {
    session,
    frames,
    behaviourLanes,
    trackingEvents: null,
    // The true, original multi-subject rows — every subject's semicolon-joined list intact
    // — not the single-subject-extracted copy, so Extended CSV-style raw-passthrough export
    // (should it ever apply here) would show real source data. Row order/count match
    // `subjectRows` exactly, so `frames[i] <-> rawRows[i]` stays 1:1.
    rawHeaders: headers,
    rawRows,
    mapping: solomonColumnMapping(),
  }
}
