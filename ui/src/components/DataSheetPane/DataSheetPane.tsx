import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, UIEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { AnnotationFrame } from '../../store/timelineStore'
import { findFrameIndexAtTime } from '../../store/timelineSelectors'
import { useFocusEventDetails } from '../../hooks/useFocusEventDetails'
import { parseAnnotationCsv } from '../TimelinePane/annotationCsv'
import { analysisClassColor, buildAnalysisClassColorMap, stateColor } from '../TimelinePane/eventColors'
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

interface CellProps {
  label: string | null
  color: string
  flagged: boolean
  onClick?: () => void
}

function Cell({ label, color, flagged, onClick }: CellProps) {
  return (
    <div className={onClick ? 'data-sheet__cell data-sheet__cell--clickable' : 'data-sheet__cell'} onClick={onClick}>
      {label !== null && (
        <>
          <span className={flagged ? 'data-sheet__chip data-sheet__chip--flagged' : 'data-sheet__chip'} style={{ background: color }} />
          <span className="data-sheet__cell-label">{label}</span>
        </>
      )}
    </div>
  )
}

export function DataSheetPane() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [scrollRefCallback, containerHeight] = useElementHeight<HTMLDivElement>()
  const scrollElementRef = useRef<HTMLDivElement | null>(null)
  const isProgrammaticScroll = useRef(false)

  const [scrollTop, setScrollTop] = useState(0)
  const [autoScroll, setAutoScroll] = useState(true)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const behaviourEvents = useTimelineStore((state) => state.behaviourEvents)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)
  const focusEventDetails = useFocusEventDetails()

  const analysisClassColors = useMemo(() => buildAnalysisClassColorMap(behaviourEvents), [behaviourEvents])
  const currentIndex = useMemo(() => findFrameIndexAtTime(frames, currentTime), [frames, currentTime])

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

  // Keeps the current row centered while auto-scroll is on. Setting
  // scrollTop here would otherwise be indistinguishable from the user
  // scrolling by hand, which is exactly what should turn auto-scroll off —
  // the isProgrammaticScroll flag (cleared next frame, once the resulting
  // native 'scroll' event has already fired) tells handleScroll to ignore it.
  useEffect(() => {
    if (!autoScroll) return
    const element = scrollElementRef.current
    if (!element || currentIndex < 0 || containerHeight === 0) return

    const target = currentIndex * ROW_HEIGHT - containerHeight / 2 + ROW_HEIGHT / 2
    const maxScrollTop = Math.max(0, frames.length * ROW_HEIGHT - containerHeight)
    const clamped = Math.min(Math.max(0, target), maxScrollTop)

    if (Math.abs(element.scrollTop - clamped) < 1) return
    isProgrammaticScroll.current = true
    element.scrollTop = clamped
    requestAnimationFrame(() => {
      isProgrammaticScroll.current = false
    })
  }, [autoScroll, currentIndex, containerHeight, frames.length])

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop)
    if (isProgrammaticScroll.current) return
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

  const handleRowClick = (frame: AnnotationFrame, lane?: 'tracking' | 'behaviour') => {
    controller?.seek(frame.timeS)
    if (lane) focusEventDetails(lane)
  }

  const totalHeight = frames.length * ROW_HEIGHT
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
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

          <div ref={setScrollElement} className="data-sheet-pane__scroll" onScroll={handleScroll}>
            <div style={{ height: startIndex * ROW_HEIGHT }} />
            {visibleFrames.map((frame, i) => {
              const index = startIndex + i
              return (
                <div
                  key={frame.frameIdx}
                  className={
                    index === currentIndex
                      ? 'data-sheet-pane__row data-sheet-pane__row--current'
                      : 'data-sheet-pane__row'
                  }
                  style={{ height: ROW_HEIGHT }}
                >
                  <div className="data-sheet__cell data-sheet__cell--time" onClick={() => handleRowClick(frame)}>
                    {formatTime(frame.timeS)}
                  </div>
                  <Cell
                    label={frame.behaviour}
                    color={analysisClassColor(analysisClassColors, frame.analysisClass)}
                    flagged={frame.unusable || frame.unclear}
                    onClick={frame.behaviour !== null ? () => handleRowClick(frame, 'behaviour') : undefined}
                  />
                  <Cell
                    label={frame.bbox !== null ? frame.state : null}
                    color={stateColor(frame.state)}
                    flagged={frame.unusable || frame.unclear}
                    onClick={frame.bbox !== null ? () => handleRowClick(frame, 'tracking') : undefined}
                  />
                </div>
              )
            })}
            <div style={{ height: Math.max(0, totalHeight - endIndex * ROW_HEIGHT) }} />
          </div>
        </div>
      )}
    </div>
  )
}
