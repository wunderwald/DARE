import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent, UIEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import { findFrameIndexAtTime, findRowRangeForEvent } from '../../store/timelineSelectors'
import { useFocusEventDetails } from '../../hooks/useFocusEventDetails'
import { parseAnnotationCsv } from '../TimelinePane/annotationCsv'
import { analysisClassColor, buildAnalysisClassColorMap, trackingColor } from '../TimelinePane/eventColors'
import { exportEventsJson, exportExtendedCsv } from '../../store/exportAnnotations'
import './DataSheetPane.css'

const ROW_HEIGHT = 24
// Extra rows rendered above/below the visible window so fast scrolling
// doesn't show blank space for a frame before the next render catches up.
const OVERSCAN = 6

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${secs}`
}

/** Measures a conditionally-rendered element's height, kept live via ResizeObserver.
 * A callback ref rather than useRef + a mount-only effect, since the tracked element
 * (the scroll body) only exists once a CSV is loaded. */
function useElementHeight<T extends HTMLElement>() {
  const observerRef = useRef<ResizeObserver | null>(null)
  const [height, setHeight] = useState(0)

  const refCallback = useCallback((element: T | null) => {
    observerRef.current?.disconnect()
    observerRef.current = null
    if (!element) return

    setHeight(element.clientHeight)
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    observer.observe(element)
    observerRef.current = observer
  }, [])

  return [refCallback, height] as const
}

interface EventBlock {
  id: string
  column: 'behaviour' | 'tracking'
  label: string
  color: string
  flagged: boolean
  tooltip: string
  startIndex: number
  endIndex: number
  onClick: () => void
}

interface BlockProps {
  block: EventBlock
  /** The actually-visible row range (no overscan padding) — used only to decide whether to
   * show the "continues beyond what's visible" arrows, not to decide what gets rendered. */
  viewportStartIndex: number
  viewportEndIndex: number
}

function Block({ block, viewportStartIndex, viewportEndIndex }: BlockProps) {
  const className = [
    'data-sheet__block',
    `data-sheet__block--${block.column}`,
    block.flagged && 'data-sheet__block--flagged',
  ]
    .filter(Boolean)
    .join(' ')

  const continuesAbove = block.startIndex < viewportStartIndex
  const continuesBelow = block.endIndex > viewportEndIndex

  return (
    <div
      className={className}
      style={{
        top: block.startIndex * ROW_HEIGHT,
        height: (block.endIndex - block.startIndex + 1) * ROW_HEIGHT,
        background: block.color,
      }}
      title={block.tooltip}
      onClick={block.onClick}
    >
      {/* Sticky rather than vertically centered in the block's own (possibly much taller
          than the viewport) box, so the label stays on screen no matter how far into a
          long event you've scrolled — it can only ever sit within this block's own bounds,
          so it still scrolls away normally once the block itself leaves view. */}
      <div className="data-sheet__block-label-wrap">
        {continuesAbove && <span className="data-sheet__block-continues">▲</span>}
        <span className="data-sheet__block-label">{block.label}</span>
      </div>
      {continuesBelow && <div className="data-sheet__block-continues data-sheet__block-continues--bottom">▼</div>}
    </div>
  )
}

export function DataSheetPane() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [scrollRefCallback, containerHeight] = useElementHeight<HTMLDivElement>()
  const scrollElementRef = useRef<HTMLDivElement | null>(null)

  const [scrollTop, setScrollTop] = useState(0)
  const [autoScroll, setAutoScroll] = useState(true)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const trackingEvents = useTimelineStore((state) => state.trackingEvents)
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)
  const focusEventDetails = useFocusEventDetails()

  const analysisClassColors = useMemo(() => buildAnalysisClassColorMap(behaviourEvents), [behaviourEvents])
  const currentIndex = useMemo(() => findFrameIndexAtTime(frames, currentTime), [frames, currentTime])

  // One block per event (not per frame) — found fresh from `frames` each time via
  // findRowRangeForEvent, so an edited event's block always reflects its current
  // boundary rather than relying on frameStart/frameEnd. There are only ever a
  // handful of events (tens to low hundreds), so unlike the frame rows below,
  // these don't need to be virtualized.
  const trackingBlocks = useMemo<EventBlock[]>(() => {
    const blocks: EventBlock[] = []
    for (const event of trackingEvents) {
      const range = findRowRangeForEvent(frames, event)
      if (!range) continue
      blocks.push({
        id: event.id,
        column: 'tracking',
        label: event.state,
        color: trackingColor(event.category),
        flagged: event.unusable || event.unclear,
        tooltip: `${event.state}  ${formatTime(event.start)}–${formatTime(event.end)}`,
        startIndex: range.startIndex,
        endIndex: range.endIndex,
        onClick: () => {
          controller?.seek(event.start)
          focusEventDetails('tracking')
        },
      })
    }
    return blocks
  }, [frames, trackingEvents, controller, focusEventDetails])

  const behaviourBlocks = useMemo<EventBlock[]>(() => {
    const blocks: EventBlock[] = []
    for (const event of behaviourEvents) {
      const range = findRowRangeForEvent(frames, event)
      if (!range) continue
      blocks.push({
        id: event.id,
        column: 'behaviour',
        label: event.behaviour,
        color: analysisClassColor(analysisClassColors, event.analysisClass),
        flagged: event.unusable || event.unclear,
        tooltip: `${event.behaviour}${event.analysisClass ? ` (${event.analysisClass})` : ''}  ${formatTime(event.start)}–${formatTime(event.end)}`,
        startIndex: range.startIndex,
        endIndex: range.endIndex,
        onClick: () => {
          controller?.seek(event.start)
          focusEventDetails('behaviour')
        },
      })
    }
    return blocks
  }, [frames, behaviourEvents, analysisClassColors, controller, focusEventDetails])

  // Combines the scroll-ref callback (for the height observer above) with
  // capturing the actual element, since the auto-scroll effect and the
  // scroll handler both need to read/set scrollTop imperatively.
  const setScrollElement = useCallback(
    (element: HTMLDivElement | null) => {
      scrollElementRef.current = element
      scrollRefCallback(element)
    },
    [scrollRefCallback],
  )

  // Keeps the current row centered while auto-scroll is on.
  useEffect(() => {
    if (!autoScroll) return
    const element = scrollElementRef.current
    if (!element || currentIndex < 0 || containerHeight === 0) return

    const target = currentIndex * ROW_HEIGHT - containerHeight / 2 + ROW_HEIGHT / 2
    const maxScrollTop = Math.max(0, frames.length * ROW_HEIGHT - containerHeight)
    const clamped = Math.min(Math.max(0, target), maxScrollTop)

    if (Math.abs(element.scrollTop - clamped) < 1) return
    element.scrollTop = clamped
  }, [autoScroll, currentIndex, containerHeight, frames.length])

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop)
  }

  // Deliberately not driven by the 'scroll' event itself: resizing the pane can make the
  // browser clamp an out-of-range scrollTop on its own (firing a native scroll event)
  // before the effect above even gets a chance to re-center for the new size, which was
  // previously mistaken for the user scrolling away and turned auto-scroll off. Wheel and
  // pointerdown (covers dragging the scrollbar thumb, and touch) are unambiguous signals
  // that the user is actually the one scrolling. Pointerdown also bubbles up from clicking
  // a row/block to seek, though — those aren't a scroll, so only count a pointerdown that
  // lands directly on the scroll container itself (the scrollbar isn't a separate element
  // from the DOM's perspective, so grabbing it does land there) rather than on a child.
  const handleWheelScrollIntent = () => {
    if (autoScroll) setAutoScroll(false)
  }

  const handlePointerDownScrollIntent = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (autoScroll) setAutoScroll(false)
  }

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

  const totalHeight = frames.length * ROW_HEIGHT
  // The true visible row range (no overscan padding) — only used to decide whether a
  // block's "continues beyond what's visible" arrows should show.
  const viewportStartIndex = Math.floor(scrollTop / ROW_HEIGHT)
  const viewportEndIndex = Math.ceil((scrollTop + containerHeight) / ROW_HEIGHT) - 1

  const startIndex = Math.max(0, viewportStartIndex - OVERSCAN)
  const visibleCount = Math.ceil(containerHeight / ROW_HEIGHT) + OVERSCAN * 2
  const endIndex = Math.min(frames.length, startIndex + visibleCount)
  const visibleFrames = frames.slice(startIndex, endIndex)

  return (
    <div className="data-sheet-pane">
      <div className="data-sheet-pane__toolbar">
        <button type="button" onClick={handlePickCsv}>
          Open CSV…
        </button>
        <span className="data-sheet-pane__filename">{csvFileName ?? 'No events loaded'}</span>
        <input ref={fileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleCsvChange} />
        <label className="data-sheet-pane__auto-scroll">
          <input type="checkbox" checked={autoScroll} onChange={(event) => setAutoScroll(event.target.checked)} />
          Auto-scroll
        </label>
      </div>

      <div className="data-sheet-pane__export">
        <span>Export:</span>
        <button type="button" disabled={frames.length === 0} onClick={exportExtendedCsv}>
          Extended CSV
        </button>
        <button type="button" disabled={frames.length === 0} onClick={exportEventsJson}>
          JSON Events
        </button>
      </div>

      {frames.length === 0 ? (
        <div className="data-sheet-pane__placeholder">Open a CSV to see the data sheet</div>
      ) : (
        <div className="data-sheet-pane__table">
          <div className="data-sheet-pane__row data-sheet-pane__row--header">
            <div className="data-sheet__cell data-sheet__cell--time">Time</div>
            <div className="data-sheet__cell">Behaviour</div>
            <div className="data-sheet__cell">Tracking</div>
          </div>

          <div
            ref={setScrollElement}
            className="data-sheet-pane__scroll"
            onScroll={handleScroll}
            onWheel={handleWheelScrollIntent}
            onPointerDown={handlePointerDownScrollIntent}
          >
            <div className="data-sheet-pane__content" style={{ height: totalHeight }}>
              {visibleFrames.map((frame, i) => {
                const index = startIndex + i
                return (
                  <div
                    key={frame.frameIdx}
                    className={
                      index === currentIndex
                        ? 'data-sheet__cell data-sheet__cell--time data-sheet-pane__time-row data-sheet-pane__time-row--current'
                        : 'data-sheet__cell data-sheet__cell--time data-sheet-pane__time-row'
                    }
                    style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                    onClick={() => controller?.seek(frame.timeS)}
                  >
                    {formatTime(frame.timeS)}
                  </div>
                )
              })}

              {behaviourBlocks.map((block) => (
                <Block
                  key={block.id}
                  block={block}
                  viewportStartIndex={viewportStartIndex}
                  viewportEndIndex={viewportEndIndex}
                />
              ))}
              {trackingBlocks.map((block) => (
                <Block
                  key={block.id}
                  block={block}
                  viewportStartIndex={viewportStartIndex}
                  viewportEndIndex={viewportEndIndex}
                />
              ))}

              {currentIndex >= 0 && (
                <div
                  className="data-sheet-pane__playhead"
                  style={{ top: currentIndex * ROW_HEIGHT + ROW_HEIGHT / 2 }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
