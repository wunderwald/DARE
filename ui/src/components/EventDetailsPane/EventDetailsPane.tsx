import { useMemo } from 'react'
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

function Badge({ label, tone = 'default' }: { label: string; tone?: 'default' | 'warning' }) {
  return <span className={`event-details__badge event-details__badge--${tone}`}>{label}</span>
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
          <span className="event-details__value">{event.category}</span>
          {event.unusable && <Badge label="Unusable" tone="warning" />}
          {event.unclear && <Badge label="Unclear" tone="warning" />}
          {event.isTest && <Badge label="Test" />}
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
          <span className="event-details__label">State</span>
          <span className="event-details__value">{frame.state || '—'}</span>
        </div>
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
    </div>
  )
}

function BehaviourDetails() {
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const colors = useMemo(() => buildAnalysisClassColorMap(behaviourEvents), [behaviourEvents])
  const event = useMemo(() => findActiveEvent(behaviourEvents, currentTime), [behaviourEvents, currentTime])

  if (!event) {
    return <div className="event-details__placeholder">No behaviour event at the current time</div>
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
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Analysis class</span>
          <span className="event-details__value">{event.analysisClass ?? '—'}</span>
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
    </div>
  )
}

export function EventDetailsPane({ api }: IDockviewPanelProps<PaneParams>) {
  const lane = useEventDetailsStore((state) => state.laneByPaneId[api.id] ?? 'tracking')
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
          className={lane === 'tracking' ? 'event-details-pane__tab event-details-pane__tab--active' : 'event-details-pane__tab'}
          onClick={() => setLane(api.id, 'tracking')}
        >
          Tracking
        </button>
        <button
          type="button"
          className={lane === 'behaviour' ? 'event-details-pane__tab event-details-pane__tab--active' : 'event-details-pane__tab'}
          onClick={() => setLane(api.id, 'behaviour')}
        >
          Behaviour
        </button>
      </div>

      {!currentFrame ? (
        <div className="event-details__placeholder">Open a CSV to see event details</div>
      ) : lane === 'tracking' ? (
        <TrackingDetails frame={currentFrame} currentIndex={currentIndex} frames={frames} />
      ) : (
        <BehaviourDetails />
      )}
    </div>
  )
}
