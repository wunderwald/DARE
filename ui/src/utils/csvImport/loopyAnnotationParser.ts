import type { ColumnMapping, GenericEvent, GenericFrame } from '../../types/annotation'
import type { ParsedGenericAnnotations } from './genericAnnotationParser'
import { buildColumnIndex, requireColumnIndex } from './genericAnnotationParser'
import { parseCsvTable } from './csvTable'
import { emptyEventsColumnMapping } from './columnMapping'

const LOOPY_CATEGORICAL_FIELDS = ['Behaviour', 'Subject', 'Partner', 'Initiation', 'Termination', 'Modifiers'] as const

export interface LoopyLaneSummary {
  category: string
  count: number
  /** True if two of this category's own rows overlap in time — same-category overlap was
   * never confirmed possible from the sample files this was built against, but existing
   * selectors only degrade gracefully (never crash) if it happens, so this is surfaced as a
   * non-blocking warning rather than handled structurally. */
  hasOverlap: boolean
}

/** A descriptive-only mapping — Loopy events are built directly from fixed column roles in
 * parseLoopyAnnotationCsv below, not through buildGenericAnnotationsFromTable, so this
 * exists purely so `columnMapping` in the store/UI stays non-null and consistent in shape
 * (e.g. IOPane's `columnMapping.tracking !== null` check correctly reads false). It is
 * never used to re-parse. */
function loopyColumnMapping(): ColumnMapping {
  return {
    format: 'frames',
    timeColumn: 'Start',
    timeUnit: 'seconds',
    events: emptyEventsColumnMapping(),
    behaviour: { keyColumn: 'Value', categoricalColumns: [...LOOPY_CATEGORICAL_FIELDS], numericalColumns: [] },
    tracking: null,
  }
}

export function parseLoopyAnnotationCsv(text: string): ParsedGenericAnnotations {
  const { headers, rows } = parseCsvTable(text)
  const index = buildColumnIndex(headers)
  const col = (name: string) => requireColumnIndex(index, name)

  const scoringIdx = col('Scoring')
  const startIdx = col('Start')
  const startFrameIdx = col('Start_Frame')
  const stopIdx = col('Stop')
  const stopFrameIdx = col('Stop_Frame')
  const behaviourIdx = col('Behaviour')
  const valueIdx = col('Value')
  const subjectIdx = col('Subject')
  const partnerIdx = col('Partner')
  const initiationIdx = col('Initiation')
  const terminationIdx = col('Termination')
  const modifiersIdx = col('Modifiers')

  const behaviourLanes: Record<string, GenericEvent[]> = {}

  for (const row of rows) {
    const category = (row[behaviourIdx] ?? '').trim()
    if (category === '') continue

    const start = Number(row[startIdx])
    const stopRaw = (row[stopIdx] ?? '').trim()
    const end = stopRaw === '' ? start : Number(stopRaw)
    const frameStart = Number(row[startFrameIdx])
    const stopFrameRaw = (row[stopFrameIdx] ?? '').trim()
    const frameEnd = stopFrameRaw === '' ? frameStart : Number(stopFrameRaw)

    const event: GenericEvent = {
      id: crypto.randomUUID(),
      start,
      end,
      frameStart,
      frameEnd,
      key: (row[valueIdx] ?? '').trim(),
      categorical: {
        Behaviour: category,
        Subject: (row[subjectIdx] ?? '').trim(),
        Partner: (row[partnerIdx] ?? '').trim(),
        Initiation: (row[initiationIdx] ?? '').trim(),
        Termination: (row[terminationIdx] ?? '').trim(),
        Modifiers: (row[modifiersIdx] ?? '').trim(),
      },
      edited: false,
      valid: null,
      validationNote: '',
    }

    ;(behaviourLanes[category] ??= []).push(event)
  }

  for (const events of Object.values(behaviourLanes)) {
    events.sort((a, b) => a.start - b.start || a.end - b.end)
  }

  const boundaryTimes = Array.from(
    new Set(Object.values(behaviourLanes).flat().flatMap((event) => [event.start, event.end])),
  ).sort((a, b) => a - b)
  const frames: GenericFrame[] = boundaryTimes.map((timeS, frameIdx) => ({
    frameIdx,
    timeS,
    behaviour: { key: null, categorical: {}, numerical: {} },
    tracking: null,
  }))

  const session = rows.length > 0 ? (rows[0][scoringIdx] ?? '').trim() || null : null

  return {
    session,
    frames,
    behaviourLanes,
    trackingEvents: null,
    rawHeaders: headers,
    rawRows: rows,
    mapping: loopyColumnMapping(),
  }
}

/** For the import dialog's preview — computed over every category the file contains,
 * independent of which ones the user has checked, so unchecking one doesn't change what's
 * shown for the others. */
export function summarizeLoopyLanes(behaviourLanes: Record<string, GenericEvent[]>): LoopyLaneSummary[] {
  return Object.entries(behaviourLanes).map(([category, events]) => ({
    category,
    count: events.length,
    hasOverlap: events.some((event, i) => i > 0 && event.start < events[i - 1].end),
  }))
}

/** Keeps only the checked categories' lanes, re-deriving `frames` from just their own
 * boundary timestamps — used right before committing the import, so an unchecked
 * category's rows (and the time it alone would have extended the file's boundary) are
 * dropped from what actually gets imported, not just hidden in the UI. */
export function filterLoopyLanes(parsed: ParsedGenericAnnotations, selectedCategories: ReadonlySet<string>): ParsedGenericAnnotations {
  const behaviourLanes = Object.fromEntries(
    Object.entries(parsed.behaviourLanes).filter(([category]) => selectedCategories.has(category)),
  )
  const boundaryTimes = Array.from(
    new Set(Object.values(behaviourLanes).flat().flatMap((event) => [event.start, event.end])),
  ).sort((a, b) => a - b)
  const frames: GenericFrame[] = boundaryTimes.map((timeS, frameIdx) => ({
    frameIdx,
    timeS,
    behaviour: { key: null, categorical: {}, numerical: {} },
    tracking: null,
  }))
  return { ...parsed, behaviourLanes, frames }
}
