import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent, SVGProps } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { BehaviourEvent, TrackingEvent } from '../../store/timelineStore'
import { useFocusEventDetails } from '../../hooks/useFocusEventDetails'
import { useDismissableMenu } from '../../hooks/useDismissableMenu'
import { FilterIcon } from '../icons/FilterIcon'
import type { EventLane } from '../../store/eventDetailsStore'
import { parseAnnotationCsv } from './annotationCsv'
import { analysisClassColor, buildAnalysisClassColorMap, trackingColor } from './eventColors'
import { exportEventsJson, exportExtendedCsv } from '../../store/exportAnnotations'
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
  return `${event.state}  ${range}${flags ? `  (${flags})` : ''}`
}

function behaviourTooltip(event: BehaviourEvent): string {
  const range = `${formatTick(event.start)}–${formatTick(event.end)}`
  const flags = [event.unusable && 'unusable', event.unclear && 'unclear', event.isTest && 'test']
    .filter(Boolean)
    .join(', ')
  const analysisClass = event.analysisClass ? ` (${event.analysisClass})` : ''
  return `${event.behaviour}${analysisClass}  ${range}${flags ? `  [${flags}]` : ''}`
}

function eventBarClassName(event: {
  unusable: boolean
  unclear: boolean
  edited: boolean
  valid: boolean | null
}): string {
  const classes = ['timeline-pane__bar']
  if (event.unusable || event.unclear) classes.push('timeline-pane__bar--flagged')
  if (event.edited) classes.push('timeline-pane__bar--edited')
  if (event.valid !== null) classes.push(event.valid ? 'timeline-pane__bar--valid' : 'timeline-pane__bar--invalid')
  return classes.join(' ')
}

// A group of lanes belonging to one loaded file, shown under a single collapsible
// super-header (like an Ableton group track) — mirrors ColumnGroup in DataSheetPane.
// Only one group exists today (there's only ever one loaded file), but `laneIds` is a
// list rather than two fixed fields so this is ready for a file to contribute its own
// set of lanes once multi-file loading lands.
interface LaneGroup {
  id: string
  label: string
  laneIds: EventLane[]
}

type EditTool = 'pointer' | 'scissors' | 'slide-edge'

function PointerIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...props}>
      <path d="M5 3l10 7-4.2 1 2.3 4.6-2 1-2.3-4.6L5 15V3Z" />
    </svg>
  )
}

function ScissorsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="5.5" cy="5.5" r="2" />
      <circle cx="5.5" cy="14.5" r="2" />
      <path d="M7 6.8L16 15M7 13.2L16 5" />
    </svg>
  )
}

function SlideEdgeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M7 4v12M13 4v12" />
      <path d="M4.5 8l-1.5 2 1.5 2M15.5 8l1.5 2-1.5 2" />
    </svg>
  )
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

interface TriStateCheckboxProps {
  checked: boolean
  indeterminate: boolean
  onChange: () => void
}

// A plain checkbox's "indeterminate" visual (the dash state used here for "some but not
// all of this group's lanes are visible") isn't a prop — it's only ever settable
// imperatively on the DOM node, hence the ref + effect instead of just passing it down.
function TriStateCheckbox({ checked, indeterminate, onChange }: TriStateCheckboxProps) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return <input ref={ref} type="checkbox" checked={checked} onChange={onChange} />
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

  const [tool, setTool] = useState<EditTool>('pointer')
  // Which edge of which event a slide-edge drag is currently moving, kept in
  // a ref (not state) since it's only read from pointer-move handlers, not
  // rendered — turning it into state would re-render on every drag pixel.
  const edgeDrag = useRef<{ lane: EventLane; eventId: string; edge: 'start' | 'end' } | null>(null)

  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const trackingEvents = useTimelineStore((state) => state.trackingEvents)
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)
  const splitTrackingEvent = useTimelineStore((state) => state.splitTrackingEvent)
  const splitBehaviourEvent = useTimelineStore((state) => state.splitBehaviourEvent)
  const resizeTrackingEventEdge = useTimelineStore((state) => state.resizeTrackingEventEdge)
  const resizeBehaviourEventEdge = useTimelineStore((state) => state.resizeBehaviourEventEdge)

  const focusEventDetails = useFocusEventDetails()

  // Which individual lanes are hidden — not which groups are "collapsed": a group with
  // zero visible lanes simply renders no lane rows below its header, which is the
  // derived special case of hiding every lane in a group at once. The filter popup and
  // the group header's own click both funnel through toggleGroupVisibility/
  // toggleLaneVisibility below, so there's one source of truth for visibility.
  const [hiddenLaneIds, setHiddenLaneIds] = useState<Set<EventLane>>(() => new Set())
  const [filterMenuOpen, setFilterMenuOpen, filterMenuRef] = useDismissableMenu<HTMLDivElement>()

  // Only one group exists today — the one loaded file — but this is a list so the
  // rendering below already handles however many groups there'll be once multiple
  // files can be loaded at once.
  const groups = useMemo<LaneGroup[]>(
    () => [{ id: csvFileName ?? 'file', label: csvFileName ?? 'File', laneIds: ['behaviour', 'tracking'] }],
    [csvFileName],
  )

  // Toggles every lane in a group at once (the group header's own click, and the filter
  // popup's per-group checkbox): if any of them are currently visible, hide them all; if
  // they're all already hidden, show them all.
  const toggleGroupVisibility = useCallback((group: LaneGroup) => {
    setHiddenLaneIds((current) => {
      const next = new Set(current)
      const allHidden = group.laneIds.every((id) => next.has(id))
      for (const id of group.laneIds) {
        if (allHidden) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }, [])

  const toggleLaneVisibility = useCallback((laneId: EventLane) => {
    setHiddenLaneIds((current) => {
      const next = new Set(current)
      if (next.has(laneId)) next.delete(laneId)
      else next.add(laneId)
      return next
    })
  }, [])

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

  // Clicking an event bar jumps playback to its start and brings the lane
  // into view in an Event Details pane (see useFocusEventDetails).
  const handleEventClick = (lane: EventLane, start: number) => {
    controller?.seek(start)
    focusEventDetails(lane)
  }

  // A bar's click behaves differently per tool: pointer jumps/focuses (above),
  // scissors cuts it at the clicked position, slide-edge does nothing here
  // (it acts on pointer down/move/up instead, to support dragging).
  const handleBarClick = (lane: EventLane, eventId: string, start: number, clientX: number) => {
    if (tool === 'pointer') {
      handleEventClick(lane, start)
    } else if (tool === 'scissors') {
      const atTime = timeFromClientX(clientX)
      if (lane === 'tracking') splitTrackingEvent(eventId, atTime)
      else splitBehaviourEvent(eventId, atTime)
    }
  }

  // Slide-edge: grabs whichever edge of the clicked bar is nearer to the
  // pointer, then drags it along the same time scale as the ruler scrubber
  // (reusing timeFromClientX) until pointer-up. Pointer capture keeps the
  // move/up events targeting this element even once the cursor leaves it.
  const handleEdgeDragStart = (
    lane: EventLane,
    eventId: string,
    pointerEvent: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (tool !== 'slide-edge') return
    pointerEvent.stopPropagation()

    const rect = pointerEvent.currentTarget.getBoundingClientRect()
    const midpoint = rect.left + rect.width / 2
    const edge: 'start' | 'end' = pointerEvent.clientX < midpoint ? 'start' : 'end'

    edgeDrag.current = { lane, eventId, edge }
    pointerEvent.currentTarget.setPointerCapture(pointerEvent.pointerId)
  }

  const handleEdgeDragMove = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    const drag = edgeDrag.current
    if (!drag) return

    const time = timeFromClientX(pointerEvent.clientX)
    if (drag.lane === 'tracking') {
      resizeTrackingEventEdge(drag.eventId, drag.edge, time, 0, duration)
    } else {
      resizeBehaviourEventEdge(drag.eventId, drag.edge, time, 0, duration)
    }
  }

  const handleEdgeDragEnd = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (!edgeDrag.current) return
    edgeDrag.current = null
    pointerEvent.currentTarget.releasePointerCapture(pointerEvent.pointerId)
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

        <div className="timeline-pane__filter" ref={filterMenuRef}>
          <button
            type="button"
            className="timeline-pane__filter-button"
            aria-expanded={filterMenuOpen}
            aria-label="Filter lanes"
            title="Filter lanes"
            onClick={() => setFilterMenuOpen((open) => !open)}
          >
            <FilterIcon />
          </button>
          {filterMenuOpen && (
            <div className="timeline-pane__filter-dropdown">
              {groups.map((group) => {
                const visibleLaneIds = group.laneIds.filter((id) => !hiddenLaneIds.has(id))
                const allVisible = visibleLaneIds.length === group.laneIds.length
                const noneVisible = visibleLaneIds.length === 0
                return (
                  <div key={group.id} className="timeline-pane__filter-group">
                    <label className="timeline-pane__filter-item timeline-pane__filter-item--group">
                      <TriStateCheckbox
                        checked={allVisible}
                        indeterminate={!allVisible && !noneVisible}
                        onChange={() => toggleGroupVisibility(group)}
                      />
                      {group.label}
                    </label>
                    {group.laneIds.map((laneId) => (
                      <label key={laneId} className="timeline-pane__filter-item timeline-pane__filter-item--lane">
                        <input
                          type="checkbox"
                          checked={!hiddenLaneIds.has(laneId)}
                          onChange={() => toggleLaneVisibility(laneId)}
                        />
                        {laneId === 'behaviour' ? 'Behaviour' : 'Tracking'}
                      </label>
                    ))}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="timeline-pane__tools">
          <button
            type="button"
            className={tool === 'pointer' ? 'timeline-pane__tool timeline-pane__tool--active' : 'timeline-pane__tool'}
            onClick={() => setTool('pointer')}
            title="Pointer — click an event to jump to it"
          >
            <PointerIcon />
          </button>
          <button
            type="button"
            className={tool === 'scissors' ? 'timeline-pane__tool timeline-pane__tool--active' : 'timeline-pane__tool'}
            onClick={() => setTool('scissors')}
            title="Cut — click an event to split it in two"
          >
            <ScissorsIcon />
          </button>
          <button
            type="button"
            className={tool === 'slide-edge' ? 'timeline-pane__tool timeline-pane__tool--active' : 'timeline-pane__tool'}
            onClick={() => setTool('slide-edge')}
            title="Slide edge — drag an event's start/end"
          >
            <SlideEdgeIcon />
          </button>
        </div>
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

      <div className="timeline-pane__export">
        <span>Export:</span>
        <button type="button" disabled={frames.length === 0} onClick={exportExtendedCsv}>
          Extended CSV
        </button>
        <button type="button" disabled={frames.length === 0} onClick={exportEventsJson}>
          JSON Events
        </button>
      </div>

      {duration > 0 ? (
        <div className="timeline-pane__body">
          <div className="timeline-pane__legend">
            <div className="timeline-pane__legend-spacer" />
            {groups.map((group) => {
              const visibleLaneIds = group.laneIds.filter((id) => !hiddenLaneIds.has(id))
              const collapsed = visibleLaneIds.length === 0
              return (
                <Fragment key={group.id}>
                  <div className="timeline-pane__group-header" onClick={() => toggleGroupVisibility(group)}>
                    <span className="timeline-pane__group-chevron">{collapsed ? '▸' : '▾'}</span>
                    <span className="timeline-pane__group-label">{group.label}</span>
                  </div>
                  {visibleLaneIds.includes('behaviour') && <div className="timeline-pane__lane-label">Behaviour</div>}
                  {visibleLaneIds.includes('tracking') && <div className="timeline-pane__lane-label">Tracking</div>}
                </Fragment>
              )
            })}
          </div>
          <div ref={scrollRefCallback} className="timeline-pane__tracks-scroll">
            <div className={`timeline-pane__tracks timeline-pane__tracks--${tool}`} style={{ width: contentWidth }}>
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

              {groups.map((group) => {
                const visibleLaneIds = group.laneIds.filter((id) => !hiddenLaneIds.has(id))
                return (
                  <Fragment key={group.id}>
                    <div className="timeline-pane__group-row-spacer" />
                    {visibleLaneIds.includes('behaviour') && (
                      <div className="timeline-pane__track">
                        {behaviourEvents.map((event) => (
                          <div
                            key={event.id}
                            className={eventBarClassName(event)}
                            title={behaviourTooltip(event)}
                            onClick={(e) => handleBarClick('behaviour', event.id, event.start, e.clientX)}
                            onPointerDown={(e) => handleEdgeDragStart('behaviour', event.id, e)}
                            onPointerMove={handleEdgeDragMove}
                            onPointerUp={handleEdgeDragEnd}
                            style={{
                              left: `${(event.start / duration) * 100}%`,
                              width: `${((event.end - event.start) / duration) * 100}%`,
                              background: analysisClassColor(analysisClassColors, event.analysisClass),
                            }}
                          />
                        ))}
                      </div>
                    )}

                    {visibleLaneIds.includes('tracking') && (
                      <div className="timeline-pane__track">
                        {trackingEvents.map((event) => (
                          <div
                            key={event.id}
                            className={eventBarClassName(event)}
                            title={trackingTooltip(event)}
                            onClick={(e) => handleBarClick('tracking', event.id, event.start, e.clientX)}
                            onPointerDown={(e) => handleEdgeDragStart('tracking', event.id, e)}
                            onPointerMove={handleEdgeDragMove}
                            onPointerUp={handleEdgeDragEnd}
                            style={{
                              left: `${(event.start / duration) * 100}%`,
                              width: `${((event.end - event.start) / duration) * 100}%`,
                              background: trackingColor(event.category),
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </Fragment>
                )
              })}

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
