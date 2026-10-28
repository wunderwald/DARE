import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import type { DiffOpinion } from '../../types/annotation'
import { buildSourceColorMap, sourceKey } from './resolverColors'
import './DiffEventTimeline.css'

interface Marker {
  time: number
  kind: 'start' | 'end'
  color: string
  sourceFileName: string
}

/** Every marker that lands at the exact same (kind, time) — two sources can genuinely
 * agree on a boundary down to the second — grouped so their dots render as a row instead
 * of stacking invisibly on top of one another, while the line/label underneath them is
 * still drawn once per position rather than once per source. */
interface MarkerGroup {
  time: number
  kind: 'start' | 'end'
  sources: { color: string; sourceFileName: string }[]
}

interface DiffEventTimelineProps {
  opinions: DiffOpinion[]
  resolvedStart: number
  resolvedEnd: number
  onResolvedSpanChange: (start: number, end: number) => void
}

// How much local breathing room surrounds the tightest window containing every marker and
// the resolved span — purely cosmetic, so edge markers/handles aren't flush against the
// pane's own border. Kept small so the outermost markers stay close to the track's edges.
const WINDOW_PADDING_FRACTION = 0.025
// Floor for the local window's span — avoids a degenerate zero-width window (and so
// division by zero in pixelsPerSecond) for a point event with no other distinguishing
// candidates.
const MIN_WINDOW_SPAN_S = 1
// Evenly-spaced grid divisions across the local window, purely for orientation — not
// "nice" step rounding like TimelinePane's ruler, since this window is always small and an
// even split reads fine regardless of its exact span.
const GRID_DIVISIONS = 5

const MIN_ZOOM = 1
const MAX_ZOOM = 30
const ZOOM_BUTTON_STEP = 0.5

function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

function formatTick(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${secs}`
}

type LabelAnchor = 'left' | 'center' | 'right'

// Below this many pixels from either edge, a label (or a marker's dot row, anchored the
// same way so it always lines up with its own label directly above it) stops centering on
// its own x position — which would run it half off the track — and instead grows inward
// from that edge, without depending on the track having enough surrounding padding to
// spill into.
const LABEL_EDGE_THRESHOLD_PX = 36

function labelAnchorFor(x: number, trackWidth: number): LabelAnchor {
  if (x <= LABEL_EDGE_THRESHOLD_PX) return 'left'
  if (x >= trackWidth - LABEL_EDGE_THRESHOLD_PX) return 'right'
  return 'center'
}

function labelAnchorClass(anchor: LabelAnchor): string {
  return `diff-event-timeline__label--anchor-${anchor}`
}

// Horizontal gap between dots within the same (kind, time) group — small enough that a
// typical group (a handful of sources) still reads as "one marker, several contributors"
// rather than spreading across the track.
const DOT_SPACING_PX = 10

/** Each dot's own x offset from the group's reference position, laid out so the row as a
 * whole follows the exact same anchoring as the label directly above it: centered on the
 * reference point, starting at it and growing right, or ending at it and growing left. */
function dotOffsets(count: number, anchor: LabelAnchor): number[] {
  if (anchor === 'left') return Array.from({ length: count }, (_, i) => i * DOT_SPACING_PX)
  if (anchor === 'right') return Array.from({ length: count }, (_, i) => (i - (count - 1)) * DOT_SPACING_PX)
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * DOT_SPACING_PX)
}

// Rough on-screen width of a marker label ("▶ 0:31.80") — only used to decide whether two
// labels would collide, not for exact pixel layout.
const ESTIMATED_LABEL_WIDTH_PX = 62
// Extra vertical offset applied to a label (and its dot row, directly under it) once it's
// been pushed into a lower stack row to avoid colliding with a label beside it.
const LABEL_ROW_HEIGHT_PX = 13

/** Greedily assigns each marker group a stack row (0, 1, 2…), same idea as
 * assignEventStackRows for overlapping TimelinePane bars: two markers close together in
 * time would otherwise render their labels on top of each other (both anchored to the
 * same fixed row) — this pushes the later one down a row instead whenever its estimated
 * label width would overlap the previous one still occupying that row. */
function assignLabelRows(xPositions: number[]): number[] {
  const order = xPositions.map((_, index) => index).sort((a, b) => xPositions[a] - xPositions[b])
  const rows = new Array<number>(xPositions.length).fill(0)
  const rowRightEdges: number[] = []
  for (const index of order) {
    const x = xPositions[index]
    let row = 0
    while (row < rowRightEdges.length && rowRightEdges[row] > x - ESTIMATED_LABEL_WIDTH_PX / 2) row += 1
    rows[index] = row
    rowRightEdges[row] = x + ESTIMATED_LABEL_WIDTH_PX / 2
  }
  return rows
}

/** The local time window a mini-timeline fits itself to: tightly bounding every given time
 * (source event boundaries, the resolved span) plus a little padding. Exported so
 * DiffResolverPane can compute the *same* window for an event that isn't the currently
 * mounted one yet — e.g. to seek the shared playhead to a just-navigated-to event's own
 * timeline-segment start, not its raw event start. */
export function computeTimelineWindow(times: number[]): { windowStart: number; windowEnd: number } {
  const rawStart = Math.min(...times)
  const rawEnd = Math.max(...times)
  const span = Math.max(MIN_WINDOW_SPAN_S, rawEnd - rawStart)
  const padding = span * WINDOW_PADDING_FRACTION
  return { windowStart: Math.max(0, rawStart - padding), windowEnd: rawEnd + padding }
}

function groupMarkers(markers: Marker[]): MarkerGroup[] {
  const groups = new Map<string, MarkerGroup>()
  for (const marker of markers) {
    const key = `${marker.kind}:${marker.time}`
    const group = groups.get(key)
    if (group) group.sources.push({ color: marker.color, sourceFileName: marker.sourceFileName })
    else groups.set(key, { time: marker.time, kind: marker.kind, sources: [{ color: marker.color, sourceFileName: marker.sourceFileName }] })
  }
  return [...groups.values()]
}

/** Measures an element's width and keeps it live via ResizeObserver — same pattern as
 * TimelinePane's own useElementWidth, duplicated locally since this widget's sizing needs
 * (a single local time window, not the whole video's duration) aren't shared with it. Used
 * here for the scrollable *viewport*, not the (now wider-than-it, at any zoom > 1%) content
 * track itself. */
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

/**
 * A per-event mini-timeline for Diff Resolver: every participant's own start/end markers,
 * colored by source (see resolverColors.ts) and labeled with their own time, plus the
 * event's *resolved* span as a bar whose edges can only be dragged onto a marker of the
 * matching kind — the left edge snaps to a start marker, the right edge to an end marker,
 * each clamped against the other edge so start never crosses end. Not a reuse of
 * TimelinePane (different semantics entirely: one fixed event, snap-only resize, no
 * lanes/stacking), but its zoom (content wider than viewport, ctrl+wheel, zoom-around-
 * cursor), ruler-scrub, and edge-drag mechanics (pointer capture, nearest-candidate pick)
 * follow the same shape.
 */
export function DiffEventTimeline({ opinions, resolvedStart, resolvedEnd, onResolvedSpanChange }: DiffEventTimelineProps) {
  const [viewportRefCallback, viewportWidth, viewportRef] = useElementWidth<HTMLDivElement>()
  const trackRef = useRef<HTMLDivElement | null>(null)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const isPlaying = usePlaybackStore((state) => state.isPlaying)
  const controller = usePlaybackStore((state) => state.controller)

  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(zoom)
  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  const colorByKey = useMemo(() => buildSourceColorMap(opinions), [opinions])

  // One start + one end marker per unique source — a source's diffOpinions.sourceEvent is
  // identical across every reason it contributed an opinion to (see computeDiff.ts), so
  // de-duplicating by source (not by opinion) avoids drawing the same marker twice for a
  // source that disagreed on more than one reason.
  const markers = useMemo<Marker[]>(() => {
    const seenSourceKeys = new Set<string>()
    const result: Marker[] = []
    for (const opinion of opinions) {
      if (!opinion.sourceEvent) continue
      const key = sourceKey(opinion)
      if (seenSourceKeys.has(key)) continue
      seenSourceKeys.add(key)
      const color = colorByKey.get(key) ?? '#888'
      result.push({ time: opinion.sourceEvent.start, kind: 'start', color, sourceFileName: opinion.sourceFileName })
      result.push({ time: opinion.sourceEvent.end, kind: 'end', color, sourceFileName: opinion.sourceFileName })
    }
    return result
  }, [opinions, colorByKey])

  const markerGroups = useMemo(() => groupMarkers(markers), [markers])

  // Derived purely from the source markers, never from resolvedStart/resolvedEnd — the
  // resolved span can only ever be dragged/clicked onto an existing marker (see
  // snapTo/handleMarkerClick) and starts out at the base event's own span, which is itself
  // always one of the markers (the 'base' source's own start/end — see computeDiff.ts's
  // makeDiffEvent), so it's always within the markers' own range by construction and never
  // needs to independently widen the window. Keeping it out of this computation also means
  // the window can never balloon into a nonsensical span if these two pieces of state are
  // ever momentarily out of step with each other for one render (e.g. across a Commit that
  // both resolves the current event and navigates to the next one in the same tick).
  const { windowStart, windowEnd } = useMemo(() => computeTimelineWindow(markers.map((marker) => marker.time)), [markers])

  const windowSpan = windowEnd - windowStart
  // zoom 1 = the content exactly fills the viewport (today's un-zoomable behavior); above
  // that, content is wider than the viewport and the viewport's own horizontal scrollbar
  // (overflow-x: auto) takes over panning.
  const contentWidth = viewportWidth * zoom
  const pixelsPerSecond = windowSpan > 0 ? contentWidth / windowSpan : 0
  const xFor = (time: number) => (time - windowStart) * pixelsPerSecond

  const gridTicks = useMemo(() => {
    const ticks: number[] = []
    for (let i = 0; i <= GRID_DIVISIONS; i += 1) ticks.push(windowStart + (windowSpan * i) / GRID_DIVISIONS)
    return ticks
  }, [windowStart, windowSpan])

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const element = trackRef.current
      if (!element || windowSpan <= 0) return windowStart
      const rect = element.getBoundingClientRect()
      const ratio = (clientX - rect.left) / rect.width
      return windowStart + Math.min(Math.max(ratio, 0), 1) * windowSpan
    },
    [windowSpan, windowStart],
  )

  // Zooms to an explicit level around a fixed screen position (the cursor, or the
  // viewport's own centre for the toolbar buttons) so the content under it doesn't jump —
  // same approach as TimelinePane's own applyZoom.
  const applyZoom = useCallback(
    (nextZoomRaw: number, clientX: number) => {
      const nextZoom = clampZoom(nextZoomRaw)
      const viewportEl = viewportRef.current
      if (!viewportEl || windowSpan <= 0 || viewportWidth <= 0) {
        setZoom(nextZoom)
        return
      }

      const rect = viewportEl.getBoundingClientRect()
      const pointerX = clientX - rect.left
      const oldContentWidth = viewportWidth * zoomRef.current
      const timeAtPointer = oldContentWidth > 0 ? windowStart + ((viewportEl.scrollLeft + pointerX) / oldContentWidth) * windowSpan : 0

      setZoom(nextZoom)
      requestAnimationFrame(() => {
        const newContentWidth = viewportWidth * nextZoom
        viewportEl.scrollLeft = Math.max(0, ((timeAtPointer - windowStart) / windowSpan) * newContentWidth - pointerX)
      })
    },
    [viewportRef, viewportWidth, windowSpan, windowStart],
  )

  const handleZoomIn = () => {
    const rect = viewportRef.current?.getBoundingClientRect()
    applyZoom(zoom + ZOOM_BUTTON_STEP, rect ? rect.left + rect.width / 2 : 0)
  }
  const handleZoomOut = () => {
    const rect = viewportRef.current?.getBoundingClientRect()
    applyZoom(zoom - ZOOM_BUTTON_STEP, rect ? rect.left + rect.width / 2 : 0)
  }
  const handleZoomReset = () => setZoom(1)

  // Two-finger trackpad pinch surfaces as a ctrl-modified wheel event. Non-passive so we
  // can preventDefault and stop the page from zooming — same as TimelinePane's own handler.
  useEffect(() => {
    const viewportEl = viewportRef.current
    if (!viewportEl) return

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      applyZoom(zoomRef.current * Math.exp(-event.deltaY * 0.01), event.clientX)
    }

    viewportEl.addEventListener('wheel', handleWheel, { passive: false })
    return () => viewportEl.removeEventListener('wheel', handleWheel)
  }, [viewportRef, applyZoom])

  // Ruler scrub — click/drag anywhere on the track (that isn't a handle, which stops
  // propagation) seeks the shared playhead, same as TimelinePane's own ruler.
  const isScrubbingRef = useRef(false)
  const handleTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!controller) return
    isScrubbingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    controller.seek(timeFromClientX(event.clientX))
  }
  const handleTrackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRef.current || !controller) return
    controller.seek(timeFromClientX(event.clientX))
  }
  const handleTrackPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    isScrubbingRef.current = false
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  // Edge drag — snaps to whichever matching-kind marker is nearest the pointer, restricted
  // to ones that would keep start before end; if every candidate of that kind would
  // violate that order (e.g. dragging the start edge past every start marker below the
  // current end), falls back to the nearest one regardless rather than refusing to move at
  // all — resizeEventEdge elsewhere in this app makes the same "always land somewhere
  // valid" choice.
  const snapTo = useCallback(
    (edge: 'start' | 'end', clientX: number) => {
      const pointerTime = timeFromClientX(clientX)
      const candidates = markers.filter((marker) => marker.kind === edge)
      if (candidates.length === 0) return
      const bound = edge === 'start' ? resolvedEnd : resolvedStart
      const inBounds = candidates.filter((marker) => (edge === 'start' ? marker.time < bound : marker.time > bound))
      const pool = inBounds.length > 0 ? inBounds : candidates
      const nearest = pool.reduce((best, marker) =>
        Math.abs(marker.time - pointerTime) < Math.abs(best.time - pointerTime) ? marker : best,
      )
      if (edge === 'start') onResolvedSpanChange(Math.min(nearest.time, resolvedEnd), resolvedEnd)
      else onResolvedSpanChange(resolvedStart, Math.max(nearest.time, resolvedStart))
    },
    [markers, resolvedStart, resolvedEnd, timeFromClientX, onResolvedSpanChange],
  )

  // A quicker alternative to dragging: clicking a marker directly snaps that edge to it,
  // clamped against the other edge exactly like a drag-snap would.
  const handleMarkerClick = (group: MarkerGroup) => {
    if (group.kind === 'start') onResolvedSpanChange(Math.min(group.time, resolvedEnd), resolvedEnd)
    else onResolvedSpanChange(resolvedStart, Math.max(group.time, resolvedStart))
  }
  // Markers sit visually on top of the track/ruler — without this, pressing one would also
  // start a ruler-scrub (the pointerdown bubbling up to the track) at the same time as the
  // click resolves the edge, seeking the playhead somewhere unintended.
  const handleMarkerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => event.stopPropagation()

  const handleHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const handleHandlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const allMarkerTimes = useMemo(() => [...new Set(markers.map((marker) => marker.time))].sort((a, b) => a - b), [markers])

  // The latest candidate end, not whichever one happens to be currently resolved — so
  // playing through previews every source's full candidate range, even the ones later
  // than the resolved choice, rather than stopping early at it.
  const lastEndMarkerTime = useMemo(() => {
    const endTimes = markers.filter((marker) => marker.kind === 'end').map((marker) => marker.time)
    return endTimes.length > 0 ? Math.max(...endTimes) : resolvedEnd
  }, [markers, resolvedEnd])

  const handleSkipToPreviousMarker = () => {
    if (!controller) return
    const previous = [...allMarkerTimes].reverse().find((time) => time < currentTime - 1e-6)
    if (previous !== undefined) controller.seek(previous)
  }
  const handleSkipToNextMarker = () => {
    if (!controller) return
    const next = allMarkerTimes.find((time) => time > currentTime + 1e-6)
    if (next !== undefined) controller.seek(next)
  }

  // Pressing play while the playhead is off-screen (scrubbed elsewhere in another pane)
  // would otherwise start playback somewhere the user can't see on this widget at all —
  // jump back into view (and scroll the viewport back to the start) first. Play itself
  // always toggles (so the button still pauses normally once playing).
  const handleTogglePlay = () => {
    if (!controller) return
    if (!isPlaying && (currentTime < windowStart || currentTime > windowEnd)) {
      controller.seek(windowStart)
      if (viewportRef.current) viewportRef.current.scrollLeft = 0
    }
    controller.togglePlay()
  }

  // Auto-pauses the instant playback reaches the *last* end marker (every source's latest
  // candidate end, not just the currently resolved one) — so playing through previews the
  // full range of disagreement in one pass instead of stopping as soon as it passes
  // whichever end happens to be resolved right now.
  useEffect(() => {
    if (isPlaying && currentTime >= lastEndMarkerTime) controller?.pause()
  }, [isPlaying, currentTime, lastEndMarkerTime, controller])

  const playheadVisible = currentTime >= windowStart && currentTime <= windowEnd
  const barLeft = xFor(resolvedStart)
  const barWidth = Math.max(2, xFor(resolvedEnd) - barLeft)
  const trackWidthForAnchors = contentWidth
  const labelRows = assignLabelRows(markerGroups.map((group) => xFor(group.time)))

  return (
    <div className="diff-event-timeline">
      <div className="diff-event-timeline__transport">
        <button type="button" onClick={handleSkipToPreviousMarker} title="Previous marker" disabled={!controller}>
          |◂
        </button>
        <button type="button" onClick={() => controller?.stepFrame(-1)} title="Previous frame" disabled={!controller}>
          ◂
        </button>
        <button type="button" onClick={handleTogglePlay} title="Play / pause" disabled={!controller}>
          {isPlaying ? '⏸' : '▶'}
        </button>
        <button type="button" onClick={() => controller?.stepFrame(1)} title="Next frame" disabled={!controller}>
          ▸
        </button>
        <button type="button" onClick={handleSkipToNextMarker} title="Next marker" disabled={!controller}>
          ▸|
        </button>
        <div className="diff-event-timeline__zoom">
          <button type="button" onClick={handleZoomOut} title="Zoom out" disabled={zoom <= MIN_ZOOM}>
            −
          </button>
          <button type="button" onClick={handleZoomReset} title="Reset zoom">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={handleZoomIn} title="Zoom in" disabled={zoom >= MAX_ZOOM}>
            +
          </button>
        </div>
      </div>

      <div ref={viewportRefCallback} className="diff-event-timeline__viewport">
        <div
          ref={trackRef}
          className="diff-event-timeline__track"
          style={{ width: contentWidth }}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
        >
          {gridTicks.map((time, index) => {
            const x = xFor(time)
            return (
              <div key={index} className="diff-event-timeline__grid-line" style={{ left: x }}>
                <span className={`diff-event-timeline__grid-label ${labelAnchorClass(labelAnchorFor(x, trackWidthForAnchors))}`}>
                  {formatTick(time)}
                </span>
              </div>
            )
          })}

          {/* Clicking any part of a marker (line, label, or one of its dots) snaps that edge
              to it directly — a quicker alternative to dragging. onPointerDown stops
              propagation so pressing a marker doesn't also start a ruler-scrub underneath
              it (see handleMarkerPointerDown). */}
          {markerGroups.map((group, index) => (
            <div
              key={`line-${index}`}
              className={`diff-event-timeline__marker-line diff-event-timeline__marker-line--${group.kind}`}
              style={{ left: xFor(group.time) }}
              title={`${group.sources.map((source) => source.sourceFileName).join(', ')} ${group.kind}: ${formatTick(group.time)}`}
              onPointerDown={handleMarkerPointerDown}
              onClick={() => handleMarkerClick(group)}
            />
          ))}
          {markerGroups.map((group, index) => {
            const x = xFor(group.time)
            const rowOffset = labelRows[index] * LABEL_ROW_HEIGHT_PX
            return (
              <div
                key={`label-${index}`}
                className={`diff-event-timeline__marker-label ${labelAnchorClass(labelAnchorFor(x, trackWidthForAnchors))}`}
                style={{ left: x, marginTop: rowOffset }}
                title={`${group.sources.map((source) => source.sourceFileName).join(', ')} ${group.kind}: ${formatTick(group.time)}`}
                onPointerDown={handleMarkerPointerDown}
                onClick={() => handleMarkerClick(group)}
              >
                {/* A right-pointing glyph for a start marker, left-pointing for an end marker —
                    both "point into" the span they bound, so the glyph itself hints at which
                    side of the marker the event lies on. */}
                {group.kind === 'start' ? '▶' : '◀'} {formatTick(group.time)}
              </div>
            )
          })}
          {/* The dot — not the line or label text — is what's colored by source, so the
              line/label stay legible (plain white) regardless of how dark or light a
              source's own hue happens to be. Always directly under its own label (never
              split top/bottom by kind, and shifted down the same extra row as it when two
              labels land close enough in time to collide — see assignLabelRows), x-anchored
              exactly the same way as that label so the row lines up under it instead of
              drifting independently near the track's edges. Several sources sharing the
              exact same (kind, time) each get their own dot, laid out as a row instead of
              stacking invisibly on top of one another. */}
          {markerGroups.flatMap((group, groupIndex) => {
            const x = xFor(group.time)
            const anchor = labelAnchorFor(x, trackWidthForAnchors)
            const offsets = dotOffsets(group.sources.length, anchor)
            const rowOffset = labelRows[groupIndex] * LABEL_ROW_HEIGHT_PX
            return group.sources.map((source, sourceIndex) => (
              <div
                key={`dot-${groupIndex}-${sourceIndex}`}
                className="diff-event-timeline__marker-dot"
                style={{ left: x + offsets[sourceIndex], marginTop: rowOffset, background: source.color }}
                title={`${source.sourceFileName} ${group.kind}: ${formatTick(group.time)}`}
                onPointerDown={handleMarkerPointerDown}
                onClick={() => handleMarkerClick(group)}
              />
            ))
          })}

          <div className="diff-event-timeline__bar" style={{ left: barLeft, width: barWidth }}>
            <div
              className="diff-event-timeline__handle diff-event-timeline__handle--start"
              onPointerDown={handleHandlePointerDown}
              onPointerMove={(event) => snapTo('start', event.clientX)}
              onPointerUp={handleHandlePointerUp}
            />
            <div
              className="diff-event-timeline__handle diff-event-timeline__handle--end"
              onPointerDown={handleHandlePointerDown}
              onPointerMove={(event) => snapTo('end', event.clientX)}
              onPointerUp={handleHandlePointerUp}
            />
          </div>

          {playheadVisible && <div className="diff-event-timeline__playhead" style={{ left: xFor(currentTime) }} />}
        </div>
      </div>

      <div className="diff-event-timeline__hint">
        Drag the blue bar's left edge onto a <strong>start</strong> marker and its right edge onto an <strong>end</strong> marker or
        click start/end markers to resolve the duration. Scroll with ctrl/⌘ or use the zoom controls to zoom in.
      </div>
    </div>
  )
}
