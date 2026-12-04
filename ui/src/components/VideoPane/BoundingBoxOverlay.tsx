import { useEffect, useMemo, useState } from 'react'
import type { RefObject } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent, GenericFrame } from '../../store/timelineStore'
import { useBoundingBoxStore } from '../../store/boundingBoxStore'
import { findActiveEvent, findFrameIndexAtTime, frameDurationOf } from '../../store/timelineSelectors'
import { computeTypicalStep } from '../../utils/csvImport/genericAnnotationParser'
import { buildKeyColorMap, keyColor, laneHue } from '../TimelinePane/eventColors'
import { formatCategoricalValue, isEmptyCategoricalValue } from '../../utils/categoricalValue'
import { UNCERTAIN_EVENT_COLOR, laneUncertainEventIds } from '../../utils/uncertainty'
import { memberAtTime } from '../../utils/eventMerge'
import { interpolatedBox } from '../../utils/boxInterpolation'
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
  /** Only used to re-run the rect sync once the <video> element actually mounts. */
  videoUrl: string | null
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

/** Shared by both lanes — tracking and behaviour events carry the same flag shape. */
function verdictBadges(event: { edited: boolean; valid: boolean | null }): string[] {
  return [event.edited && 'Edited', event.valid !== null && 'Validated'].filter((label): label is string =>
    Boolean(label),
  )
}

// Fixed estimate rather than a real measurement — just enough to decide
// which side of the box the card fits on and to keep it from running off
// the bottom, without needing a second observer on the card itself.
const CARD_WIDTH = 220
const CARD_HEIGHT_ESTIMATE = 190

// Stable module-level references, not `?? []` literals at the read sites below: a fresh
// array literal every render would needlessly invalidate the useMemo calls that depend on
// `behaviourEvents` whenever there's no source file (or it has no tracking/behaviour data).
const EMPTY_FRAMES: GenericFrame[] = []
const EMPTY_EVENTS: GenericEvent[] = []

export function BoundingBoxOverlay({ videoRef, stageRef, show, videoUrl }: BoundingBoxOverlayProps) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [intrinsicSize, setIntrinsicSize] = useState<IntrinsicSize | null>(null)
  const [isHovering, setIsHovering] = useState(false)
  const [isPinned, setIsPinned] = useState(false)

  const sourceFileId = useBoundingBoxStore((state) => state.sourceFileId)
  const interpolate = useBoundingBoxStore((state) => state.interpolate)
  const sourceFile = useTimelineStore((state) => (sourceFileId ? (state.filesById[sourceFileId] ?? null) : null))
  // What the hover card shows: null = the tracking file's own data, otherwise one behaviour
  // lane of some other loaded file (tracking and behaviour never share a file).
  const cardSource = useBoundingBoxStore((state) => state.cardSource)
  const cardFile = useTimelineStore((state) => (cardSource ? (state.filesById[cardSource.fileId] ?? null) : null))
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const fps = usePlaybackStore((state) => state.fps)

  const frames = sourceFile?.frames ?? EMPTY_FRAMES
  const trackingEvents = sourceFile?.trackingEvents ?? null
  const behaviourEvents = (cardSource && cardFile?.behaviourLanes[cardSource.lane]) || EMPTY_EVENTS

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
    // Observes both: the video's own rendered box can stay the same size while still
    // shifting position within the stage (e.g. the stage's height changes but the video
    // stays width-constrained, so it just re-centers vertically) — that alone wouldn't
    // fire a video-only observer, leaving `rect` stale relative to the stage.
    const observer = new ResizeObserver(update)
    observer.observe(video)
    observer.observe(stage)
    video.addEventListener('loadedmetadata', update)
    return () => {
      observer.disconnect()
      video.removeEventListener('loadedmetadata', update)
    }
  }, [videoRef, stageRef, videoUrl])

  const frameIndex = findFrameIndexAtTime(frames, currentTime)
  const frame = frameIndex >= 0 ? frames[frameIndex] : null
  // Tracking rows are contiguous samples, but usually sparser than the video's own frames
  // (e.g. 5 Hz boxes on a 25 fps video) — so a row stays valid until the next sample is
  // due, i.e. for one sample step, not one video frame. Anything further off means
  // currentTime has run past the CSV's covered range entirely.
  const frameDuration = frameDurationOf(frames, fps)
  const sampleStep = useMemo(() => computeTypicalStep(frames), [frames])
  const hasCurrentFrame = frame !== null && Math.abs(currentTime - frame.timeS) <= Math.max(frameDuration, sampleStep)
  // Interpolated between this sample and the next when switched on; a centre jump of more
  // than half the video width counts as a different detection, not movement.
  const maxJump = intrinsicSize ? intrinsicSize.width / 2 : Infinity
  const bbox = !hasCurrentFrame
    ? null
    : interpolate
      ? interpolatedBox(frames, frameIndex, currentTime, sampleStep, maxJump)
      : (frame!.tracking?.bbox ?? null)

  // pointTolerance: a zero-duration event (e.g. a Loopy row with a blank Stop) is only
  // ever an exact floating-point equality match for currentTime otherwise.
  const event = useMemo(
    () => findActiveEvent(trackingEvents ?? [], currentTime, frameDuration),
    [trackingEvents, currentTime, frameDuration],
  )
  const behaviourEvent = useMemo(
    () => findActiveEvent(behaviourEvents, currentTime, frameDuration),
    [behaviourEvents, currentTime, frameDuration],
  )
  const trackingColors = useMemo(
    () => buildKeyColorMap((trackingEvents ?? []).map((candidate) => candidate.key), laneHue(`${sourceFileId}:tracking`)),
    [trackingEvents, sourceFileId],
  )
  const behaviourColors = useMemo(
    () => buildKeyColorMap(behaviourEvents.map((candidate) => candidate.key), laneHue(`${cardSource?.fileId}:${cardSource?.lane}`)),
    [behaviourEvents, cardSource],
  )

  if (!show || !sourceFile || frames.length === 0 || !rect || !intrinsicSize) return null

  if (!bbox || !event || !frame) {
    return (
      <div className="bbox-overlay" style={rect}>
        <div className="bbox-overlay__badge">{event ? `No detection (${event.key})` : 'No detection'}</div>
      </div>
    )
  }

  const [x0, y0, x1, y1] = bbox

  const boxLeftPct = (x0 / intrinsicSize.width) * 100
  const boxTopPct = (y0 / intrinsicSize.height) * 100
  const boxWidthPct = ((x1 - x0) / intrinsicSize.width) * 100
  const boxHeightPct = ((y1 - y0) / intrinsicSize.height) * 100

  // The card's header chip still uses the tracking event's own key color (useful for
  // telling categories apart there); the box itself is always a fixed green (see the CSS).
  const trackingKeyColor = keyColor(trackingColors, event.key)
  const showCard = isHovering || isPinned
  const behaviourEventUncertain =
    behaviourEvent !== null && cardFile !== null && cardSource !== null
      ? laneUncertainEventIds(cardFile, cardSource.lane, [behaviourEvent]).has(behaviourEvent.id)
      : false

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
          {cardSource === null ? (
            <>
              <div className="bbox-overlay__card-row">
                <span className="bbox-overlay__card-chip" style={{ background: trackingKeyColor }} />
                <strong>{event.key}</strong>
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
              {Object.entries(frame.tracking?.categorical ?? {})
                .filter(([, value]) => !isEmptyCategoricalValue(value))
                .map(([column, value]) => (
                  <div className="bbox-overlay__card-field" key={column}>
                    <span>{column}</span>
                    <span>{formatCategoricalValue(value)}</span>
                  </div>
                ))}
              {Object.entries(frame.tracking?.numerical ?? {}).map(([column, value]) => (
                <div className="bbox-overlay__card-field" key={column}>
                  <span>{column}</span>
                  <span>{value !== null ? value.toFixed(3) : '—'}</span>
                </div>
              ))}
            </>
          ) : behaviourEvent ? (
            <>
              <div className="bbox-overlay__card-row">
                <span className="bbox-overlay__card-chip" style={{ background: behaviourEventUncertain ? UNCERTAIN_EVENT_COLOR : keyColor(behaviourColors, behaviourEvent.key) }} />
                <strong>{behaviourEvent.key}</strong>
                {verdictBadges(behaviourEvent).map((label) => (
                  <span key={label} className="bbox-overlay__card-badge">
                    {label}
                  </span>
                ))}
              </div>
              <div className="bbox-overlay__card-field">
                <span>Range</span>
                <span>
                  {formatTime(behaviourEvent.start)}–{formatTime(behaviourEvent.end)}
                </span>
              </div>
              {/* A merged event: the metadata of the original event under the playhead. */}
              {Object.entries((memberAtTime(behaviourEvent, currentTime) ?? behaviourEvent).categorical)
                .filter(([, value]) => !isEmptyCategoricalValue(value))
                .map(([column, value]) => (
                  <div className="bbox-overlay__card-field" key={column}>
                    <span>{column}</span>
                    <span>{formatCategoricalValue(value)}</span>
                  </div>
                ))}
            </>
          ) : (
            <div className="bbox-overlay__card-row">
              <span>No event at this time</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
