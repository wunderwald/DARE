import type { GenericFrame, TrackingColumnMapping } from '../../types/annotation'
import { parseCsvTable } from './csvTable'
import { emptyColumnMapping } from './columnMapping'
import { parseTimeValue } from './timeConversion'
import type { ParsedGenericAnnotations } from './genericAnnotationParser'
import {
  buildColumnIndex,
  computeTypicalStep,
  groupContiguousFrames,
  groupsToEvents,
  parseNumber,
  requireColumnIndex,
} from './genericAnnotationParser'

function buildTrackingFrames(headers: string[], rows: string[][], mapping: TrackingColumnMapping, frameRate: number): GenericFrame[] {
  const index = buildColumnIndex(headers)
  const timeIdx = requireColumnIndex(index, mapping.timeColumn)
  const keyIdx = requireColumnIndex(index, mapping.keyColumn)
  const bboxIdx = mapping.bboxColumns.map((c) => requireColumnIndex(index, c)) as [number, number, number, number]
  const catIdx = mapping.categoricalColumns.map((c) => requireColumnIndex(index, c))
  const numIdx = mapping.numericalColumns.map((c) => requireColumnIndex(index, c))

  return rows.map((cells, i) => {
    const cell = (idx: number) => (cells[idx] ?? '').trim()

    const x0Raw = cell(bboxIdx[0])
    const noDetection = x0Raw === '' || (mapping.noDetectionSentinel !== undefined && x0Raw === mapping.noDetectionSentinel)
    const bbox: [number, number, number, number] | null = noDetection
      ? null
      : [Number(x0Raw), Number(cell(bboxIdx[1])), Number(cell(bboxIdx[2])), Number(cell(bboxIdx[3]))]

    const categorical: Record<string, string> = {}
    mapping.categoricalColumns.forEach((name, j) => {
      categorical[name] = cell(catIdx[j])
    })
    const numerical: Record<string, number | null> = {}
    mapping.numericalColumns.forEach((name, j) => {
      numerical[name] = parseNumber(cell(numIdx[j]))
    })

    return {
      frameIdx: i,
      timeS: parseTimeValue(cell(timeIdx), mapping.timeUnit, frameRate),
      behaviour: { key: null, categorical: {}, numerical: {} },
      tracking: { bbox, key: cell(keyIdx), categorical, numerical },
    }
  })
}

/**
 * Parses a tracking CSV (one row per sampled frame, one bounding box per row) into a
 * tracking-only file: `frames` carry the per-frame boxes for the video overlay, and
 * `trackingEvents` group contiguous rows sharing the same key + categorical values.
 *
 * Unlike behaviour grouping, a row doesn't need a box to be part of an event — only a
 * non-blank key. So a run of e.g. `state` = "absent" rows (no box) becomes an "absent"
 * event of its own rather than a gap, and every key value the file uses becomes its own
 * kind of event, with no list of known values to keep up to date.
 */
export function parseTrackingCsv(text: string, mapping: TrackingColumnMapping, frameRate = 0): ParsedGenericAnnotations {
  const { headers, rows } = parseCsvTable(text)
  const frames = rows.length > 0 ? buildTrackingFrames(headers, rows, mapping, frameRate) : []
  const typicalStep = computeTypicalStep(frames)

  const groups = groupContiguousFrames(
    frames,
    typicalStep,
    mapping.categoricalColumns,
    (frame) => frame.tracking !== null && frame.tracking.key !== '',
    (frame) => frame.tracking!.key,
    (frame) => frame.tracking!.categorical,
  )

  const sessionIdx = buildColumnIndex(headers).get('session')
  const session = rows.length > 0 && sessionIdx !== undefined ? rows[0][sessionIdx]?.trim() || null : null

  return {
    session,
    frames,
    behaviourLanes: {},
    trackingEvents: groupsToEvents(groups),
    rawHeaders: headers,
    rawRows: rows,
    mapping: emptyColumnMapping(),
    trackingMapping: mapping,
  }
}
