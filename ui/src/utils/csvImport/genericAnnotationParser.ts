import type { ColumnMapping, GenericEvent, GenericFrame, LaneColumnMapping, TrackingColumnMapping } from '../../types/annotation'
import { parseCsvTable } from './csvTable'
import { parseTimeValue } from './timeConversion'

/** The one behaviour lane id every plain-CSV and Solomon Coder import uses — both formats
 * have exactly one behaviour event stream. Loopy is the one format with more than one
 * (see loopyAnnotationParser.ts), hence behaviourLanes being a record rather than a single
 * array. */
export const DEFAULT_BEHAVIOUR_LANE_ID = 'behaviour'

export interface ParsedGenericAnnotations {
  session: string | null
  frames: GenericFrame[]
  behaviourLanes: Record<string, GenericEvent[]>
  trackingEvents: GenericEvent[] | null
  rawHeaders: string[]
  rawRows: string[][]
  mapping: ColumnMapping
}

export function buildColumnIndex(headers: string[]): Map<string, number> {
  const index = new Map<string, number>()
  headers.forEach((header, i) => {
    const key = header.trim().toLowerCase()
    if (!index.has(key)) index.set(key, i)
  })
  return index
}

export function requireColumnIndex(index: Map<string, number>, columnName: string): number {
  const i = index.get(columnName.trim().toLowerCase())
  if (i === undefined) {
    throw new Error(`Column mapping references "${columnName}", which isn't in this file's header row.`)
  }
  return i
}

function parseNumber(raw: string): number | null {
  const value = raw.trim()
  return value === '' ? null : Number(value)
}

function buildFrames(headers: string[], rows: string[][], mapping: ColumnMapping, frameRate: number): GenericFrame[] {
  const index = buildColumnIndex(headers)
  const timeIdx = requireColumnIndex(index, mapping.timeColumn)
  const behaviourKeyIdx = requireColumnIndex(index, mapping.behaviour.keyColumn)
  const behaviourCatIdx = mapping.behaviour.categoricalColumns.map((c) => requireColumnIndex(index, c))
  const behaviourNumIdx = mapping.behaviour.numericalColumns.map((c) => requireColumnIndex(index, c))

  const tracking = mapping.tracking
  const trackingKeyIdx = tracking ? requireColumnIndex(index, tracking.keyColumn) : null
  const bboxIdx = tracking
    ? (tracking.bboxColumns.map((c) => requireColumnIndex(index, c)) as [number, number, number, number])
    : null
  const trackingCatIdx = tracking ? tracking.categoricalColumns.map((c) => requireColumnIndex(index, c)) : []
  const trackingNumIdx = tracking ? tracking.numericalColumns.map((c) => requireColumnIndex(index, c)) : []

  return rows.map((cells, i) => {
    const cell = (idx: number) => cells[idx] ?? ''

    const behaviourCategorical: Record<string, string> = {}
    mapping.behaviour.categoricalColumns.forEach((name, j) => {
      behaviourCategorical[name] = cell(behaviourCatIdx[j]).trim()
    })
    const behaviourNumerical: Record<string, number | null> = {}
    mapping.behaviour.numericalColumns.forEach((name, j) => {
      behaviourNumerical[name] = parseNumber(cell(behaviourNumIdx[j]))
    })

    const behaviourKeyRaw = cell(behaviourKeyIdx).trim()

    let trackingFrame: GenericFrame['tracking'] = null
    if (tracking && trackingKeyIdx !== null && bboxIdx) {
      const x0Raw = cell(bboxIdx[0]).trim()
      const noDetection = x0Raw === '' || (tracking.noDetectionSentinel !== undefined && x0Raw === tracking.noDetectionSentinel)
      const bbox: [number, number, number, number] | null = noDetection
        ? null
        : [Number(cell(bboxIdx[0])), Number(cell(bboxIdx[1])), Number(cell(bboxIdx[2])), Number(cell(bboxIdx[3]))]

      const trackingCategorical: Record<string, string> = {}
      tracking.categoricalColumns.forEach((name, j) => {
        trackingCategorical[name] = cell(trackingCatIdx[j]).trim()
      })
      const trackingNumerical: Record<string, number | null> = {}
      tracking.numericalColumns.forEach((name, j) => {
        trackingNumerical[name] = parseNumber(cell(trackingNumIdx[j]))
      })

      trackingFrame = {
        bbox,
        key: cell(trackingKeyIdx).trim(),
        categorical: trackingCategorical,
        numerical: trackingNumerical,
      }
    }

    return {
      frameIdx: i,
      timeS: parseTimeValue(cell(timeIdx), mapping.timeUnit, frameRate),
      behaviour: {
        key: behaviourKeyRaw === '' ? null : behaviourKeyRaw,
        categorical: behaviourCategorical,
        numerical: behaviourNumerical,
      },
      tracking: trackingFrame,
    }
  })
}

/** Median row-to-row time delta — used as the "expected" per-row duration for both
 * contiguity-gap detection (see groupContiguousFrames) and the trailing group's end time.
 * Median rather than the first pair's delta (as timelineStore's frameDurationOf uses) so
 * a single irregular gap near the start doesn't skew every later contiguity check. */
function computeTypicalStep(frames: GenericFrame[]): number {
  if (frames.length < 2) return 0
  const deltas: number[] = []
  for (let i = 1; i < frames.length; i += 1) deltas.push(frames[i].timeS - frames[i - 1].timeS)
  deltas.sort((a, b) => a - b)
  return deltas[Math.floor(deltas.length / 2)]
}

interface FrameGroup {
  frameStart: number
  frameEnd: number
  start: number
  end: number
  key: string
  categorical: Record<string, string>
}

/**
 * Groups contiguous frames sharing the same key + categorical metadata into events, for
 * one lane. "Contiguous" no longer means "frame_idx increases by exactly 1" (the new
 * model has no frame-index column) — it means the gap to the previous frame's time is no
 * bigger than ~1.5x the typical row-to-row step, so a genuine break in time coverage
 * (rows missing from the source file) still ends a group even if the categorical key
 * happens to match on both sides of the gap, same as the original frame_idx check did.
 */
function groupContiguousFrames(
  frames: GenericFrame[],
  typicalStep: number,
  categoricalColumns: string[],
  presentOf: (frame: GenericFrame) => boolean,
  keyValueOf: (frame: GenericFrame) => string,
  categoricalOf: (frame: GenericFrame) => Record<string, string>,
): FrameGroup[] {
  const groupKeyString = (frame: GenericFrame): string => {
    const categorical = categoricalOf(frame)
    return [keyValueOf(frame), ...categoricalColumns.map((column) => categorical[column])].join('\u0001')
  }

  const groups: FrameGroup[] = []
  let groupFrames: GenericFrame[] = []
  let groupKey: string | null = null

  const flush = (endTime: number) => {
    if (groupFrames.length === 0) return
    const first = groupFrames[0]
    const last = groupFrames[groupFrames.length - 1]
    groups.push({
      frameStart: first.frameIdx,
      frameEnd: last.frameIdx,
      start: first.timeS,
      end: endTime,
      key: keyValueOf(first),
      categorical: categoricalOf(first),
    })
    groupFrames = []
  }

  for (const frame of frames) {
    const present = presentOf(frame)
    const key = present ? groupKeyString(frame) : null
    const previous = groupFrames[groupFrames.length - 1]
    const contiguous = previous !== undefined && frame.timeS - previous.timeS <= typicalStep * 1.5
    if (key !== null && key === groupKey && contiguous) {
      groupFrames.push(frame)
    } else {
      flush(frame.timeS)
      if (key !== null) groupFrames.push(frame)
      groupKey = key
    }
  }
  flush(frames.length > 0 ? frames[frames.length - 1].timeS + typicalStep : 0)

  return groups
}

function groupsToEvents(groups: FrameGroup[]): GenericEvent[] {
  return groups.map((group) => ({
    id: crypto.randomUUID(),
    start: group.start,
    end: group.end,
    frameStart: group.frameStart,
    frameEnd: group.frameEnd,
    key: group.key,
    categorical: group.categorical,
    edited: false,
    valid: null,
    validationNote: '',
  }))
}

function buildBehaviourEvents(frames: GenericFrame[], mapping: LaneColumnMapping, typicalStep: number): GenericEvent[] {
  const groups = groupContiguousFrames(
    frames,
    typicalStep,
    mapping.categoricalColumns,
    (frame) => frame.behaviour.key !== null,
    (frame) => frame.behaviour.key!,
    (frame) => frame.behaviour.categorical,
  )
  return groupsToEvents(groups)
}

function buildTrackingEvents(frames: GenericFrame[], mapping: TrackingColumnMapping, typicalStep: number): GenericEvent[] {
  const groups = groupContiguousFrames(
    frames,
    typicalStep,
    mapping.categoricalColumns,
    (frame) => frame.tracking !== null && frame.tracking.bbox !== null,
    (frame) => frame.tracking!.key,
    (frame) => frame.tracking!.categorical,
  )
  return groupsToEvents(groups)
}

/** Parses an already-tokenized table (headers + rows) against a user- (or auto-) chosen
 * column mapping into the generic frame/event model, plus the raw rows/headers (kept for
 * raw-passthrough export — see exportAnnotations.ts). Split out from
 * parseGenericAnnotationCsv so other formats (Solomon Coder) can run their own
 * preprocessing on the table — e.g. extracting one subject's values out of per-subject
 * cell lists — before feeding it through the same frame/event-grouping logic. */
export function buildGenericAnnotationsFromTable(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  frameRate = 0,
): ParsedGenericAnnotations {
  if (rows.length === 0) {
    return {
      session: null,
      frames: [],
      behaviourLanes: { [DEFAULT_BEHAVIOUR_LANE_ID]: [] },
      trackingEvents: mapping.tracking ? [] : null,
      rawHeaders: headers,
      rawRows: rows,
      mapping,
    }
  }

  const frames = buildFrames(headers, rows, mapping, frameRate)
  const typicalStep = computeTypicalStep(frames)
  const behaviourEvents = buildBehaviourEvents(frames, mapping.behaviour, typicalStep)
  const trackingEvents = mapping.tracking ? buildTrackingEvents(frames, mapping.tracking, typicalStep) : null

  const sessionIdx = buildColumnIndex(headers).get('session')
  const session = sessionIdx !== undefined ? rows[0][sessionIdx]?.trim() || null : null

  return {
    session,
    frames,
    behaviourLanes: { [DEFAULT_BEHAVIOUR_LANE_ID]: behaviourEvents },
    trackingEvents,
    rawHeaders: headers,
    rawRows: rows,
    mapping,
  }
}

/** Builds one event straight from a single row — the 'events' format's whole job, as
 * opposed to 'frames' grouping many rows into one event. Rows with a blank key are
 * skipped, same as a blank behaviour cell in the 'frames' format never starting a group. */
function buildEventsFromTable(headers: string[], rows: string[][], mapping: ColumnMapping, frameRate: number): GenericEvent[] {
  const index = buildColumnIndex(headers)
  const startIdx = requireColumnIndex(index, mapping.events.startColumn)
  const endIdx = mapping.events.endColumn !== '' ? requireColumnIndex(index, mapping.events.endColumn) : null
  const durationIdx = mapping.events.durationColumn !== '' ? requireColumnIndex(index, mapping.events.durationColumn) : null
  const keyIdx = requireColumnIndex(index, mapping.behaviour.keyColumn)
  const catIdx = mapping.behaviour.categoricalColumns.map((c) => requireColumnIndex(index, c))

  const events: GenericEvent[] = []
  for (const cells of rows) {
    const cell = (idx: number) => cells[idx] ?? ''
    const key = cell(keyIdx).trim()
    if (key === '') continue

    const start = parseTimeValue(cell(startIdx), mapping.timeUnit, frameRate)
    const endRaw = endIdx !== null ? cell(endIdx).trim() : ''
    const durationRaw = durationIdx !== null ? cell(durationIdx).trim() : ''
    const end =
      endRaw !== ''
        ? parseTimeValue(endRaw, mapping.timeUnit, frameRate)
        : durationRaw !== ''
          ? start + parseTimeValue(durationRaw, mapping.timeUnit, frameRate)
          : start

    const categorical: Record<string, string> = {}
    mapping.behaviour.categoricalColumns.forEach((name, j) => {
      categorical[name] = cell(catIdx[j]).trim()
    })

    events.push({
      id: crypto.randomUUID(),
      start,
      end,
      frameStart: 0,
      frameEnd: 0,
      key,
      categorical,
      edited: false,
      valid: null,
      validationNote: '',
    })
  }
  events.sort((a, b) => a.start - b.start || a.end - b.end)
  return events
}

/** Parses an 'events'-format table: one event per row, no frame-level grouping. `frames`
 * is still populated — same sparse, boundary-timestamps-only convention
 * loopyAnnotationParser.ts uses — so every selector/pane built against `file.frames`
 * (extent, frameDurationOf's edit-snap granularity, etc.) keeps working unmodified. */
function buildEventsAnnotationsFromTable(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  frameRate: number,
): ParsedGenericAnnotations {
  const events = rows.length > 0 ? buildEventsFromTable(headers, rows, mapping, frameRate) : []

  const boundaryTimes = Array.from(new Set(events.flatMap((event) => [event.start, event.end]))).sort((a, b) => a - b)
  const frames: GenericFrame[] = boundaryTimes.map((timeS, frameIdx) => ({
    frameIdx,
    timeS,
    behaviour: { key: null, categorical: {}, numerical: {} },
    tracking: null,
  }))

  const sessionIdx = buildColumnIndex(headers).get('session')
  const session = rows.length > 0 && sessionIdx !== undefined ? rows[0][sessionIdx]?.trim() || null : null

  return {
    session,
    frames,
    behaviourLanes: { [DEFAULT_BEHAVIOUR_LANE_ID]: events },
    trackingEvents: null,
    rawHeaders: headers,
    rawRows: rows,
    mapping,
  }
}

/** Parses a CSV's full text against a user- (or auto-) chosen column mapping — the plain
 * CSV import entry point. Dispatches on `mapping.format`: 'frames' groups contiguous rows
 * into events (the original behaviour), 'events' reads one event straight off each row. */
export function parseGenericAnnotationCsv(text: string, mapping: ColumnMapping, frameRate = 0): ParsedGenericAnnotations {
  const { headers, rows } = parseCsvTable(text)
  return mapping.format === 'events'
    ? buildEventsAnnotationsFromTable(headers, rows, mapping, frameRate)
    : buildGenericAnnotationsFromTable(headers, rows, mapping, frameRate)
}
