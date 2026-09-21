import { usePlaybackStore } from './playbackStore'
import { useTimelineStore } from './timelineStore'
import type { AnnotationFrame, BehaviourEvent, TrackingEvent } from './timelineStore'
import { findActiveEvent, findFrameIndexAtTime } from './timelineSelectors'

/** The id shared by the video/CSV file names (e.g. "1I7A2261"), used as the base for both
 * export file names. Falls back to the loaded CSV's own file name (minus extension), then
 * to a generic name, for the (unexpected) case a CSV loaded without a `session` value. */
export function exportIdFor(session: string | null, csvFileName: string | null): string {
  if (session) return session
  if (csvFileName) return csvFileName.replace(/\.[^./]+$/, '')
  return 'export'
}

function downloadTextFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

const CSV_HEADER = [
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
  // Added columns: same idea per lane — whether the frame's event was edited, its review
  // verdict, its reviewer note (only on the event's first frame, to avoid repeating the
  // same note text on every one of an event's frames), and where this frame sits within
  // its event ("start"/"end"/"start_end" for a single-frame event, blank in the middle
  // or outside any event).
  'tracking_edited',
  'tracking_valid',
  'tracking_note',
  'tracking_event_bounds',
  'behaviour_edited',
  'behaviour_valid',
  'behaviour_note',
  'behaviour_event_bounds',
]

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function formatBool(value: boolean): string {
  return value ? '1' : '0'
}

function formatNullableNumber(value: number | null): string {
  return value === null ? '' : String(value)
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

/** Rebuilds the input CSV's exact row shape (one row per frame, unmodified), with eight
 * columns appended per frame recording whatever our own tracking/behaviour edits say about
 * the event that frame currently falls under — a frame's original AI-generated columns are
 * never rewritten, even if an edited event's boundary now extends over a frame whose own
 * bbox/behaviour says otherwise (that mismatch *is* the correction, and is exactly what the
 * added columns are for). */
export function buildExtendedCsv(
  session: string | null,
  frames: AnnotationFrame[],
  trackingEvents: TrackingEvent[],
  behaviourEvents: BehaviourEvent[],
): string {
  // Computed once per frame so eventBoundsLabel can look at neighbors without
  // re-running findActiveEvent for them.
  const trackingEventPerFrame = frames.map((frame) => findActiveEvent(trackingEvents, frame.timeS))
  const behaviourEventPerFrame = frames.map((frame) => findActiveEvent(behaviourEvents, frame.timeS))

  const notedTrackingEventIds = new Set<string>()
  const notedBehaviourEventIds = new Set<string>()

  const rows = frames.map((frame, index) => {
    const trackingEvent = trackingEventPerFrame[index]
    const behaviourEvent = behaviourEventPerFrame[index]

    let trackingNote = ''
    if (trackingEvent && !notedTrackingEventIds.has(trackingEvent.id)) {
      notedTrackingEventIds.add(trackingEvent.id)
      trackingNote = trackingEvent.validationNote
    }
    let behaviourNote = ''
    if (behaviourEvent && !notedBehaviourEventIds.has(behaviourEvent.id)) {
      notedBehaviourEventIds.add(behaviourEvent.id)
      behaviourNote = behaviourEvent.validationNote
    }

    const [x0, y0, x1, y1] = frame.bbox ?? [-1, -1, -1, -1]

    return [
      session ?? '',
      String(frame.frameIdx),
      String(frame.nativeFrame),
      String(frame.timeS),
      String(x0),
      String(y0),
      String(x1),
      String(y1),
      frame.state,
      frame.category,
      frame.flags.join('|'),
      String(frame.nTraj),
      formatNullableNumber(frame.presenceAgreement),
      formatNullableNumber(frame.agreementMedian),
      frame.behaviour ?? '',
      frame.analysisClass ?? '',
      formatBool(frame.unusable),
      formatBool(frame.unclear),
      formatBool(frame.isTest),
      frame.testId ?? '',
      frame.testStratum ?? '',
      trackingEvent ? formatBool(trackingEvent.edited) : '',
      trackingEvent ? formatVerdict(trackingEvent.valid) : '',
      trackingNote,
      eventBoundsLabel(trackingEventPerFrame, index),
      behaviourEvent ? formatBool(behaviourEvent.edited) : '',
      behaviourEvent ? formatVerdict(behaviourEvent.valid) : '',
      behaviourNote,
      eventBoundsLabel(behaviourEventPerFrame, index),
    ]
      .map(csvField)
      .join(',')
  })

  return [CSV_HEADER.join(','), ...rows].join('\r\n')
}

/** The frames currently within an event's [start, end) time range — found fresh from `frames`
 * rather than trusting the event's own frameStart/frameEnd, which only reflect where the event
 * stood at CSV-parse time and go stale the moment its boundary is cut or dragged. */
function framesWithinEvent(frames: AnnotationFrame[], event: { start: number; end: number }): AnnotationFrame[] {
  let startIndex = findFrameIndexAtTime(frames, event.start)
  if (startIndex < 0) return []
  while (startIndex < frames.length && frames[startIndex].timeS < event.start) startIndex += 1

  const result: AnnotationFrame[] = []
  for (let i = startIndex; i < frames.length && frames[i].timeS < event.end; i += 1) {
    result.push(frames[i])
  }
  return result
}

function trackingEventToJson(event: TrackingEvent, frames: AnnotationFrame[]) {
  const eventFrames = framesWithinEvent(frames, event)

  return {
    id: event.id,
    start: event.start,
    end: event.end,
    frame_start: event.frameStart,
    frame_end: event.frameEnd,
    category: event.category,
    state: event.state,
    unusable: event.unusable,
    unclear: event.unclear,
    is_test: event.isTest,
    test_id: event.testId,
    test_stratum: event.testStratum,
    edited: event.edited,
    valid: event.valid,
    validation_note: event.validationNote,
    // Per-frame data across the event's current range (not just its original CSV
    // grouping), aligned to frame_start..frame_end in order; entries stay null
    // wherever the source frame itself had no value.
    presence_agreement: eventFrames.map((frame) => frame.presenceAgreement),
    agreement_median: eventFrames.map((frame) => frame.agreementMedian),
  }
}

function behaviourEventToJson(event: BehaviourEvent) {
  return {
    id: event.id,
    start: event.start,
    end: event.end,
    frame_start: event.frameStart,
    frame_end: event.frameEnd,
    behaviour: event.behaviour,
    analysis_class: event.analysisClass,
    unusable: event.unusable,
    unclear: event.unclear,
    is_test: event.isTest,
    test_id: event.testId,
    test_stratum: event.testStratum,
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
 * subjects per session, but this pipeline only ever produces one for now. */
export function buildEventsJson(
  frames: AnnotationFrame[],
  trackingEvents: TrackingEvent[],
  behaviourEvents: BehaviourEvent[],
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
      categories: ['tracking', 'behaviour'],
    },
    subject_0: {
      events: {
        tracking: trackingEvents.map((event) => trackingEventToJson(event, frames)),
        behaviour: behaviourEvents.map(behaviourEventToJson),
      },
    },
  }

  return JSON.stringify(data, null, 2)
}

export function exportExtendedCsv(): void {
  const { session, frames, trackingEvents, behaviourEvents, csvFileName } = useTimelineStore.getState()
  if (frames.length === 0) return

  const id = exportIdFor(session, csvFileName)
  downloadTextFile(`${id}_exp.csv`, buildExtendedCsv(session, frames, trackingEvents, behaviourEvents), 'text/csv')
}

export function exportEventsJson(): void {
  const { session, frames, trackingEvents, behaviourEvents, csvFileName } = useTimelineStore.getState()
  if (trackingEvents.length === 0 && behaviourEvents.length === 0) return

  const { videoFileName, fps } = usePlaybackStore.getState()
  const id = exportIdFor(session, csvFileName)
  downloadTextFile(
    `${id}_events.json`,
    buildEventsJson(frames, trackingEvents, behaviourEvents, { session, videoFileName, csvFileName, fps }),
    'application/json',
  )
}
