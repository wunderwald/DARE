import { useEffect, useMemo, useState } from 'react'
import type { RefObject } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import { findActiveEvent, findFrameIndexAtTime } from '../../store/timelineSelectors'
import {
  DEFAULT_TRACKING_COLOR,
  analysisClassColor,
  buildAnalysisClassColorMap,
  stateColor,
  trackingColor,
} from '../TimelinePane/eventColors'
import type { EventLane } from '../../store/eventDetailsStore'
import './BoundingBoxOverlay.css'

interface Rect {
  left: number
  top: number
  width: number
  height: number
}

interface IntrinsicSize {
  width: number
  height: number
}

interface BoundingBoxOverlayProps {
  videoRef: RefObject<HTMLVideoElement | null>
  stageRef: RefObject<HTMLDivElement | null>
  show: boolean
  /** Which lane's event data the hover/pin card shows — the box itself is always the tracking bbox. */
  lane: EventLane
  /** Only used to re-run the rect sync once the <video> element actually mounts. */
  videoUrl: string | null
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

/** Shared by both lanes — tracking and behaviour events carry the same flag shape. */
function verdictBadges(event: {
  unusable: boolean
  unclear: boolean
  isTest: boolean
  edited: boolean
  valid: boolean | null
}): string[] {
  return [
    event.unusable && 'Unusable',
    event.unclear && 'Unclear',
    event.isTest && 'Test',
    event.edited && 'Edited',
    event.valid !== null && 'Validated',
  ].filter((label): label is string => Boolean(label))
}

// Fixed estimate rather than a real measurement — just enough to decide
// which side of the box the card fits on and to keep it from running off
// the bottom, without needing a second observer on the card itself.
const CARD_WIDTH = 220
const CARD_HEIGHT_ESTIMATE = 190

export function BoundingBoxOverlay({ videoRef, stageRef, show, lane, videoUrl }: BoundingBoxOverlayProps) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [intrinsicSize, setIntrinsicSize] = useState<IntrinsicSize | null>(null)
  const [isHovering, setIsHovering] = useState(false)
  const [isPinned, setIsPinned] = useState(false)

  const frames = useTimelineStore((state) => state.frames)
  const trackingEvents = useTimelineStore((state) => state.trackingEvents)
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const currentTime = usePlaybackStore((state) => state.currentTime)

  // Keeps the overlay's pixel box (and the video's native resolution, for
  // converting bbox coordinates to percentages) in sync with the <video>
  // element's actual rendered rect, relative to the stage it's centered in —
  // this changes on pane resize or when a differently-shaped video loads.
  // Per-frame playhead updates never touch this; only real layout changes do.
  useEffect(() => {
    const video = videoRef.current
    const stage = stageRef.current
    if (!video || !stage) {
      setRect(null)
      setIntrinsicSize(null)
      return
    }

    const update = () => {
      const videoRect = video.getBoundingClientRect()
      const stageRect = stage.getBoundingClientRect()
      setRect({
        left: videoRect.left - stageRect.left,
        top: videoRect.top - stageRect.top,
        width: videoRect.width,
        height: videoRect.height,
      })
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setIntrinsicSize({ width: video.videoWidth, height: video.videoHeight })
      }
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(video)
    video.addEventListener('loadedmetadata', update)
    return () => {
      observer.disconnect()
      video.removeEventListener('loadedmetadata', update)
    }
  }, [videoRef, stageRef, videoUrl])

  const frameIndex = findFrameIndexAtTime(frames, currentTime)
  const frame = frameIndex >= 0 ? frames[frameIndex] : null
  // Frames are contiguous samples, so a valid frame at the current time is
  // always within about one frame's duration of it — anything further off
  // means currentTime has run past the CSV's covered range entirely.
  const frameDuration = frames.length > 1 ? frames[1].timeS - frames[0].timeS : 0.1
  const hasCurrentFrame = frame !== null && Math.abs(currentTime - frame.timeS) <= frameDuration
  const bbox = hasCurrentFrame ? frame!.bbox : null

  const event = useMemo(() => findActiveEvent(trackingEvents, currentTime), [trackingEvents, currentTime])
  const behaviourEvent = useMemo(
    () => findActiveEvent(behaviourEvents, currentTime),
    [behaviourEvents, currentTime],
  )
  const analysisClassColors = useMemo(() => buildAnalysisClassColorMap(behaviourEvents), [behaviourEvents])

  // Reset the pin as soon as the *displayed* lane's active event changes
  // identity (a new one starts, or none does) — done during render, React's
  // documented pattern for "adjusting state when an input changes", rather
  // than in an effect, since an effect would commit the stale, still-pinned
  // card first and only unpin on the render after. Switching the lane itself
  // doesn't unpin — only that lane's own event changing underneath it does.
  const activeEventId = lane === 'tracking' ? event?.id : behaviourEvent?.id
  const [pinnedForEventId, setPinnedForEventId] = useState<string | undefined>(undefined)
  if (pinnedForEventId !== activeEventId) {
    setPinnedForEventId(activeEventId)
    if (isPinned) setIsPinned(false)
  }

  if (!show || frames.length === 0 || !rect || !intrinsicSize) return null

  if (!bbox || !event || !frame) {
    return (
      <div className="bbox-overlay" style={rect}>
        <div className="bbox-overlay__badge">No detection</div>
      </div>
    )
  }

  const [x0, y0, x1, y1] = bbox

  const boxLeftPct = (x0 / intrinsicSize.width) * 100
  const boxTopPct = (y0 / intrinsicSize.height) * 100
  const boxWidthPct = ((x1 - x0) / intrinsicSize.width) * 100
  const boxHeightPct = ((y1 - y0) / intrinsicSize.height) * 100

  // The box itself is colored by the per-frame `state` (this frame's detection
  // reliability); the card's header chip below uses the event's `category`
  // instead (the whole event's trajectory agreement), matching how category
  // is colored everywhere else (Timeline, Event Details). Unusable/unclear
  // events override that with the same neutral grey used elsewhere for
  // "don't read anything into this" data, regardless of state.
  const boxColor = event.unusable || event.unclear ? DEFAULT_TRACKING_COLOR : stateColor(frame.state)
  const categoryColor = trackingColor(event.category)
  const showCard = isHovering || isPinned

  const boxLeftPx = (boxLeftPct / 100) * rect.width
  const boxTopPx = (boxTopPct / 100) * rect.height
  const boxRightPx = boxLeftPx + (boxWidthPct / 100) * rect.width
  const flipLeft = boxRightPx + 8 + CARD_WIDTH > rect.width
  const cardLeft = flipLeft ? Math.max(0, boxLeftPx - 8 - CARD_WIDTH) : boxRightPx + 8
  const cardTop = Math.min(Math.max(0, boxTopPx), Math.max(0, rect.height - CARD_HEIGHT_ESTIMATE))

  return (
    <div className="bbox-overlay" style={rect}>
      <div
        className="bbox-overlay__box"
        style={{
          left: `${boxLeftPct}%`,
          top: `${boxTopPct}%`,
          width: `${boxWidthPct}%`,
          height: `${boxHeightPct}%`,
          borderColor: boxColor,
        }}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onClick={(clickEvent) => {
          clickEvent.stopPropagation()
          setIsPinned((pinned) => !pinned)
        }}
      />

      {showCard && (
        <div className="bbox-overlay__card" style={{ left: cardLeft, top: cardTop, width: CARD_WIDTH }}>
          {lane === 'tracking' ? (
            <>
              <div className="bbox-overlay__card-row">
                <span className="bbox-overlay__card-chip" style={{ background: categoryColor }} />
                <strong>{frame.state}</strong>
                {verdictBadges(event).map((label) => (
                  <span key={label} className="bbox-overlay__card-badge">
                    {label}
                  </span>
                ))}
              </div>
              <div className="bbox-overlay__card-field">
                <span>Range</span>
                <span>
                  {formatTime(event.start)}–{formatTime(event.end)}
                </span>
              </div>
              <div className="bbox-overlay__card-field">
                <span>Trajectories</span>
                <span>{frame.nTraj}</span>
              </div>
              <div className="bbox-overlay__card-field">
                <span>Flags</span>
                <span>{frame.flags.length > 0 ? frame.flags.join(', ') : '—'}</span>
              </div>
              <div className="bbox-overlay__card-field">
                <span>Presence agr.</span>
                <span>{frame.presenceAgreement !== null ? frame.presenceAgreement.toFixed(3) : '—'}</span>
              </div>
              <div className="bbox-overlay__card-field">
                <span>Agreement med.</span>
                <span>{frame.agreementMedian !== null ? frame.agreementMedian.toFixed(3) : '—'}</span>
              </div>
              {event.testId && (
                <div className="bbox-overlay__card-field">
                  <span>Test</span>
                  <span>
                    #{event.testId}
                    {event.testStratum ? ` (${event.testStratum})` : ''}
                  </span>
                </div>
              )}
            </>
          ) : behaviourEvent ? (
            <>
              <div className="bbox-overlay__card-row">
                <span
                  className="bbox-overlay__card-chip"
                  style={{ background: analysisClassColor(analysisClassColors, behaviourEvent.analysisClass) }}
                />
                <strong>{behaviourEvent.behaviour}</strong>
                {verdictBadges(behaviourEvent).map((label) => (
                  <span key={label} className="bbox-overlay__card-badge">
                    {label}
                  </span>
                ))}
              </div>
              <div className="bbox-overlay__card-field">
                <span>Analysis class</span>
                <span>{behaviourEvent.analysisClass ?? '—'}</span>
              </div>
              <div className="bbox-overlay__card-field">
                <span>Range</span>
                <span>
                  {formatTime(behaviourEvent.start)}–{formatTime(behaviourEvent.end)}
                </span>
              </div>
              {behaviourEvent.testId && (
                <div className="bbox-overlay__card-field">
                  <span>Test</span>
                  <span>
                    #{behaviourEvent.testId}
                    {behaviourEvent.testStratum ? ` (${behaviourEvent.testStratum})` : ''}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="bbox-overlay__card-row">
              <span>No behaviour tagged</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
