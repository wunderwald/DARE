import { useMemo, useState } from 'react'
import type { SVGProps } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { AnnotationFrame } from '../../store/timelineStore'
import { findActiveEvent, findFrameIndexAtTime, frameWindow } from '../../store/timelineSelectors'
import { useEventDetailsStore } from '../../store/eventDetailsStore'
import { analysisClassColor, buildAnalysisClassColorMap, trackingColor } from '../TimelinePane/eventColors'
import type { PaneParams } from '../PaneTab/PaneTab'
import './EventDetailsPane.css'

const GRAPH_WINDOW_SIZE = 1000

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

function Badge({ label, tone = 'default' }: { label: string; tone?: 'default' | 'warning' }) {
  return <span className={`event-details__badge event-details__badge--${tone}`}>{label}</span>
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

function TrackingDetails({ frame, currentIndex, frames }: { frame: AnnotationFrame; currentIndex: number; frames: AnnotationFrame[] }) {
  const trackingEvents = useTimelineStore((state) => state.trackingEvents)
  const setTrackingEventValidation = useTimelineStore((state) => state.setTrackingEventValidation)
  const setTrackingEventNote = useTimelineStore((state) => state.setTrackingEventNote)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const event = useMemo(() => findActiveEvent(trackingEvents, currentTime), [trackingEvents, currentTime])

  // All hooks must run before the early return below, so the window/series
  // memos are computed unconditionally even though they're only used when
  // an event is active.
  const { frames: windowFrames, centerOffset } = useMemo(
    () => frameWindow(frames, currentIndex, GRAPH_WINDOW_SIZE),
    [frames, currentIndex],
  )
  const presenceAgreementSeries = useMemo(() => windowFrames.map((f) => f.presenceAgreement), [windowFrames])
  const agreementMedianSeries = useMemo(() => windowFrames.map((f) => f.agreementMedian), [windowFrames])

  if (!event) {
    return <div className="event-details__placeholder">No tracking event at the current time</div>
  }

  return (
    <div className="event-details__content">
      <div className="event-details__group">
        <div className="event-details__group-title">Event</div>
        <div className="event-details__row">
          <span className="event-details__chip" style={{ background: trackingColor(event.category) }} />
          <span className="event-details__value">{frame.state}</span>
          {event.unusable && <Badge label="Unusable" tone="warning" />}
          {event.unclear && <Badge label="Unclear" tone="warning" />}
          {event.isTest && <Badge label="Test" />}
          {event.edited && <Badge label="Edited" />}
          {event.valid !== null && <Badge label="Validated" />}
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Range</span>
          <span className="event-details__value">{formatTime(event.start)} – {formatTime(event.end)}</span>
        </div>
        {event.testId && (
          <div className="event-details__field">
            <span className="event-details__label">Test</span>
            <span className="event-details__value">#{event.testId}{event.testStratum ? ` (${event.testStratum})` : ''}</span>
          </div>
        )}
      </div>

      <div className="event-details__group">
        <div className="event-details__group-title">Current frame</div>
        <div className="event-details__field">
          <span className="event-details__label">Trajectories</span>
          <span className="event-details__value">{frame.nTraj}</span>
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Flags</span>
          <span className="event-details__value">
            {frame.flags.length > 0 ? frame.flags.join(', ') : '—'}
          </span>
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Bounding box</span>
          <span className="event-details__value">
            {frame.bbox ? `(${frame.bbox[0]}, ${frame.bbox[1]}) – (${frame.bbox[2]}, ${frame.bbox[3]})` : '—'}
          </span>
        </div>
      </div>

      <div className="event-details__group">
        <div className="event-details__group-title">Trajectory agreement (±{Math.floor(GRAPH_WINDOW_SIZE / 2)} frames)</div>
        <Sparkline title="Presence agreement" values={presenceAgreementSeries} centerOffset={centerOffset} color="#4f8fef" />
        <Sparkline title="Agreement median" values={agreementMedianSeries} centerOffset={centerOffset} color="#00b8d9" />
      </div>

      <ValidationSection
        eventId={event.id}
        valid={event.valid}
        note={event.validationNote}
        onSetValidation={setTrackingEventValidation}
        onSetNote={setTrackingEventNote}
      />
    </div>
  )
}

function BehaviourDetails() {
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const setBehaviourEventValidation = useTimelineStore((state) => state.setBehaviourEventValidation)
  const setBehaviourEventNote = useTimelineStore((state) => state.setBehaviourEventNote)
  const resizeBehaviourEventEdge = useTimelineStore((state) => state.resizeBehaviourEventEdge)
  const frames = useTimelineStore((state) => state.frames)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const videoDuration = usePlaybackStore((state) => state.duration)

  const colors = useMemo(() => buildAnalysisClassColorMap(behaviourEvents), [behaviourEvents])
  const event = useMemo(() => findActiveEvent(behaviourEvents, currentTime), [behaviourEvents, currentTime])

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

  if (!event) {
    return <div className="event-details__placeholder">No behaviour event at the current time</div>
  }

  const csvExtent = frames.length > 0 ? frames[frames.length - 1].timeS : 0
  const duration = videoDuration > 0 ? videoDuration : csvExtent

  const handleStartEditingRange = () => {
    setStartInput(formatTime(event.start))
    setEndInput(formatTime(event.end))
    setEditingRange(true)
  }

  const handleConfirmRange = () => {
    const newStart = parseTime(startInput)
    const newEnd = parseTime(endInput)
    if (newStart !== null) resizeBehaviourEventEdge(event.id, 'start', newStart, 0, duration)
    if (newEnd !== null) resizeBehaviourEventEdge(event.id, 'end', newEnd, 0, duration)
    setEditingRange(false)
  }

  return (
    <div className="event-details__content">
      <div className="event-details__group">
        <div className="event-details__group-title">Event</div>
        <div className="event-details__row">
          <span className="event-details__chip" style={{ background: analysisClassColor(colors, event.analysisClass) }} />
          <span className="event-details__value">{event.behaviour}</span>
          {event.unusable && <Badge label="Unusable" tone="warning" />}
          {event.unclear && <Badge label="Unclear" tone="warning" />}
          {event.isTest && <Badge label="Test" />}
          {event.edited && <Badge label="Edited" />}
          {event.valid !== null && <Badge label="Validated" />}
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Analysis class</span>
          <span className="event-details__value">{event.analysisClass ?? '—'}</span>
        </div>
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
              <button
                type="button"
                className="event-details__pen-button"
                onClick={handleStartEditingRange}
                title="Edit start/end time"
              >
                <PenIcon />
              </button>
            </span>
          )}
        </div>
        {event.testId && (
          <div className="event-details__field">
            <span className="event-details__label">Test</span>
            <span className="event-details__value">#{event.testId}{event.testStratum ? ` (${event.testStratum})` : ''}</span>
          </div>
        )}
      </div>

      <ValidationSection
        eventId={event.id}
        valid={event.valid}
        note={event.validationNote}
        onSetValidation={setBehaviourEventValidation}
        onSetNote={setBehaviourEventNote}
      />
    </div>
  )
}

export function EventDetailsPane({ api }: IDockviewPanelProps<PaneParams>) {
  const lane = useEventDetailsStore((state) => state.laneByPaneId[api.id] ?? 'behaviour')
  const setLane = useEventDetailsStore((state) => state.setLane)
  const frames = useTimelineStore((state) => state.frames)
  const currentTime = usePlaybackStore((state) => state.currentTime)

  const currentIndex = useMemo(() => findFrameIndexAtTime(frames, currentTime), [frames, currentTime])
  const currentFrame = currentIndex >= 0 ? frames[currentIndex] : null

  return (
    <div className="event-details-pane">
      <div className="event-details-pane__tabs">
        <button
          type="button"
          className={lane === 'behaviour' ? 'event-details-pane__tab event-details-pane__tab--active' : 'event-details-pane__tab'}
          onClick={() => setLane(api.id, 'behaviour')}
        >
          Behaviour
        </button>
        <button
          type="button"
          className={lane === 'tracking' ? 'event-details-pane__tab event-details-pane__tab--active' : 'event-details-pane__tab'}
          onClick={() => setLane(api.id, 'tracking')}
        >
          Tracking
        </button>
      </div>

      {!currentFrame ? (
        <div className="event-details__placeholder">Open a CSV to see event details</div>
      ) : lane === 'behaviour' ? (
        <BehaviourDetails />
      ) : (
        <TrackingDetails frame={currentFrame} currentIndex={currentIndex} frames={frames} />
      )}
    </div>
  )
}
