import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { BehaviourEvent, TrackingEvent } from '../../store/timelineStore'
import { useLayoutStore } from '../../store/layoutStore'
import { useEventDetailsStore } from '../../store/eventDetailsStore'
import type { EventLane } from '../../store/eventDetailsStore'
import { parseAnnotationCsv } from './annotationCsv'
import { analysisClassColor, buildAnalysisClassColorMap, trackingColor } from './eventColors'
import './TimelinePane.css'

const MIN_ZOOM = 1
const MAX_ZOOM = 60
const ZOOM_BUTTON_STEP = 0.1
const MIN_TICK_SPACING_PX = 70
const NICE_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]

function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

function formatTick(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

function trackingTooltip(event: TrackingEvent): string {
  const range = `${formatTick(event.start)}–${formatTick(event.end)}`
  const flags = [event.unusable && 'unusable', event.unclear && 'unclear', event.isTest && 'test']
    .filter(Boolean)
    .join(', ')
  return `${event.category}  ${range}${flags ? `  (${flags})` : ''}`
}

function behaviourTooltip(event: BehaviourEvent): string {
  const range = `${formatTick(event.start)}–${formatTick(event.end)}`
  const flags = [event.unusable && 'unusable', event.unclear && 'unclear', event.isTest && 'test']
    .filter(Boolean)
    .join(', ')
  const analysisClass = event.analysisClass ? ` (${event.analysisClass})` : ''
  return `${event.behaviour}${analysisClass}  ${range}${flags ? `  [${flags}]` : ''}`
}

/** Picks the smallest "nice" step whose on-screen spacing clears the minimum, so ticks never crowd. */
function pickTickStep(pixelsPerSecond: number): number {
  for (const step of NICE_STEPS) {
    if (step * pixelsPerSecond >= MIN_TICK_SPACING_PX) return step
  }
  return NICE_STEPS[NICE_STEPS.length - 1]
}

/**
 * Measures an element's width and keeps it live via ResizeObserver. Uses a
 * callback ref rather than `useRef` + a mount-only effect: the tracked
 * element here is conditionally rendered (behind a `duration > 0` check),
 * so it may not exist yet on first mount — a one-shot effect would observe
 * `null` and never retry once the real element shows up. A callback ref
 * fires again every time the element is attached or swapped out.
 */
function useElementWidth<T extends HTMLElement>() {
  const elementRef = useRef<T | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)
  const [width, setWidth] = useState(0)

  const refCallback = useCallback((element: T | null) => {
    elementRef.current = element
    observerRef.current?.disconnect()
    observerRef.current = null

    if (!element) return

    setWidth(element.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    observerRef.current = observer
  }, [])

  return [refCallback, width, elementRef] as const
}

export function TimelinePane() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [scrollRefCallback, viewportWidth, scrollRef] = useElementWidth<HTMLDivElement>()
  const rulerRef = useRef<HTMLDivElement>(null)
  const isScrubbing = useRef(false)

  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(zoom)
  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const trackingEvents = useTimelineStore((state) => state.trackingEvents)
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)

  const layoutApi = useLayoutStore((state) => state.api)
  const laneByPaneId = useEventDetailsStore((state) => state.laneByPaneId)
  const setEventDetailsLane = useEventDetailsStore((state) => state.setLane)

  // Behaviour events are colored by analysis class, assigned in first-seen order.
  const analysisClassColors = useMemo(() => buildAnalysisClassColorMap(behaviourEvents), [behaviourEvents])

  const csvExtent = frames.length > 0 ? frames[frames.length - 1].timeS : 0
  // The timeline tracks the video's duration once one is loaded; before
  // that, fall back to the CSV's own extent so events can still be previewed.
  const duration = videoDuration > 0 ? videoDuration : csvExtent

  const contentWidth = viewportWidth * zoom
  const pixelsPerSecond = duration > 0 ? contentWidth / duration : 0

  const handlePickCsv = () => fileInputRef.current?.click()

  const handleCsvChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const text = await file.text()
    try {
      const parsed = parseAnnotationCsv(text)
      loadAnnotations(file.name, parsed)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      window.alert(`Could not load "${file.name}": ${message}`)
    }
  }

  // Zoom to an explicit level around a fixed screen position (the cursor,
  // or the viewport centre for the toolbar buttons) so the timeline
  // content under it doesn't jump.
  const applyZoom = useCallback(
    (nextZoomRaw: number, clientX: number) => {
      const nextZoom = clampZoom(nextZoomRaw)
      const scrollEl = scrollRef.current
      if (!scrollEl || duration <= 0 || viewportWidth <= 0) {
        setZoom(nextZoom)
        return
      }

      const rect = scrollEl.getBoundingClientRect()
      const pointerX = clientX - rect.left
      const oldContentWidth = viewportWidth * zoomRef.current
      const timeAtPointer = oldContentWidth > 0 ? ((scrollEl.scrollLeft + pointerX) / oldContentWidth) * duration : 0

      setZoom(nextZoom)
      requestAnimationFrame(() => {
        const newContentWidth = viewportWidth * nextZoom
        scrollEl.scrollLeft = Math.max(0, (timeAtPointer / duration) * newContentWidth - pointerX)
      })
    },
    [duration, scrollRef, viewportWidth],
  )

  const handleZoomIn = () => {
    const rect = scrollRef.current?.getBoundingClientRect()
    applyZoom(zoom + ZOOM_BUTTON_STEP, rect ? rect.left + rect.width / 2 : 0)
  }
  const handleZoomOut = () => {
    const rect = scrollRef.current?.getBoundingClientRect()
    applyZoom(zoom - ZOOM_BUTTON_STEP, rect ? rect.left + rect.width / 2 : 0)
  }
  const handleZoomReset = () => setZoom(1)

  // Two-finger trackpad pinch surfaces as a ctrl-modified wheel event.
  // Non-passive so we can preventDefault and stop the page from zooming.
  useEffect(() => {
    const scrollEl = scrollRef.current
    if (!scrollEl) return

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      applyZoom(zoomRef.current * Math.exp(-event.deltaY * 0.01), event.clientX)
    }

    scrollEl.addEventListener('wheel', handleWheel, { passive: false })
    return () => scrollEl.removeEventListener('wheel', handleWheel)
  }, [scrollRef, applyZoom])

  // Scrubbing is confined to the ruler, not the whole tracks column, so
  // dragging inside a category row can't move the playhead.
  const timeFromClientX = useCallback(
    (clientX: number) => {
      const element = rulerRef.current
      if (!element || duration <= 0) return 0
      const rect = element.getBoundingClientRect()
      const ratio = (clientX - rect.left) / rect.width
      return Math.min(Math.max(ratio, 0), 1) * duration
    },
    [duration],
  )

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!controller || duration <= 0) return
    isScrubbing.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    controller.seek(timeFromClientX(event.clientX))
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing.current || !controller) return
    controller.seek(timeFromClientX(event.clientX))
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    isScrubbing.current = false
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  // Clicking an event bar jumps playback to its start and, if it's not
  // already visible somewhere, brings it into view in an Event Details pane:
  // the only one if there's just one open, otherwise the first one — but
  // only when none of them are already showing this lane.
  const handleEventClick = (lane: EventLane, start: number) => {
    controller?.seek(start)

    if (!layoutApi) return
    const eventDetailsPanels = layoutApi.panels.filter((panel) => panel.view.contentComponent === 'eventDetails')
    if (eventDetailsPanels.length === 0) return

    if (eventDetailsPanels.length === 1) {
      setEventDetailsLane(eventDetailsPanels[0].id, lane)
      return
    }

    const alreadyShowing = eventDetailsPanels.some((panel) => (laneByPaneId[panel.id] ?? 'tracking') === lane)
    if (!alreadyShowing) {
      setEventDetailsLane(eventDetailsPanels[0].id, lane)
    }
  }

  const ticks = useMemo(() => {
    if (duration <= 0 || pixelsPerSecond <= 0) return []
    const step = pickTickStep(pixelsPerSecond)
    const values: number[] = []
    for (let t = 0; t <= duration; t += step) values.push(t)
    return values
  }, [duration, pixelsPerSecond])

  const playheadLeft = duration > 0 ? (currentTime / duration) * contentWidth : 0

  return (
    <div className="timeline-pane">
      <div className="timeline-pane__toolbar">
        <button type="button" onClick={handlePickCsv}>
          Open CSV…
        </button>
        <span className="timeline-pane__filename">{csvFileName ?? 'No events loaded'}</span>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={handleCsvChange}
        />
        <div className="timeline-pane__zoom">
          <button type="button" onClick={handleZoomOut} title="Zoom out">
            −
          </button>
          <button type="button" onClick={handleZoomReset} title="Reset zoom">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={handleZoomIn} title="Zoom in">
            +
          </button>
        </div>
      </div>

      {duration > 0 ? (
        <div className="timeline-pane__body">
          <div className="timeline-pane__legend">
            <div className="timeline-pane__legend-spacer" />
            <div className="timeline-pane__lane-label">Tracking</div>
            <div className="timeline-pane__lane-label">Behaviour</div>
          </div>
          <div ref={scrollRefCallback} className="timeline-pane__tracks-scroll">
            <div className="timeline-pane__tracks" style={{ width: contentWidth }}>
              <div
                ref={rulerRef}
                className="timeline-pane__ruler"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
              >
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className="timeline-pane__tick"
                    style={{ left: `${(tick / duration) * 100}%` }}
                  >
                    {formatTick(tick)}
                  </span>
                ))}
              </div>

              <div className="timeline-pane__track">
                {trackingEvents.map((event) => (
                  <div
                    key={event.id}
                    className={
                      event.unusable || event.unclear
                        ? 'timeline-pane__bar timeline-pane__bar--flagged'
                        : 'timeline-pane__bar'
                    }
                    title={trackingTooltip(event)}
                    onClick={() => handleEventClick('tracking', event.start)}
                    style={{
                      left: `${(event.start / duration) * 100}%`,
                      width: `${((event.end - event.start) / duration) * 100}%`,
                      background: trackingColor(event.category),
                    }}
                  />
                ))}
              </div>

              <div className="timeline-pane__track">
                {behaviourEvents.map((event) => (
                  <div
                    key={event.id}
                    className={
                      event.unusable || event.unclear
                        ? 'timeline-pane__bar timeline-pane__bar--flagged'
                        : 'timeline-pane__bar'
                    }
                    title={behaviourTooltip(event)}
                    onClick={() => handleEventClick('behaviour', event.start)}
                    style={{
                      left: `${(event.start / duration) * 100}%`,
                      width: `${((event.end - event.start) / duration) * 100}%`,
                      background: analysisClassColor(analysisClassColors, event.analysisClass),
                    }}
                  />
                ))}
              </div>

              <div className="timeline-pane__playhead" style={{ left: `${playheadLeft}px` }} />
            </div>

          </div>
        </div>
      ) : (
        <div className="timeline-pane__placeholder">Open a video or a CSV to see the timeline</div>
      )}
    </div>
  )
}
