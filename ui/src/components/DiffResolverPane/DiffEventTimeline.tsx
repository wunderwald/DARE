import { useCallback, useMemo, useRef, useState } from 'react'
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

interface DiffEventTimelineProps {
  opinions: DiffOpinion[]
  resolvedStart: number
  resolvedEnd: number
  onResolvedSpanChange: (start: number, end: number) => void
}

// How much local breathing room surrounds the tightest window containing every marker and
// the resolved span — purely cosmetic, so edge markers/handles aren't flush against the
// pane's own border.
const WINDOW_PADDING_FRACTION = 0.08
// Floor for the local window's span — avoids a degenerate zero-width window (and so
// division by zero in pixelsPerSecond) for a point event with no other distinguishing
// candidates.
const MIN_WINDOW_SPAN_S = 1

function formatTick(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${secs}`
}

/** Measures the track element's width and keeps it live via ResizeObserver — same pattern
 * as TimelinePane's own useElementWidth, duplicated locally since this widget's sizing
 * needs (a single local time window, not the whole video's duration) aren't shared with it. */
function useTrackWidth() {
  const elementRef = useRef<HTMLDivElement | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)
  const [width, setWidth] = useState(0)

  const refCallback = useCallback((element: HTMLDivElement | null) => {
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
 * colored by source (see resolverColors.ts), plus the event's *resolved* span as a bar
 * whose edges can only be dragged onto a marker of the matching kind — the left edge snaps
 * to a start marker, the right edge to an end marker, each clamped against the other edge
 * so start never crosses end. Not a reuse of TimelinePane (different semantics entirely:
 * one fixed event, snap-only resize, no lanes/zoom/stacking), but its ruler-scrub and
 * edge-drag mechanics (pointer capture, nearest-candidate pick) follow the same shape.
 */
export function DiffEventTimeline({ opinions, resolvedStart, resolvedEnd, onResolvedSpanChange }: DiffEventTimelineProps) {
  const [trackRefCallback, trackWidth, trackRef] = useTrackWidth()
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)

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

  const { windowStart, windowEnd } = useMemo(() => {
    const times = [...markers.map((marker) => marker.time), resolvedStart, resolvedEnd]
    const rawStart = Math.min(...times)
    const rawEnd = Math.max(...times)
    const span = Math.max(MIN_WINDOW_SPAN_S, rawEnd - rawStart)
    const padding = span * WINDOW_PADDING_FRACTION
    return { windowStart: Math.max(0, rawStart - padding), windowEnd: rawEnd + padding }
  }, [markers, resolvedStart, resolvedEnd])

  const windowSpan = windowEnd - windowStart
  const pixelsPerSecond = windowSpan > 0 ? trackWidth / windowSpan : 0
  const xFor = (time: number) => (time - windowStart) * pixelsPerSecond

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const element = trackRef.current
      if (!element || windowSpan <= 0) return windowStart
      const rect = element.getBoundingClientRect()
      const ratio = (clientX - rect.left) / rect.width
      return windowStart + Math.min(Math.max(ratio, 0), 1) * windowSpan
    },
    [trackRef, windowSpan, windowStart],
  )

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

  const handleHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const handleHandlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const allMarkerTimes = useMemo(() => [...new Set(markers.map((marker) => marker.time))].sort((a, b) => a - b), [markers])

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

  const playheadVisible = currentTime >= windowStart && currentTime <= windowEnd
  const barLeft = xFor(resolvedStart)
  const barWidth = Math.max(2, xFor(resolvedEnd) - barLeft)

  return (
    <div className="diff-event-timeline">
      <div className="diff-event-timeline__transport">
        <button type="button" onClick={handleSkipToPreviousMarker} title="Previous marker" disabled={!controller}>
          |◂
        </button>
        <button type="button" onClick={() => controller?.stepFrame(-1)} title="Previous frame" disabled={!controller}>
          ◂
        </button>
        <button type="button" onClick={() => controller?.togglePlay()} title="Play / pause" disabled={!controller}>
          ▶
        </button>
        <button type="button" onClick={() => controller?.stepFrame(1)} title="Next frame" disabled={!controller}>
          ▸
        </button>
        <button type="button" onClick={handleSkipToNextMarker} title="Next marker" disabled={!controller}>
          ▸|
        </button>
      </div>

      <div
        ref={trackRefCallback}
        className="diff-event-timeline__track"
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerUp}
      >
        <div className="diff-event-timeline__tick diff-event-timeline__tick--start-label" style={{ left: 0 }}>
          {formatTick(windowStart)}
        </div>
        <div className="diff-event-timeline__tick diff-event-timeline__tick--end-label" style={{ right: 0 }}>
          {formatTick(windowEnd)}
        </div>

        {markers.map((marker, index) => (
          <div
            key={index}
            className={`diff-event-timeline__marker diff-event-timeline__marker--${marker.kind}`}
            style={{ left: xFor(marker.time), borderColor: marker.color }}
            title={`${marker.sourceFileName} ${marker.kind}: ${formatTick(marker.time)}`}
          />
        ))}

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
  )
}
