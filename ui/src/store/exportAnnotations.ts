import { usePlaybackStore } from './playbackStore'
import { useTimelineStore } from './timelineStore'
import type { GenericEvent, GenericFrame } from './timelineStore'
import { findActiveEvent } from './timelineSelectors'
import { DEFAULT_BEHAVIOUR_LANE_ID } from '../utils/csvImport/genericAnnotationParser'
import { downloadTextFile } from '../utils/downloadTextFile'

/** The id shared by the video/CSV file names (e.g. "1I7A2261"), used as the base for both
 * export file names. Falls back to the loaded CSV's own file name (minus extension), then
 * to a generic name, for the (unexpected) case a CSV loaded without a `session` value. */
export function exportIdFor(session: string | null, csvFileName: string | null): string {
  if (session) return session
  if (csvFileName) return csvFileName.replace(/\.[^./]+$/, '')
  return 'export'
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function formatVerdict(valid: boolean | null): string {
  return valid === null ? '' : valid ? 'valid' : 'invalid'
}

/** Where a frame sits within its lane's event, found by comparing against the neighboring
 * frames' active events rather than the event's own (possibly stale, post-edit) frameStart/
 * frameEnd — "start_end" for a one-frame event, blank for a frame outside any event. */
function eventBoundsLabel(eventsPerFrame: Array<{ id: string } | null>, index: number): string {
  const current = eventsPerFrame[index]
  if (!current) return ''

  const isStart = index === 0 || eventsPerFrame[index - 1]?.id !== current.id
  const isEnd = index === eventsPerFrame.length - 1 || eventsPerFrame[index + 1]?.id !== current.id

  if (isStart && isEnd) return 'start_end'
  if (isStart) return 'start'
  if (isEnd) return 'end'
  return ''
}

/** Per-lane derived columns (edited/valid/note/event_bounds) for every frame, computed once
 * so eventBoundsLabel can look at neighbors without re-running findActiveEvent for them. The
 * note is emitted only on the event's first frame, to avoid repeating the same text on every
 * one of an event's frames. */
function buildLaneColumns(frames: GenericFrame[], events: GenericEvent[]): string[][] {
  const eventPerFrame = frames.map((frame) => findActiveEvent(events, frame.timeS))
  const notedEventIds = new Set<string>()

  return frames.map((_, index) => {
    const event = eventPerFrame[index]
    let note = ''
    if (event && !notedEventIds.has(event.id)) {
      notedEventIds.add(event.id)
      note = event.validationNote
    }
    return [
      event ? (event.edited ? '1' : '0') : '',
      event ? formatVerdict(event.valid) : '',
      note,
      eventBoundsLabel(eventPerFrame, index),
    ]
  })
}

/** Re-emits the input CSV's exact rows unmodified, with derived columns appended per lane
 * recording whatever our own edits say about the event that frame currently falls under —
 * a frame's original columns are never rewritten, even if an edited event's boundary now
 * extends over a frame whose own data says otherwise (that mismatch *is* the correction,
 * and is exactly what the added columns are for). Relies on the frames[i] <-> rawRows[i]
 * alignment the parser guarantees (see genericAnnotationParser.ts). */
export function buildExtendedCsv(
  rawHeaders: string[],
  rawRows: string[][],
  frames: GenericFrame[],
  behaviourEvents: GenericEvent[],
  trackingEvents: GenericEvent[] | null,
): string {
  const behaviourColumns = buildLaneColumns(frames, behaviourEvents)
  const trackingColumns = trackingEvents ? buildLaneColumns(frames, trackingEvents) : null

  const header = [
    ...rawHeaders,
    'behaviour_edited',
    'behaviour_valid',
    'behaviour_note',
    'behaviour_event_bounds',
    ...(trackingColumns ? ['tracking_edited', 'tracking_valid', 'tracking_note', 'tracking_event_bounds'] : []),
  ]

  const rows = rawRows.map((rawRow, index) =>
    [...rawRow, ...behaviourColumns[index], ...(trackingColumns ? trackingColumns[index] : [])].map(csvField).join(','),
  )

  return [header.map(csvField).join(','), ...rows].join('\r\n')
}

function eventToJson(event: GenericEvent) {
  return {
    id: event.id,
    start: event.start,
    end: event.end,
    frame_start: event.frameStart,
    frame_end: event.frameEnd,
    key: event.key,
    metadata: event.categorical,
    edited: event.edited,
    valid: event.valid,
    validation_note: event.validationNote,
  }
}

interface ExportMeta {
  session: string | null
  videoFileName: string | null
  csvFileName: string | null
  fps: number
}

/** subject_0 is a placeholder: the format already anticipates multiple tracked
 * subjects per session, but this pipeline only ever produces one for now. One JSON key
 * per behaviour lane — 'behaviour' for the single-lane formats (byte-identical to the
 * previous fixed shape), one key per category for a multi-lane Loopy import. */
export function buildEventsJson(
  behaviourLanes: Record<string, GenericEvent[]>,
  trackingEvents: GenericEvent[] | null,
  meta: ExportMeta,
): string {
  const data = {
    meta: {
      exported_at: new Date().toISOString(),
      session: meta.session,
      video_file_name: meta.videoFileName,
      csv_file_name: meta.csvFileName,
      fps: meta.fps > 0 ? meta.fps : null,
      subjects: ['subject_0'],
      categories: [...Object.keys(behaviourLanes), ...(trackingEvents ? ['tracking'] : [])],
    },
    subject_0: {
      events: {
        ...Object.fromEntries(Object.entries(behaviourLanes).map(([laneId, events]) => [laneId, events.map(eventToJson)])),
        ...(trackingEvents ? { tracking: trackingEvents.map(eventToJson) } : {}),
      },
    },
  }

  return JSON.stringify(data, null, 2)
}

export function exportExtendedCsv(): void {
  const { session, frames, rawHeaders, rawRows, behaviourLanes, trackingEvents, csvFileName } = useTimelineStore.getState()
  if (frames.length === 0) return

  const id = exportIdFor(session, csvFileName)
  const behaviourEvents = behaviourLanes[DEFAULT_BEHAVIOUR_LANE_ID] ?? []
  downloadTextFile(`${id}_exp.csv`, buildExtendedCsv(rawHeaders, rawRows, frames, behaviourEvents, trackingEvents), 'text/csv')
}

export function exportEventsJson(): void {
  const { session, behaviourLanes, trackingEvents, csvFileName } = useTimelineStore.getState()
  const hasAnyBehaviourEvents = Object.values(behaviourLanes).some((events) => events.length > 0)
  if (!hasAnyBehaviourEvents && (trackingEvents === null || trackingEvents.length === 0)) return

  const { videoFileName, fps } = usePlaybackStore.getState()
  const id = exportIdFor(session, csvFileName)
  downloadTextFile(
    `${id}_events.json`,
    buildEventsJson(behaviourLanes, trackingEvents, { session, videoFileName, csvFileName, fps }),
    'application/json',
  )
}
