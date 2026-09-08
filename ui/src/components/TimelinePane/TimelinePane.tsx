import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { PALETTE, useTimelineStore } from '../../store/timelineStore'
import type { TimelineCategory, TimelineEvent, TimelineEventType } from '../../store/timelineStore'
import { CategoryRow } from './CategoryRow'
import { parseTimelineCsv } from './csv'
import './TimelinePane.css'

function formatTick(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

function eventTooltip(categoryName: string, event: TimelineEvent): string {
  const range = event.end !== null ? `${formatTick(event.start)}–${formatTick(event.end)}` : formatTick(event.start)
  return `${categoryName}  ${range}`
}

function pickTickStep(duration: number): number {
  if (duration <= 60) return 5
  if (duration <= 300) return 15
  if (duration <= 900) return 30
  return 60
}

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    setWidth(element.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])

  return [ref, width] as const
}

export function TimelinePane() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [tracksRef, tracksWidth] = useElementWidth<HTMLDivElement>()
  const isScrubbing = useRef(false)

  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const categories = useTimelineStore((state) => state.categories)
  const events = useTimelineStore((state) => state.events)
  const loadFromCsv = useTimelineStore((state) => state.loadFromCsv)
  const addCategory = useTimelineStore((state) => state.addCategory)

  const maxEventEnd = useMemo(
    () => events.reduce((max, event) => Math.max(max, event.end ?? event.start), 0),
    [events],
  )
  // The timeline tracks the video's duration once one is loaded; before
  // that, fall back to the CSV's own extent so events can still be previewed.
  const duration = videoDuration > 0 ? videoDuration : maxEventEnd

  const handlePickCsv = () => fileInputRef.current?.click()

  const handleCsvChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const text = await file.text()
    const rows = parseTimelineCsv(text)

    const categoryOrder: string[] = []
    const categoryTypeByName = new Map<string, TimelineEventType>()
    for (const row of rows) {
      if (!categoryTypeByName.has(row.category)) {
        categoryOrder.push(row.category)
        categoryTypeByName.set(row.category, row.type)
      }
    }

    const idByName = new Map<string, string>()
    const parsedCategories: TimelineCategory[] = categoryOrder.map((name, index) => {
      const id = crypto.randomUUID()
      idByName.set(name, id)
      return {
        id,
        name,
        color: PALETTE[index % PALETTE.length],
        type: categoryTypeByName.get(name)!,
      }
    })

    const parsedEvents = rows.map((row) => ({
      id: crypto.randomUUID(),
      categoryId: idByName.get(row.category)!,
      start: row.start,
      end: row.end,
    }))

    loadFromCsv(file.name, parsedCategories, parsedEvents)
  }

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const element = tracksRef.current
      if (!element || duration <= 0) return 0
      const rect = element.getBoundingClientRect()
      const ratio = (clientX - rect.left) / rect.width
      return Math.min(Math.max(ratio, 0), 1) * duration
    },
    [duration, tracksRef],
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

  const ticks = useMemo(() => {
    if (duration <= 0) return []
    const step = pickTickStep(duration)
    const values: number[] = []
    for (let t = 0; t <= duration; t += step) values.push(t)
    return values
  }, [duration])

  const playheadLeft = duration > 0 ? (currentTime / duration) * tracksWidth : 0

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
        <button type="button" className="timeline-pane__add-category" onClick={addCategory}>
          + Category
        </button>
      </div>

      {duration > 0 ? (
        <div className="timeline-pane__body">
          <div className="timeline-pane__legend">
            <div className="timeline-pane__legend-spacer" />
            {categories.map((category) => (
              <CategoryRow key={category.id} category={category} />
            ))}
          </div>
          <div
            ref={tracksRef}
            className="timeline-pane__tracks"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <div className="timeline-pane__ruler">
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
            {categories.map((category) => (
              <div className="timeline-pane__track" key={category.id}>
                {events
                  .filter((event) => event.categoryId === category.id)
                  .map((event) =>
                    event.end !== null ? (
                      <div
                        key={event.id}
                        className="timeline-pane__bar"
                        title={eventTooltip(category.name, event)}
                        style={{
                          left: `${(event.start / duration) * 100}%`,
                          width: `${((event.end - event.start) / duration) * 100}%`,
                          background: category.color,
                        }}
                      />
                    ) : (
                      <div
                        key={event.id}
                        className="timeline-pane__marker"
                        title={eventTooltip(category.name, event)}
                        style={{
                          left: `${(event.start / duration) * 100}%`,
                          background: category.color,
                        }}
                      />
                    ),
                  )}
              </div>
            ))}
            <div className="timeline-pane__playhead" style={{ left: `${playheadLeft}px` }} />
          </div>
        </div>
      ) : (
        <div className="timeline-pane__placeholder">Open a video or a CSV to see the timeline</div>
      )}
    </div>
  )
}
