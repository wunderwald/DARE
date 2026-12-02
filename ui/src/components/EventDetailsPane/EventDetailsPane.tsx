import { useEffect, useMemo, useRef, useState } from 'react'
import type { SVGProps } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import { usePlaybackStore } from '../../store/playbackStore'
import type { VideoController } from '../../store/playbackStore'
import { isDiffLaneId, useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent, LoadedFile } from '../../store/timelineStore'
import { findActiveEvent, findFrameIndexAtTime, frameDurationOf, frameWindow } from '../../store/timelineSelectors'
import { useEventDetailsStore } from '../../store/eventDetailsStore'
import type { EventLane } from '../../store/eventDetailsStore'
import { buildKeyColorMap, keyColor, laneHue } from '../TimelinePane/eventColors'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import type { PaneParams } from '../PaneTab/PaneTab'
import { formatCategoricalValue, isEmptyCategoricalValue } from '../../utils/categoricalValue'
import { UNCERTAIN_EVENT_COLOR, eventMinConfidence, laneUncertainEventIds } from '../../utils/uncertainty'
import { memberAtTime } from '../../utils/eventMerge'
import './EventDetailsPane.css'

const GRAPH_WINDOW_SIZE = 1000
// No red series: red is reserved for uncertain events (see utils/uncertainty.ts).
const SPARKLINE_COLORS = ['#4f8fef', '#00b8d9', '#f2c744', '#a970ff', '#1aa260']

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${secs}`
}

/** Reverse of formatTime: accepts "m:ss[.ss]" or plain seconds. Returns null if unparseable. */
function parseTime(raw: string): number | null {
  const value = raw.trim()
  if (value === '') return null

  if (!value.includes(':')) {
    const seconds = Number(value)
    return Number.isFinite(seconds) ? seconds : null
  }

  const [minutesRaw, secondsRaw] = value.split(':')
  const minutes = Number(minutesRaw)
  const seconds = Number(secondsRaw)
  return Number.isFinite(minutes) && Number.isFinite(seconds) ? minutes * 60 + seconds : null
}

function Badge({ label, tone = 'default' }: { label: string; tone?: 'default' | 'warning' | 'uncertain' }) {
  return <span className={`event-details__badge event-details__badge--${tone}`}>{label}</span>
}

/** The event right before/after `referenceTime` by start time — `referenceTime` is the
 * active event's own start (not raw `currentTime`) whenever one is active, so Next/Previous
 * step to the adjacent event rather than back to the start of the one already showing. */
function findAdjacentEvent(events: GenericEvent[], referenceTime: number, direction: 1 | -1): GenericEvent | null {
  let best: GenericEvent | null = null
  for (const candidate of events) {
    const isPast = direction === 1 ? candidate.start > referenceTime : candidate.start < referenceTime
    if (!isPast) continue
    if (best === null || (direction === 1 ? candidate.start < best.start : candidate.start > best.start)) best = candidate
  }
  return best
}

/** Skip-to-previous/next-event controls for the lane currently shown — seeks the shared
 * playhead to the adjacent event's start, same "jump the whole app to this time" pattern
 * Diff Resolver's own Prev/Next already uses. Rendered regardless of whether an event is
 * active right now (not just when one is), so a gap between events is still navigable. */
function EventNavButtons({
  events,
  currentTime,
  activeEvent,
  controller,
}: {
  events: GenericEvent[]
  currentTime: number
  activeEvent: GenericEvent | null
  controller: VideoController | null
}) {
  const referenceTime = activeEvent?.start ?? currentTime
  const previous = findAdjacentEvent(events, referenceTime, -1)
  const next = findAdjacentEvent(events, referenceTime, 1)
  const activeIndex = activeEvent ? events.findIndex((e) => e.id === activeEvent.id) : -1

  return (
    <div className="event-details__nav">
      <button type="button" onClick={() => previous && controller?.seek(previous.start)} disabled={!previous} title="Previous event">
        ‹ Prev
      </button>
      <span className="event-details__nav-label">
        {activeIndex >= 0 ? `Event ${activeIndex + 1} of ${events.length}` : `${events.length} event${events.length === 1 ? '' : 's'}`}
      </span>
      <button type="button" onClick={() => next && controller?.seek(next.start)} disabled={!next} title="Next event">
        Next ›
      </button>
    </div>
  )
}

/** Review controls for UNCERTAIN events (confidence below the file's threshold, see
 * utils/uncertainty.ts): jump to the previous/next uncertain event that hasn't been reviewed
 * yet (no accept/reject verdict), with the review progress across all uncertain events as
 * label and bar. Validating the current event takes it out of the cycle, so "Next" always
 * leads to remaining work. Same seek-the-playhead pattern as EventNavButtons above. */
function UncertainNavButtons({
  uncertainEvents,
  currentTime,
  activeEvent,
  controller,
}: {
  uncertainEvents: GenericEvent[]
  currentTime: number
  activeEvent: GenericEvent | null
  controller: VideoController | null
}) {
  const unreviewed = uncertainEvents.filter((candidate) => candidate.valid === null)
  const referenceTime = activeEvent?.start ?? currentTime
  const previous = findAdjacentEvent(unreviewed, referenceTime, -1)
  const next = findAdjacentEvent(unreviewed, referenceTime, 1)

  const total = uncertainEvents.length
  const reviewed = total - unreviewed.length
  const progress = total > 0 ? (reviewed / total) * 100 : 100
  const label =
    total === 0
      ? 'No uncertain events'
      : `Uncertain event ${reviewed} of ${total}${reviewed === total ? ' ✓' : ''}`

  return (
    <div className="event-details__nav event-details__nav--uncertain">
      <button
        type="button"
        onClick={() => previous && controller?.seek(previous.start)}
        disabled={!previous}
        title="Previous unreviewed uncertain event"
      >
        ‹ Prev
      </button>
      <span className="event-details__nav-label">{label}</span>
      <button
        type="button"
        onClick={() => next && controller?.seek(next.start)}
        disabled={!next}
        title="Next unreviewed uncertain event"
      >
        Next ›
      </button>
      <span className="event-details__nav-progress" style={{ width: `${progress}%` }} aria-hidden />
    </div>
  )
}

function PenIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12.5 4.5l3 3L6 17l-3.5.5L3 14 12.5 4.5Z" />
      <path d="M10.5 6.5l3 3" />
    </svg>
  )
}

interface ValidationSectionProps {
  eventId: string
  valid: boolean | null
  note: string
  onSetValidation: (eventId: string, valid: boolean) => void
  onSetNote: (eventId: string, note: string) => void
}

function ValidationSection({ eventId, valid, note, onSetValidation, onSetNote }: ValidationSectionProps) {
  return (
    <div className="event-details__group">
      <div className="event-details__group-title">Validation</div>
      <div className="event-details__validation-buttons">
        <button
          type="button"
          className={
            valid === true
              ? 'event-details__validation-btn event-details__validation-btn--valid event-details__validation-btn--selected'
              : 'event-details__validation-btn event-details__validation-btn--valid'
          }
          onClick={() => onSetValidation(eventId, true)}
        >
          ✓ Valid
        </button>
        <button
          type="button"
          className={
            valid === false
              ? 'event-details__validation-btn event-details__validation-btn--invalid event-details__validation-btn--selected'
              : 'event-details__validation-btn event-details__validation-btn--invalid'
          }
          onClick={() => onSetValidation(eventId, false)}
        >
          ✗ Invalid
        </button>
      </div>
      <textarea
        className="event-details__validation-note"
        placeholder="Notes…"
        value={note}
        onChange={(event) => onSetNote(eventId, event.target.value)}
      />
    </div>
  )
}

interface SparklineProps {
  title: string
  values: (number | null)[]
  centerOffset: number
  color: string
}

/** Small self-contained line graph: no external plotting library needed for ~1000 points. */
function Sparkline({ title, values, centerOffset, color }: SparklineProps) {
  const width = 300
  const height = 56
  const n = values.length
  const currentValue = centerOffset >= 0 && centerOffset < n ? values[centerOffset] : null

  const { path, centerX, centerY } = useMemo(() => {
    if (n === 0) return { path: '', centerX: 0, centerY: 0 }
    const xStep = n > 1 ? width / (n - 1) : 0
    const yFor = (value: number) => height - value * height

    let d = ''
    values.forEach((value, i) => {
      if (value === null) return
      const x = i * xStep
      const y = yFor(value)
      d += d === '' || values[i - 1] === null ? `M ${x} ${y}` : ` L ${x} ${y}`
    })

    const cx = centerOffset * xStep
    const cy = currentValue !== null ? yFor(currentValue) : 0
    return { path: d, centerX: cx, centerY: cy }
  }, [values, centerOffset, n, currentValue])

  return (
    <div className="event-details__sparkline-block">
      <div className="event-details__sparkline-header">
        <span>{title}</span>
        <span className="event-details__sparkline-value">{currentValue !== null ? currentValue.toFixed(3) : '—'}</span>
      </div>
      {n > 0 ? (
        <svg
          className="event-details__sparkline"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          {centerOffset >= 0 && (
            <line x1={centerX} y1={0} x2={centerX} y2={height} className="event-details__sparkline-cursor" />
          )}
          {path && <path d={path} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
          {currentValue !== null && <circle cx={centerX} cy={centerY} r={3} fill={color} />}
        </svg>
      ) : (
        <div className="event-details__sparkline-empty">No data</div>
      )}
    </div>
  )
}

/** One component for both lanes now that an event's identifying label/color is its `key`
 * and its other fields are a dynamic categorical/numerical metadata set, rather than two
 * separate named-field layouts. Scoped to one specific loaded file (`fileId`) — two files
 * can have a same-named lane (e.g. both have `behaviour`), so `lane` alone was never enough
 * to resolve which file's data to show. Range editing (previously behaviour-only) is now
 * available for both lanes, since resizeEventEdge is generic across lanes in the store
 * already. */
function LaneDetails({
  fileId,
  file,
  lane,
  readOnly = false,
}: {
  fileId: string
  file: LoadedFile
  lane: EventLane
  /** True for a resolve-file event — structurally an ordinary event (real categorical
   * data, unlike a diff event), but "like diff events — read-only": no Validation section,
   * no range editing. */
  readOnly?: boolean
}) {
  const setEventValidation = useTimelineStore((state) => state.setEventValidation)
  const setEventNote = useTimelineStore((state) => state.setEventNote)
  const setEventKey = useTimelineStore((state) => state.setEventKey)
  const resizeEventEdge = useTimelineStore((state) => state.resizeEventEdge)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const fps = usePlaybackStore((state) => state.fps)
  const controller = usePlaybackStore((state) => state.controller)
  const isPlaying = usePlaybackStore((state) => state.isPlaying)

  const events = lane === 'tracking' ? file.trackingEvents : (file.behaviourLanes[lane] ?? null)
  const frames = file.frames
  const frameDuration = frameDurationOf(frames, fps)

  // Every label this lane's events use (for a CSV file: every label in the file),
  // alphabetical — the choices of the label dropdown below. Only behaviour events are
  // relabelable; tracking labels come from the tracker's own state column.
  const canRelabel = !readOnly && lane !== 'tracking'
  const labelOptions = useMemo(
    () => [...new Set((events ?? []).map((candidate) => candidate.key))].sort((a, b) => a.localeCompare(b)),
    [events],
  )

  // Uncertain-event review: only for a lane whose file has confidence settings.
  const showsUncertainty = lane !== 'tracking' && Boolean(file.columnMapping.confidence)
  const uncertainIds = useMemo(() => laneUncertainEventIds(file, lane, events ?? []), [file, lane, events])
  const uncertainEvents = useMemo(() => (events ?? []).filter((candidate) => uncertainIds.has(candidate.id)), [events, uncertainIds])

  // "Play event": plays from the event's start and pauses at its end, same as the Diff
  // Resolver's segment playback. The stop point lives in a ref (no re-render needed); it's
  // dropped once reached, or when the playhead is moved to before the event.
  const playStopRef = useRef<{ start: number; end: number } | null>(null)
  useEffect(() => {
    const stop = playStopRef.current
    if (!stop || !isPlaying) return
    if (currentTime < stop.start - frameDuration) {
      playStopRef.current = null
    } else if (currentTime >= stop.end) {
      playStopRef.current = null
      controller?.pause()
      // One frame back from the end, so the event just played stays the one shown here
      // rather than the next event that starts exactly at its end.
      controller?.seek(Math.max(stop.start, stop.end - frameDuration))
    }
  }, [isPlaying, currentTime, controller, frameDuration])

  const currentIndex = useMemo(() => findFrameIndexAtTime(frames, currentTime), [frames, currentTime])
  const colors = useMemo(
    () => buildKeyColorMap((events ?? []).map((event) => event.key), laneHue(`${fileId}:${lane}`)),
    [events, fileId, lane],
  )
  // pointTolerance: a zero-duration event (e.g. a Loopy row with a blank Stop) is only
  // ever an exact floating-point equality match for currentTime otherwise — which real
  // playback time essentially never is, even right after clicking straight to it.
  const event = useMemo(
    () => findActiveEvent(events ?? [], currentTime, frameDuration),
    [events, currentTime, frameDuration],
  )

  const [editingRange, setEditingRange] = useState(false)
  const [startInput, setStartInput] = useState('')
  const [endInput, setEndInput] = useState('')

  // Cancel any in-progress range edit as soon as the active event changes
  // underneath it (a different event, or none) — done during render (React's
  // documented pattern for resetting state when an input changes) so a
  // stale editor for the wrong event never flashes on screen.
  const [editingForEventId, setEditingForEventId] = useState<string | undefined>(undefined)
  if (editingForEventId !== event?.id) {
    setEditingForEventId(event?.id)
    if (editingRange) setEditingRange(false)
  }

  // All hooks must run before the early returns below, so the window/series
  // memos are computed unconditionally even though they're only used when
  // an event is active.
  const { frames: windowFrames, centerOffset } = useMemo(
    () => frameWindow(frames, currentIndex, GRAPH_WINDOW_SIZE),
    [frames, currentIndex],
  )

  if (events === null) {
    return (
      <div className="event-details__placeholder">
        {lane === 'tracking' ? 'This file has no tracking data' : 'This category is not available in the loaded file'}
      </div>
    )
  }

  const navButtons = (
    <>
      <EventNavButtons events={events} currentTime={currentTime} activeEvent={event} controller={controller} />
      {showsUncertainty && (
        <UncertainNavButtons uncertainEvents={uncertainEvents} currentTime={currentTime} activeEvent={event} controller={controller} />
      )}
    </>
  )

  if (!event) {
    return (
      <div className="event-details__content">
        {navButtons}
        <div className="event-details__placeholder">No {laneDisplayLabel(lane)} event at the current time</div>
      </div>
    )
  }

  const csvExtent = frames.length > 0 ? frames[frames.length - 1].timeS : 0
  const duration = videoDuration > 0 ? videoDuration : csvExtent

  const numericalColumns =
    (lane === 'tracking' ? file.trackingMapping?.numericalColumns : file.columnMapping.behaviour.numericalColumns) ?? []

  const handleStartEditingRange = () => {
    setStartInput(formatTime(event.start))
    setEndInput(formatTime(event.end))
    setEditingRange(true)
  }

  const handleConfirmRange = () => {
    const newStart = parseTime(startInput)
    const newEnd = parseTime(endInput)
    if (newStart !== null) resizeEventEdge(fileId, lane, event.id, 'start', newStart, 0, duration)
    if (newEnd !== null) resizeEventEdge(fileId, lane, event.id, 'end', newEnd, 0, duration)
    setEditingRange(false)
  }

  const handlePlayEvent = () => {
    if (!controller) return
    if (isPlaying) {
      playStopRef.current = null
      controller.pause()
      return
    }
    playStopRef.current = { start: event.start, end: event.end }
    controller.seek(event.start)
    controller.play()
  }

  const isUncertain = uncertainIds.has(event.id)
  // A merged event shows the metadata of the original event under the playhead.
  const activeMember = memberAtTime(event, currentTime)
  const activeMemberIndex = activeMember && event.members ? event.members.indexOf(activeMember) : -1
  const displayedCategorical = (activeMember ?? event).categorical
  const minConfidence = showsUncertainty ? eventMinConfidence(frames, file.columnMapping, event) : null

  const currentFrame = currentIndex >= 0 ? frames[currentIndex] : null
  const bbox = lane === 'tracking' ? (currentFrame?.tracking?.bbox ?? null) : null

  return (
    <div className="event-details__content">
      {navButtons}
      <div className="event-details__group">
        <div className="event-details__group-title">Event</div>
        <div className="event-details__row">
          <span className="event-details__chip" style={{ background: isUncertain ? UNCERTAIN_EVENT_COLOR : keyColor(colors, event.key) }} />
          {canRelabel ? (
            <select
              className="event-details__label-select"
              value={event.key}
              onChange={(e) => setEventKey(fileId, lane, event.id, e.target.value)}
              title="Change this event's label — marks it as edited"
              aria-label="Event label"
            >
              {labelOptions.map((label) => (
                <option key={label} value={label}>
                  {label}
                </option>
              ))}
            </select>
          ) : (
            <span className="event-details__value">{event.key}</span>
          )}
          {isUncertain && <Badge label="Uncertain" tone="uncertain" />}
          {event.edited && <Badge label="Edited" />}
          {event.valid !== null && <Badge label="Validated" />}
        </div>
        {event.members && (
          <div className="event-details__field">
            <span className="event-details__label">Merged</span>
            <span className="event-details__value">
              {activeMemberIndex >= 0 ? `Part ${activeMemberIndex + 1} of ${event.members.length}` : `${event.members.length} events`}
              {activeMember?.originalKey !== undefined && ` · originally ${activeMember.originalKey}`}
            </span>
          </div>
        )}
        {Object.entries(displayedCategorical)
          .filter(([, value]) => !isEmptyCategoricalValue(value))
          .map(([column, value]) => (
            <div className="event-details__field" key={column}>
              <span className="event-details__label">{column}</span>
              <span className="event-details__value">{formatCategoricalValue(value)}</span>
            </div>
          ))}
        <div className="event-details__field">
          <span className="event-details__label">Range</span>
          {editingRange ? (
            <span className="event-details__range-edit">
              <input type="text" value={startInput} onChange={(e) => setStartInput(e.target.value)} />
              <span>–</span>
              <input type="text" value={endInput} onChange={(e) => setEndInput(e.target.value)} />
              <button type="button" onClick={handleConfirmRange} title="Confirm">
                ✓
              </button>
              <button type="button" onClick={() => setEditingRange(false)} title="Cancel">
                ✕
              </button>
            </span>
          ) : (
            <span className="event-details__range-display">
              {formatTime(event.start)} – {formatTime(event.end)}
              {!readOnly && (
                <button
                  type="button"
                  className="event-details__pen-button"
                  onClick={handleStartEditingRange}
                  title="Edit start/end time"
                >
                  <PenIcon />
                </button>
              )}
            </span>
          )}
        </div>
        {showsUncertainty && (
          <div className="event-details__field">
            <span className="event-details__label">Lowest confidence</span>
            <span className={isUncertain ? 'event-details__value event-details__value--uncertain' : 'event-details__value'}>
              {minConfidence !== null ? minConfidence.toFixed(3) : '—'}
              {file.columnMapping.confidence && ` (threshold ${file.columnMapping.confidence.threshold})`}
            </span>
          </div>
        )}
        <div className="event-details__actions">
          <button type="button" onClick={handlePlayEvent} disabled={!controller} title="Play only this event, then pause at its end">
            {isPlaying ? '⏸ Pause' : '▶ Play event'}
          </button>
        </div>
      </div>

      {lane === 'tracking' && (
        <div className="event-details__group">
          <div className="event-details__group-title">Current frame</div>
          <div className="event-details__field">
            <span className="event-details__label">Bounding box</span>
            <span className="event-details__value">
              {bbox ? `(${bbox[0]}, ${bbox[1]}) – (${bbox[2]}, ${bbox[3]})` : '—'}
            </span>
          </div>
        </div>
      )}

      {numericalColumns.length > 0 && (
        <div className="event-details__group">
          <div className="event-details__group-title">Metadata over time (±{Math.floor(GRAPH_WINDOW_SIZE / 2)} frames)</div>
          {numericalColumns.map((column, index) => (
            <Sparkline
              key={column}
              title={column}
              values={windowFrames.map((f) =>
                lane === 'tracking' ? (f.tracking?.numerical[column] ?? null) : (f.behaviour.numerical[column] ?? null),
              )}
              centerOffset={centerOffset}
              color={SPARKLINE_COLORS[index % SPARKLINE_COLORS.length]}
            />
          ))}
        </div>
      )}

      {!readOnly && (
        <ValidationSection
          eventId={event.id}
          valid={event.valid}
          note={event.validationNote}
          onSetValidation={(eventId, valid) => setEventValidation(fileId, lane, eventId, valid)}
          onSetNote={(eventId, note) => setEventNote(fileId, lane, eventId, note)}
        />
      )}
    </div>
  )
}

// A stable empty-array fallback — never inline `?? []`, which would create a fresh array
// reference every render and defeat the useMemo below it feeds (same pitfall as
// BoundingBoxOverlay's EMPTY_EVENTS/EMPTY_FRAMES constants).
const EMPTY_DIFF_EVENTS: GenericEvent[] = []

function diffReasonLabel(reason: string): string {
  if (reason === 'missing') return 'Missing'
  if (reason === 'name') return 'Name'
  if (reason === 'duration') return 'Duration'
  return reason
}

/** A computed diff event's details — minimal by design: which reason(s) this base
 * occurrence was flagged for and its range, nothing else. The full opinion distributions,
 * source events, and the actual resolving UI live entirely in Diff Resolver now. A
 * separate component (not a branch inside LaneDetails) so switching between a diff file and
 * a real file never changes which hooks run for the same component instance — see where
 * this is chosen in EventDetailsPane below. */
function DiffLaneDetails({ file, lane }: { file: LoadedFile; lane: EventLane }) {
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)
  const events = file.behaviourLanes[lane] ?? EMPTY_DIFF_EVENTS
  const event = useMemo(() => findActiveEvent(events, currentTime), [events, currentTime])

  const navButtons = <EventNavButtons events={events} currentTime={currentTime} activeEvent={event} controller={controller} />

  if (!event) {
    return (
      <div className="event-details__content">
        {navButtons}
        <div className="event-details__placeholder">No {laneDisplayLabel(lane)} event at the current time</div>
      </div>
    )
  }

  const reasons = [...new Set((event.diffOpinions ?? []).map((opinion) => opinion.reason))]

  return (
    <div className="event-details__content">
      {navButtons}
      <div className="event-details__group">
        <div className="event-details__group-title">Diff</div>
        <div className="event-details__row">
          <span className="event-details__value">
            {reasons.length === 1 ? 'Reason' : 'Reasons'}: {reasons.map(diffReasonLabel).join(', ')}
            {event.diffResolved ? ' — Resolved' : ''}
          </span>
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Range</span>
          <span className="event-details__value">
            {formatTime(event.start)} – {formatTime(event.end)}
          </span>
        </div>
      </div>
    </div>
  )
}

function fileHasLane(file: LoadedFile, lane: EventLane): boolean {
  return lane === 'tracking' ? file.trackingEvents !== null : lane in file.behaviourLanes
}

function defaultLaneFor(file: LoadedFile): EventLane {
  return Object.keys(file.behaviourLanes)[0] ?? 'tracking'
}

export function EventDetailsPane({ api }: IDockviewPanelProps<PaneParams>) {
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const selection = useEventDetailsStore((state) => state.selectionByPaneId[api.id])
  const setSelection = useEventDetailsStore((state) => state.setSelection)

  if (fileOrder.length === 0) {
    return (
      <div className="event-details-pane">
        <div className="event-details__placeholder">Open a file to see event details</div>
      </div>
    )
  }

  // Falls back to the first loaded file whenever the pane's remembered selection points at
  // a file that's since been unloaded (or there's no selection yet).
  const selectedFileId = selection && filesById[selection.fileId] ? selection.fileId : fileOrder[0]
  const selectedFile = filesById[selectedFileId]
  // Keeps the same lane id across a file switch when possible (e.g. staying on `behaviour`
  // if both files have one), falling back to that file's own default lane otherwise.
  const selectedLane = selection && fileHasLane(selectedFile, selection.lane) ? selection.lane : defaultLaneFor(selectedFile)

  const tabLanes = [...Object.keys(selectedFile.behaviourLanes), ...(selectedFile.trackingEvents !== null ? ['tracking'] : [])]

  return (
    <div className="event-details-pane">
      <div className="event-details-pane__file-picker">
        <select
          value={selectedFileId}
          onChange={(e) => setSelection(api.id, { fileId: e.target.value, lane: selectedLane })}
        >
          {fileOrder.map((fileId) => (
            <option key={fileId} value={fileId}>
              {filesById[fileId].csvFileName}
            </option>
          ))}
        </select>
      </div>

      <div className="event-details-pane__tabs">
        {tabLanes.map((tabLane) => (
          <button
            key={tabLane}
            type="button"
            className={selectedLane === tabLane ? 'event-details-pane__tab event-details-pane__tab--active' : 'event-details-pane__tab'}
            onClick={() => setSelection(api.id, { fileId: selectedFileId, lane: tabLane })}
          >
            {laneDisplayLabel(tabLane)}
          </button>
        ))}
      </div>

      {selectedFile.diffInfo !== undefined && isDiffLaneId(selectedLane) ? (
        <DiffLaneDetails file={selectedFile} lane={selectedLane} />
      ) : (
        <LaneDetails
          fileId={selectedFileId}
          file={selectedFile}
          lane={selectedLane}
          readOnly={selectedFile.diffInfo !== undefined}
        />
      )}
    </div>
  )
}
