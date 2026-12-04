import type { ColumnMapping, ConfidenceSettings, EventLane, GenericEvent, GenericFrame } from '../types/annotation'
import { findRowRangeForEvent } from '../store/timelineSelectors'

export const DEFAULT_CONFIDENCE_THRESHOLD = 0.5

/** The one color every uncertain event is drawn in. Red is reserved for this: ordinary event
 * colors never use red hues (see laneHue in components/TimelinePane/eventColors.ts). */
export const UNCERTAIN_EVENT_COLOR = 'hsl(0, 78%, 52%)'

/** A column named "confidence" (any case) is picked automatically when a file has one. */
export function detectConfidenceSettings(headers: string[]): ConfidenceSettings | null {
  const column = headers.find((header) => header.trim().toLowerCase() === 'confidence')
  return column ? { column, threshold: DEFAULT_CONFIDENCE_THRESHOLD } : null
}

/** The lowest confidence value within an event's current span, or null when the file has no
 * confidence column or the span holds no values. 'frames' format reads the per-frame values
 * (so the result follows edits); 'events' format uses the event's own row value. */
export function eventMinConfidence(frames: GenericFrame[], mapping: ColumnMapping, event: GenericEvent): number | null {
  const settings = mapping.confidence
  if (!settings) return null
  if (mapping.format === 'events') return event.confidence ?? null

  const range = findRowRangeForEvent(frames, event)
  if (!range) return null
  let min: number | null = null
  for (let i = range.startIndex; i <= range.endIndex; i += 1) {
    const value = frames[i].behaviour.numerical[settings.column]
    if (value === null || value === undefined || Number.isNaN(value)) continue
    if (min === null || value < min) min = value
  }
  return min
}

/** Ids of the events whose span contains at least one confidence value below the threshold. */
export function uncertainEventIds(frames: GenericFrame[], mapping: ColumnMapping, events: GenericEvent[]): Set<string> {
  const ids = new Set<string>()
  const settings = mapping.confidence
  if (!settings) return ids
  for (const event of events) {
    const min = eventMinConfidence(frames, mapping, event)
    if (min !== null && min < settings.threshold) ids.add(event.id)
  }
  return ids
}

/** uncertainEventIds for one lane of a loaded file. Confidence settings belong to a CSV
 * file's behaviour data, so the tracking lane (and every file without settings, e.g. Loopy,
 * Solomon Coder or diff files) never has uncertain events. */
export function laneUncertainEventIds(
  file: { frames: GenericFrame[]; columnMapping: ColumnMapping },
  lane: EventLane,
  events: GenericEvent[],
): Set<string> {
  if (lane === 'tracking' || !file.columnMapping.confidence) return new Set()
  return uncertainEventIds(file.frames, file.columnMapping, events)
}
