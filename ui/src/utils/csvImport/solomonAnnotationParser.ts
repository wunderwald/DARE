import type { ColumnMapping, GenericEvent, GenericFrame } from '../../types/annotation'
import type { ParsedGenericAnnotations } from './genericAnnotationParser'
import { DEFAULT_BEHAVIOUR_LANE_ID, buildColumnIndex, buildGenericAnnotationsFromTable, requireColumnIndex } from './genericAnnotationParser'
import { parseCsvTable } from './csvTable'
import { emptyEventsColumnMapping } from './columnMapping'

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

/** An already-tokenized table plus its list-column scan, both of which are an O(columns ×
 * rows) pass over the whole file — built once per file (see ImportSolomonDialog) and reused
 * across every subject/column lookup instead of being redone each time. */
export interface SolomonTable {
  headers: string[]
  rows: string[][]
  listColumns: Set<number>
}

export function buildSolomonTable(headers: string[], rows: string[][]): SolomonTable {
  return { headers, rows, listColumns: listColumnIndices(headers, rows) }
}

/** How many subjects this file codes — the longest semicolon-joined list found in any list
 * column. Every list column is expected to share this length, but each row is read
 * defensively (out-of-range segments are treated as blank) in case an export is
 * inconsistent. */
export function detectSolomonSubjectCount(table: SolomonTable): number {
  let max = 1
  for (const columnIdx of table.listColumns) {
    for (const row of table.rows) {
      const segments = (row[columnIdx] ?? '').split(';')
      if (segments.length > max) max = segments.length
    }
  }
  return max
}

/** Resolves every per-subject list column down to one subject's value, leaving scalar
 * columns untouched. Row count/order is unchanged — a per-cell substitution, not a filter
 * — so `frames[i] <-> rawRows[i]` stays 1:1 by row identity afterward. */
function extractSubjectTable(table: SolomonTable, subjectIndex: number): string[][] {
  return table.rows.map((row) =>
    row.map((cell, i) => {
      if (!table.listColumns.has(i)) return cell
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
    format: 'frames',
    timeColumn: 'Time',
    timeUnit: 'seconds',
    events: emptyEventsColumnMapping(),
    behaviour: { keyColumn: column, categoricalColumns: [], numericalColumns: [] },
    tracking: null,
  }
}

/** Descriptive-only — Solomon's real lanes are built per selected column (one call to
 * buildGenericAnnotationsFromTable each), not through one shared mapping, since there's no
 * single "key column" once more than one column is selected. Kept only so `columnMapping`
 * stays non-null for UI consistency (e.g. IOPane's `columnMapping.tracking !== null`
 * check) — never used to re-parse. */
export function solomonColumnMapping(): ColumnMapping {
  return {
    format: 'frames',
    timeColumn: 'Time',
    timeUnit: 'seconds',
    events: emptyEventsColumnMapping(),
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
    tracking: null,
  }
}

export interface SolomonSubjectFrames {
  subjectRows: string[][]
  frames: GenericFrame[]
  session: string | null
}

/** The part of a subject's data that's independent of which columns are checked — the real
 * per-sample frame axis, built directly from the (always-scalar) Time column. Computed once
 * per subject and reused for every column's event derivation below, rather than re-extracted
 * on every checkbox toggle. */
export function extractSolomonSubjectFrames(table: SolomonTable, subjectIndex: number): SolomonSubjectFrames {
  const timeIdx = requireColumnIndex(buildColumnIndex(table.headers), 'Time')
  const subjectRows = extractSubjectTable(table, subjectIndex)
  const frames: GenericFrame[] = subjectRows.map((row, i) => ({
    frameIdx: i,
    timeS: Number(row[timeIdx]),
    behaviour: { key: null, categorical: {}, numerical: {} },
    tracking: null,
  }))

  const sessionIdx = buildColumnIndex(table.headers).get('session')
  const session = table.rows.length > 0 && sessionIdx !== undefined ? (table.rows[0][sessionIdx] ?? '').trim() || null : null

  return { subjectRows, frames, session }
}

/** One column's events for one subject, given that subject's already-extracted rows
 * (see extractSolomonSubjectFrames) — the one genuinely expensive step (a full
 * frame-build + contiguous-run grouping pass), isolated per (subject, column) pair so a
 * caller can cache it independently of which columns happen to be checked right now. */
export function solomonColumnEvents(headers: string[], subjectRows: string[][], column: string): GenericEvent[] {
  const result = buildGenericAnnotationsFromTable(headers, subjectRows, columnMappingFor(column))
  return result.behaviourLanes[DEFAULT_BEHAVIOUR_LANE_ID] ?? []
}

/**
 * Parses a Solomon Coder file for one subject: `selectedColumns` (from
 * solomonCategoryColumns) each become their own lane, grouped by nothing but "the column's
 * own value stays the same" — no categorical/numerical metadata, matching the format (each
 * column is an independent ethogram dimension, not one lane with sub-tags).
 *
 * This re-tokenizes `text` and re-derives everything from scratch, so it's only meant for a
 * one-shot parse (the final Import commit — see loadSolomon.ts). Anything that needs to run
 * repeatedly as the user tweaks the dialog (subject/column selection) should build a
 * SolomonTable once and reuse extractSolomonSubjectFrames/solomonColumnEvents instead — see
 * ImportSolomonDialog.
 */
export function parseSolomonAnnotationCsv(text: string, subjectIndex: number, selectedColumns: string[]): ParsedGenericAnnotations {
  const { headers, rows: rawRows } = parseCsvTable(text)
  const table = buildSolomonTable(headers, rawRows)
  const { subjectRows, frames, session } = extractSolomonSubjectFrames(table, subjectIndex)

  const behaviourLanes: Record<string, GenericEvent[]> = {}
  for (const column of selectedColumns) {
    behaviourLanes[column] = solomonColumnEvents(headers, subjectRows, column)
  }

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
