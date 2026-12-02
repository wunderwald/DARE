import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, SVGProps } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { isComputedFile, useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent } from '../../store/timelineStore'
import { useFocusEventDetails } from '../../hooks/useFocusEventDetails'
import { useDismissableMenu } from '../../hooks/useDismissableMenu'
import { FilterIcon } from '../icons/FilterIcon'
import type { EventLane } from '../../store/eventDetailsStore'
import { buildKeyColorMap, keyColor, laneHue } from './eventColors'
import { laneDisplayLabel } from './laneLabels'
import { assignEventStackRows, stackDepthOf } from '../../utils/eventStacking'
import { formatCategoricalValue, isEmptyCategoricalValue } from '../../utils/categoricalValue'
import { UNCERTAIN_EVENT_COLOR, laneUncertainEventIds } from '../../utils/uncertainty'
import './TimelinePane.css'

// Must match the CSS's previous fixed .timeline-pane__track/.timeline-pane__lane-label
// height — now applied inline (and multiplied by a lane's stack depth) instead, since a
// lane with overlapping events needs more than one row of vertical space.
const BASE_TRACK_HEIGHT = 32

const MIN_ZOOM = 1
const MAX_ZOOM = 60
const ZOOM_BUTTON_STEP = 0.1
const MIN_TICK_SPACING_PX = 70
const NICE_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]

/** Composite key for a lane within a specific file — two files can share a bare lane id
 * (e.g. both have a `behaviour` lane), so this is what color maps, stacking maps, and
 * `hiddenLaneIds` are keyed by; rendering itself always has `fileId` in scope separately
 * (it's the enclosing group's own id), so nothing needs to parse this back apart. */
function laneKey(fileId: string, lane: EventLane): string {
  return `${fileId}:${lane}`
}

function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

function formatTick(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

/** One tooltip builder for both lanes now that an event's identifying text is its `key`
 * plus whatever categorical metadata it declares, rather than named fields. */
function eventTooltip(event: GenericEvent, uncertain: boolean): string {
  const range = `${formatTick(event.start)}–${formatTick(event.end)}`
  const metadata = Object.entries(event.categorical)
    .filter(([, value]) => !isEmptyCategoricalValue(value))
    .map(([column, value]) => `${column}: ${formatCategoricalValue(value)}`)
    .join(', ')
  const merged = event.members ? `  · merged from ${event.members.length} events` : ''
  return `${event.key}  ${range}${metadata ? `  (${metadata})` : ''}${merged}${uncertain ? '  · uncertain' : ''}`
}

function eventBarClassName(event: { edited: boolean; valid: boolean | null; diffResolved?: boolean }, isReadOnlyFile: boolean): string {
  const classes = ['timeline-pane__bar']
  // A reviewer's own verdict, not the AI pipeline's own flags — those are now ordinary
  // dynamic categorical metadata with no special meaning to this generic renderer.
  if (event.valid === false) classes.push('timeline-pane__bar--flagged')
  if (event.edited) classes.push('timeline-pane__bar--edited')
  if (event.valid !== null) classes.push(event.valid ? 'timeline-pane__bar--valid' : 'timeline-pane__bar--invalid')
  // Computed (a diff event, or a resolve file's own event), not annotated — can't be
  // split/resized here, so it gets its own visual cue rather than looking identical to an
  // editable bar.
  if (isReadOnlyFile) classes.push('timeline-pane__bar--diff')
  // Already committed in Diff Resolver — kept in the lane (see commitDiffResolution), but
  // dimmed here so it reads as "done" rather than still awaiting resolution.
  if (event.diffResolved) classes.push('timeline-pane__bar--resolved')
  return classes.join(' ')
}

// A group of lanes belonging to one loaded file, shown under a single collapsible
// super-header (like an Ableton group track) — mirrors ColumnGroup in DataSheetPane. One
// group per currently loaded file; `laneIds` are bare (not composite) lane ids scoped to
// that one file — `group.id` (the fileId) is what disambiguates them from another file's
// same-named lane wherever that matters (see laneKey above).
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
  const edgeDrag = useRef<{ fileId: string; lane: EventLane; eventId: string; edge: 'start' | 'end' } | null>(null)

  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)

  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const splitEvent = useTimelineStore((state) => state.splitEvent)
  const resizeEventEdge = useTimelineStore((state) => state.resizeEventEdge)

  const focusEventDetails = useFocusEventDetails()

  // Which individual lanes are hidden (keyed by laneKey, not the bare lane id — see above)
  // — not which groups are "collapsed": a group with zero visible lanes simply renders no
  // lane rows below its header, which is the derived special case of hiding every lane in
  // a group at once. The filter popup and the group header's own click both funnel through
  // toggleGroupVisibility/toggleLaneVisibility below, so there's one source of truth for
  // visibility.
  const [hiddenLaneKeys, setHiddenLaneKeys] = useState<Set<string>>(() => new Set())
  const [filterMenuOpen, setFilterMenuOpen, filterMenuRef] = useDismissableMenu<HTMLDivElement>()

  // One group per currently loaded file. One lane per behaviour-lane id the file declares
  // (one for plain CSV/Solomon Coder, one per category for Loopy), plus 'tracking' only
  // when that file actually declared a tracking lane.
  const groups = useMemo<LaneGroup[]>(
    () =>
      fileOrder.map((fileId) => {
        const file = filesById[fileId]
        return {
          id: fileId,
          label: file.csvFileName,
          laneIds: [...Object.keys(file.behaviourLanes), ...(file.trackingEvents !== null ? ['tracking'] : [])],
        }
      }),
    [fileOrder, filesById],
  )

  // Toggles every lane in a group at once (the group header's own click, and the filter
  // popup's per-group checkbox): if any of them are currently visible, hide them all; if
  // they're all already hidden, show them all.
  const toggleGroupVisibility = useCallback((group: LaneGroup) => {
    setHiddenLaneKeys((current) => {
      const next = new Set(current)
      const keys = group.laneIds.map((laneId) => laneKey(group.id, laneId))
      const allHidden = keys.every((key) => next.has(key))
      for (const key of keys) {
        if (allHidden) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }, [])

  const toggleLaneVisibility = useCallback((key: string) => {
    setHiddenLaneKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  // One color map and one stack-row assignment per (file, lane) pair, each lane with its
  // own hue (laneHue) — lanes are independent by construction (most visibly true for
  // Loopy's per-category lanes, and now also true of two different files' own lanes), so
  // each gets its own hue/stacking rather than competing with an unrelated lane; within a
  // lane, distinct keys vary by saturation instead (see buildKeyColorMap). Same-category
  // rows in a Loopy file can genuinely overlap in time — stacking renders overlapping bars
  // in distinct sub-rows instead of on top of each other.
  const colorsByLaneKey = useMemo(() => {
    const colors = new Map<string, Map<string, string>>()
    for (const fileId of fileOrder) {
      const file = filesById[fileId]
      for (const [laneId, events] of Object.entries(file.behaviourLanes)) {
        const key = laneKey(fileId, laneId)
        colors.set(key, buildKeyColorMap(events.map((event) => event.key), laneHue(key)))
      }
      if (file.trackingEvents !== null) {
        const key = laneKey(fileId, 'tracking')
        colors.set(key, buildKeyColorMap(file.trackingEvents.map((event) => event.key), laneHue(key)))
      }
    }
    return colors
  }, [fileOrder, filesById])

  // Uncertain events (confidence below the file's threshold, see utils/uncertainty.ts) are
  // drawn in red instead of their key color — computed per lane from the current event
  // spans, so it follows cuts and resizes.
  const uncertainByLaneKey = useMemo(() => {
    const uncertain = new Map<string, Set<string>>()
    for (const fileId of fileOrder) {
      const file = filesById[fileId]
      for (const [laneId, events] of Object.entries(file.behaviourLanes)) {
        uncertain.set(laneKey(fileId, laneId), laneUncertainEventIds(file, laneId, events))
      }
    }
    return uncertain
  }, [fileOrder, filesById])

  const stackRowsByLaneKey = useMemo(() => {
    const rows = new Map<string, Record<string, number>>()
    for (const fileId of fileOrder) {
      const file = filesById[fileId]
      for (const [laneId, events] of Object.entries(file.behaviourLanes)) {
        rows.set(laneKey(fileId, laneId), assignEventStackRows(events))
      }
      if (file.trackingEvents !== null) {
        rows.set(laneKey(fileId, 'tracking'), assignEventStackRows(file.trackingEvents))
      }
    }
    return rows
  }, [fileOrder, filesById])

  const trackHeightForLane = (key: string) => BASE_TRACK_HEIGHT * stackDepthOf(stackRowsByLaneKey.get(key) ?? {})

  // The timeline tracks the video's duration once one is loaded; before that, fall back to
  // the furthest extent any loaded file's own frames reach, so events can still be
  // previewed.
  const filesExtent = useMemo(
    () => Math.max(0, ...fileOrder.map((fileId) => { const frames = filesById[fileId].frames; return frames.length > 0 ? frames[frames.length - 1].timeS : 0 })),
    [fileOrder, filesById],
  )
  const duration = videoDuration > 0 ? videoDuration : filesExtent

  const contentWidth = viewportWidth * zoom
  const pixelsPerSecond = duration > 0 ? contentWidth / duration : 0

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

  // Clicking an event bar jumps playback to its start and brings the (file, lane) pair
  // into view in an Event Details pane (see useFocusEventDetails).
  const handleEventClick = (fileId: string, lane: EventLane, start: number) => {
    controller?.seek(start)
    focusEventDetails(fileId, lane)
  }

  // A bar's click behaves differently per tool: pointer jumps/focuses (above),
  // scissors cuts it at the clicked position, slide-edge does nothing here
  // (it acts on pointer down/move/up instead, to support dragging). A computed event (a
  // diff, or a resolve file's own event) is derived, not annotated — it always behaves like
  // the pointer tool regardless of which tool is active, since there's nothing sensible to
  // split/resize.
  const handleBarClick = (fileId: string, lane: EventLane, eventId: string, start: number, clientX: number) => {
    const file = filesById[fileId]
    if (tool === 'pointer' || (file && isComputedFile(file))) {
      handleEventClick(fileId, lane, start)
    } else if (tool === 'scissors') {
      splitEvent(fileId, lane, eventId, timeFromClientX(clientX))
    }
  }

  // Slide-edge: grabs whichever edge of the clicked bar is nearer to the
  // pointer, then drags it along the same time scale as the ruler scrubber
  // (reusing timeFromClientX) until pointer-up. Pointer capture keeps the
  // move/up events targeting this element even once the cursor leaves it.
  const handleEdgeDragStart = (
    fileId: string,
    lane: EventLane,
    eventId: string,
    pointerEvent: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (tool !== 'slide-edge') return
    const file = filesById[fileId]
    if (file && isComputedFile(file)) return
    pointerEvent.stopPropagation()

    const rect = pointerEvent.currentTarget.getBoundingClientRect()
    const midpoint = rect.left + rect.width / 2
    const edge: 'start' | 'end' = pointerEvent.clientX < midpoint ? 'start' : 'end'

    edgeDrag.current = { fileId, lane, eventId, edge }
    pointerEvent.currentTarget.setPointerCapture(pointerEvent.pointerId)
  }

  const handleEdgeDragMove = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    const drag = edgeDrag.current
    if (!drag) return
    resizeEventEdge(drag.fileId, drag.lane, drag.eventId, drag.edge, timeFromClientX(pointerEvent.clientX), 0, duration)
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
                const laneKeys = group.laneIds.map((laneId) => laneKey(group.id, laneId))
                const visibleLaneIds = group.laneIds.filter((id) => !hiddenLaneKeys.has(laneKey(group.id, id)))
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
                    {group.laneIds.map((laneId, i) => (
                      <label key={laneId} className="timeline-pane__filter-item timeline-pane__filter-item--lane">
                        <input
                          type="checkbox"
                          checked={!hiddenLaneKeys.has(laneKeys[i])}
                          onChange={() => toggleLaneVisibility(laneKeys[i])}
                        />
                        {laneDisplayLabel(laneId)}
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

      {duration > 0 ? (
        <div className="timeline-pane__body">
          <div className="timeline-pane__legend">
            <div className="timeline-pane__legend-spacer" />
            {groups.map((group) => {
              const visibleLaneIds = group.laneIds.filter((id) => !hiddenLaneKeys.has(laneKey(group.id, id)))
              const collapsed = visibleLaneIds.length === 0
              return (
                <Fragment key={group.id}>
                  <div className="timeline-pane__group-header" onClick={() => toggleGroupVisibility(group)}>
                    <span className="timeline-pane__group-chevron">{collapsed ? '▸' : '▾'}</span>
                    <span className="timeline-pane__group-label">{group.label}</span>
                  </div>
                  {visibleLaneIds.map((laneId) => (
                    <div
                      key={laneId}
                      className="timeline-pane__lane-label"
                      style={{ height: trackHeightForLane(laneKey(group.id, laneId)) }}
                    >
                      {laneDisplayLabel(laneId)}
                    </div>
                  ))}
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
                const fileId = group.id
                const file = filesById[fileId]
                const visibleLaneIds = group.laneIds.filter((id) => !hiddenLaneKeys.has(laneKey(fileId, id)))
                return (
                  <Fragment key={group.id}>
                    <div className="timeline-pane__group-row-spacer" />
                    {visibleLaneIds.map((lane) => {
                      const key = laneKey(fileId, lane)
                      const stackRows = stackRowsByLaneKey.get(key) ?? {}
                      const events = lane === 'tracking' ? file.trackingEvents ?? [] : file.behaviourLanes[lane] ?? []
                      const colors = colorsByLaneKey.get(key) ?? new Map<string, string>()
                      const uncertainIds = uncertainByLaneKey.get(key)
                      const isReadOnlyFile = isComputedFile(file)
                      return (
                        <div
                          key={lane}
                          className="timeline-pane__track"
                          style={{ height: BASE_TRACK_HEIGHT * stackDepthOf(stackRows) }}
                        >
                          {events.map((event) => (
                            <div
                              key={event.id}
                              className={`${eventBarClassName(event, isReadOnlyFile)}${event.members ? ' timeline-pane__bar--merged' : ''}`}
                              title={eventTooltip(event, uncertainIds?.has(event.id) ?? false)}
                              onClick={(e) => handleBarClick(fileId, lane, event.id, event.start, e.clientX)}
                              onPointerDown={(e) => handleEdgeDragStart(fileId, lane, event.id, e)}
                              onPointerMove={handleEdgeDragMove}
                              onPointerUp={handleEdgeDragEnd}
                              style={{
                                left: `${(event.start / duration) * 100}%`,
                                width: `${((event.end - event.start) / duration) * 100}%`,
                                top: (stackRows[event.id] ?? 0) * BASE_TRACK_HEIGHT + 6,
                                height: BASE_TRACK_HEIGHT - 12,
                                background: uncertainIds?.has(event.id) ? UNCERTAIN_EVENT_COLOR : keyColor(colors, event.key),
                              }}
                            >
                              {/* A merged event is one bar; thin ticks mark where its original events meet. */}
                              {event.members?.slice(1).map((member) => (
                                <span
                                  key={member.id}
                                  className="timeline-pane__bar-divider"
                                  style={{ left: `${((member.start - event.start) / (event.end - event.start)) * 100}%` }}
                                />
                              ))}
                            </div>
                          ))}
                        </div>
                      )
                    })}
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
