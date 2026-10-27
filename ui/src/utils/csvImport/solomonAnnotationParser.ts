import type { ColumnMapping } from '../../types/annotation'
import type { ParsedGenericAnnotations } from './genericAnnotationParser'
import { buildGenericAnnotationsFromTable } from './genericAnnotationParser'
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

export function parseSolomonAnnotationCsv(
  text: string,
  subjectIndex: number,
  mapping: ColumnMapping,
  frameRate = 0,
): ParsedGenericAnnotations {
  const { headers, rows: rawRows } = parseCsvTable(text)
  const subjectRows = extractSubjectTable(headers, rawRows, subjectIndex)
  const result = buildGenericAnnotationsFromTable(headers, subjectRows, mapping, frameRate)
  // Extended CSV export should show the true multi-subject source data (every subject's
  // list intact) with this one subject's derived edit/validation columns appended, not a
  // lossy single-subject copy — restore the original rows after building frames/events
  // from the extracted ones. Row order/count match, so frames[i] <-> rawRows[i] stays 1:1.
  return { ...result, rawHeaders: headers, rawRows }
}
