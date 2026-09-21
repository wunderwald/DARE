import type { AnnotationFrame, BehaviourEvent, TrackingEvent } from '../../store/timelineStore'

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

const REQUIRED_COLUMNS = [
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

function parseNumber(raw: string): number | null {
  const value = raw.trim()
  return value === '' ? null : Number(value)
}

function parseBoolFlag(raw: string): boolean {
  return raw.trim() === '1'
}

function parseNullableString(raw: string): string | null {
  const value = raw.trim()
  return value === '' ? null : value
}

export interface ParsedAnnotations {
  session: string | null
  frames: AnnotationFrame[]
  trackingEvents: TrackingEvent[]
  behaviourEvents: BehaviourEvent[]
}

/** Parses the AI-generated per-frame spec CSV (session, bbox, tracking + behaviour metadata). */
export function parseAnnotationCsv(text: string): ParsedAnnotations {
  const lines = parseCsvLines(text)
  if (lines.length === 0) return { session: null, frames: [], trackingEvents: [], behaviourEvents: [] }

  const [header, ...body] = lines
  const columnIndex = (name: string) => header.findIndex((column) => column.trim().toLowerCase() === name)
  const index: Record<string, number> = Object.fromEntries(REQUIRED_COLUMNS.map((name) => [name, columnIndex(name)]))

  const missing = REQUIRED_COLUMNS.filter((name) => index[name] === -1)
  if (missing.length > 0) {
    throw new Error(`CSV is missing required column(s): ${missing.join(', ')}`)
  }

  const frames: AnnotationFrame[] = body.map((cells) => {
    const cell = (name: (typeof REQUIRED_COLUMNS)[number]) => cells[index[name]] ?? ''
    const x0 = Number(cell('x0'))
    const y0 = Number(cell('y0'))
    const x1 = Number(cell('x1'))
    const y1 = Number(cell('y1'))

    return {
      frameIdx: Number(cell('frame_idx')),
      nativeFrame: Number(cell('native_frame')),
      timeS: Number(cell('time_s')),
      bbox: x0 === -1 ? null : [x0, y0, x1, y1],
      state: cell('state').trim(),
      category: cell('category').trim(),
      flags: cell('flags')
        .split('|')
        .map((flag) => flag.trim())
        .filter((flag) => flag !== ''),
      nTraj: Number(cell('n_traj')),
      presenceAgreement: parseNumber(cell('presence_agreement')),
      agreementMedian: parseNumber(cell('agreement_median')),
      behaviour: parseNullableString(cell('behaviour')),
      analysisClass: parseNullableString(cell('analysis_class')),
      unusable: parseBoolFlag(cell('unusable')),
      unclear: parseBoolFlag(cell('unclear')),
      isTest: parseBoolFlag(cell('is_test')),
      testId: parseNullableString(cell('test_id')),
      testStratum: parseNullableString(cell('test_stratum')),
    }
  })

  const session = frames.length > 0 ? (body[0][index.session]?.trim() || null) : null

  return {
    session,
    frames,
    trackingEvents: buildTrackingEvents(frames),
    behaviourEvents: buildBehaviourEvents(frames),
  }
}

interface FrameGroup {
  frames: AnnotationFrame[]
  frameStart: number
  frameEnd: number
  start: number
  end: number
}

/**
 * Groups contiguous frames (by frame_idx) that share the same grouping key,
 * as returned by `keyOf` (null means "not part of any group", e.g. no bbox
 * or no behaviour tagged, and breaks the current group without starting a
 * new one). A group's `end` is the next frame's time, so the block visually
 * covers the full duration of its last frame.
 */
function groupContiguousFrames(
  frames: AnnotationFrame[],
  keyOf: (frame: AnnotationFrame) => string | null,
): FrameGroup[] {
  const frameDuration = frames.length > 1 ? frames[1].timeS - frames[0].timeS : 0
  const groups: FrameGroup[] = []
  let groupFrames: AnnotationFrame[] = []
  let groupKey: string | null = null

  const flush = (endTime: number) => {
    if (groupFrames.length === 0) return
    groups.push({
      frames: groupFrames,
      frameStart: groupFrames[0].frameIdx,
      frameEnd: groupFrames[groupFrames.length - 1].frameIdx,
      start: groupFrames[0].timeS,
      end: endTime,
    })
    groupFrames = []
  }

  for (const frame of frames) {
    const key = keyOf(frame)
    const contiguous =
      groupFrames.length > 0 && frame.frameIdx === groupFrames[groupFrames.length - 1].frameIdx + 1
    if (key !== null && key === groupKey && contiguous) {
      groupFrames.push(frame)
    } else {
      flush(frame.timeS)
      if (key !== null) groupFrames.push(frame)
      groupKey = key
    }
  }
  flush(frames.length > 0 ? frames[frames.length - 1].timeS + frameDuration : 0)

  return groups
}

/** Tracking events: contiguous frames where a bbox is available, split on category/unusable/unclear/is_test change. */
function buildTrackingEvents(frames: AnnotationFrame[]): TrackingEvent[] {
  const groups = groupContiguousFrames(frames, (frame) =>
    frame.bbox === null ? null : `${frame.category}|${frame.unusable}|${frame.unclear}|${frame.isTest}`,
  )

  return groups.map((group) => {
    const first = group.frames[0]
    return {
      id: crypto.randomUUID(),
      start: group.start,
      end: group.end,
      frameStart: group.frameStart,
      frameEnd: group.frameEnd,
      category: first.category,
      state: first.state,
      unusable: first.unusable,
      unclear: first.unclear,
      isTest: first.isTest,
      testId: first.testId,
      testStratum: first.testStratum,
      edited: false,
      valid: null,
      validationNote: '',
    }
  })
}

/** Behaviour events: contiguous frames sharing a behaviour value, split on analysis_class/unusable/unclear/is_test change. */
function buildBehaviourEvents(frames: AnnotationFrame[]): BehaviourEvent[] {
  const groups = groupContiguousFrames(frames, (frame) =>
    frame.behaviour === null
      ? null
      : `${frame.behaviour}|${frame.analysisClass}|${frame.unusable}|${frame.unclear}|${frame.isTest}`,
  )

  return groups.map((group) => {
    const first = group.frames[0]
    return {
      id: crypto.randomUUID(),
      start: group.start,
      end: group.end,
      frameStart: group.frameStart,
      frameEnd: group.frameEnd,
      behaviour: first.behaviour!,
      analysisClass: first.analysisClass,
      unusable: first.unusable,
      unclear: first.unclear,
      isTest: first.isTest,
      testId: first.testId,
      testStratum: first.testStratum,
      edited: false,
      valid: null,
      validationNote: '',
    }
  })
}
