import type { GenericEvent, LoadedFile } from './timelineStore'
import { buildMasterFrames, findRowRangeForEvent } from './timelineSelectors'
import type { MasterFrame } from './timelineSelectors'
import { eventMinConfidence, laneUncertainEventIds } from '../utils/uncertainty'

/** The id shared by the video/CSV file names (e.g. "1I7A2261"), used as the base for an
 * exported file's own name (and, for a combined multi-file export, as the key identifying
 * it within that combined JSON). Falls back to the loaded CSV's own file name (minus
 * extension), then to a generic name, for the (unexpected) case a file loaded without a
 * `session` value. */
export function exportIdFor(session: string | null, csvFileName: string | null): string {
  if (session) return session
  if (csvFileName) return csvFileName.replace(/\.[^./]+$/, '')
  return 'export'
}

export type ExportTimeFormat = 'ms' | 'frames' | 'both'

/** One event, converted to the export JSON shape: identity + whichever time fields the
 * chosen format calls for, then every categorical column spread directly at the top level
 * (matching the target file shape — these are NOT nested under a "metadata" key), then the
 * review flags. Frame numbers are recomputed fresh via findRowRangeForEvent against the
 * video's own master frame axis, never trusted from the event's own (possibly stale)
 * frameStart/frameEnd — falling back to those stale values only if the event's span doesn't
 * land on the master axis at all (e.g. no video loaded, so there's no axis to begin with). */
/** Uncertainty fields for one event — only for a lane with confidence settings (see
 * utils/uncertainty.ts); null leaves them out of the export entirely. */
interface ExportUncertainty {
  uncertain: boolean
  minConfidence: number | null
}

function eventToJson(
  event: GenericEvent,
  masterFrames: MasterFrame[],
  timeFormat: ExportTimeFormat,
  uncertainty: ExportUncertainty | null,
): Record<string, unknown> {
  const timeFields: Record<string, unknown> = {}
  if (timeFormat === 'ms' || timeFormat === 'both') {
    timeFields.start_ms = Math.round(event.start * 1000)
    timeFields.end_ms = Math.round(event.end * 1000)
  }
  if (timeFormat === 'frames' || timeFormat === 'both') {
    const range = findRowRangeForEvent(masterFrames, event)
    timeFields.frame_start = range?.startIndex ?? event.frameStart
    timeFields.frame_end = range?.endIndex ?? event.frameEnd
  }

  return {
    id: event.id,
    key: event.key,
    ...timeFields,
    ...event.categorical,
    ...(uncertainty ? { min_confidence: uncertainty.minConfidence, uncertain: uncertainty.uncertain } : {}),
    edited: event.edited,
    valid: event.valid,
    validation_note: event.validationNote,
    // A merged event (Merge Events pane) is exported as one event, with the original
    // events it consists of listed in full — `original_key` marks an absorbed flicker.
    ...(event.members
      ? {
          merged_events: event.members.map((member) => ({
            ...eventToJson(member, masterFrames, timeFormat, null),
            ...(member.originalKey !== undefined ? { original_key: member.originalKey } : {}),
          })),
        }
      : {}),
  }
}

interface ExportPlaybackInfo {
  videoFileName: string | null
  fps: number
  duration: number
}

/** One file's own export payload — `meta` + `subject_0`, matching the legacy per-file
 * export shape. `subject_0` is a placeholder: the format already anticipates multiple
 * tracked subjects per session, but this app only ever produces one for now. `laneIds`
 * is whichever of the file's own lanes (behaviour category ids, plus 'tracking') the
 * export dialog's checklist left checked — becomes both `meta.categories` and the set of
 * keys under `subject_0.events`. */
function buildFileExportData(file: LoadedFile, laneIds: string[], timeFormat: ExportTimeFormat, playback: ExportPlaybackInfo) {
  const masterFrames = buildMasterFrames(playback.duration, playback.fps)
  const events: Record<string, unknown[]> = {}
  for (const laneId of laneIds) {
    const laneEvents = laneId === 'tracking' ? (file.trackingEvents ?? []) : (file.behaviourLanes[laneId] ?? [])
    const hasConfidence = laneId !== 'tracking' && Boolean(file.columnMapping.confidence)
    const uncertainIds = laneUncertainEventIds(file, laneId, laneEvents)
    events[laneId] = laneEvents.map((event) =>
      eventToJson(
        event,
        masterFrames,
        timeFormat,
        hasConfidence
          ? { uncertain: uncertainIds.has(event.id), minConfidence: eventMinConfidence(file.frames, file.columnMapping, event) }
          : null,
      ),
    )
  }

  return {
    meta: {
      exported_at: new Date().toISOString(),
      session: file.session,
      video_file_name: playback.videoFileName,
      csv_file_name: file.csvFileName,
      fps: playback.fps > 0 ? playback.fps : null,
      time_format: timeFormat,
      subjects: ['subject_0'],
      categories: laneIds,
    },
    subject_0: { events },
  }
}

function downloadJson(filename: string, json: string): void {
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/** Disambiguates two files that would otherwise share the same exportIdFor result (e.g. two
 * raters' copies of the same session) by appending a short id suffix to every one after the
 * first — same approach IOPane's own Files list uses for duplicate display names. */
function uniqueExportIds(files: LoadedFile[]): string[] {
  const counts = new Map<string, number>()
  for (const file of files) {
    const base = exportIdFor(file.session, file.csvFileName)
    counts.set(base, (counts.get(base) ?? 0) + 1)
  }
  const seen = new Map<string, number>()
  return files.map((file) => {
    const base = exportIdFor(file.session, file.csvFileName)
    if ((counts.get(base) ?? 0) <= 1) return base
    const index = seen.get(base) ?? 0
    seen.set(base, index + 1)
    return index === 0 ? base : `${base}_${file.id.slice(0, 6)}`
  })
}

export interface ExportFileSelection {
  file: LoadedFile
  laneIds: string[]
}

export interface ExportRequest {
  files: ExportFileSelection[]
  timeFormat: ExportTimeFormat
  structure: 'combined' | 'perFile'
  videoFileName: string | null
  fps: number
  duration: number
}

/** The Export JSON dialog's own "Export" action: one browser download per file for
 * `structure: 'perFile'`, or a single combined download (one top-level key per file, named
 * via exportIdFor) for `structure: 'combined'`. */
export function runJsonExport(request: ExportRequest): void {
  const { files, timeFormat, structure } = request
  const playback: ExportPlaybackInfo = { videoFileName: request.videoFileName, fps: request.fps, duration: request.duration }
  const ids = uniqueExportIds(files.map((selection) => selection.file))

  if (structure === 'perFile') {
    files.forEach((selection, index) => {
      const data = buildFileExportData(selection.file, selection.laneIds, timeFormat, playback)
      downloadJson(`${ids[index]}.json`, JSON.stringify(data, null, 2))
    })
    return
  }

  const combined = Object.fromEntries(
    files.map((selection, index) => [ids[index], buildFileExportData(selection.file, selection.laneIds, timeFormat, playback)]),
  )
  downloadJson(`${files.length === 1 ? ids[0] : 'export'}.json`, JSON.stringify(combined, null, 2))
}
