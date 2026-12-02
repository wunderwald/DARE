import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, UIEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent } from '../../store/timelineStore'
import type { EventLane } from '../../store/eventDetailsStore'
import { buildMasterFrames, findFrameIndexAtTime, findRowRangeForEvent } from '../../store/timelineSelectors'
import { useFocusEventDetails } from '../../hooks/useFocusEventDetails'
import { useDismissableMenu } from '../../hooks/useDismissableMenu'
import { FilterIcon } from '../icons/FilterIcon'
import { buildKeyColorMap, keyColor, laneHue } from '../TimelinePane/eventColors'
import { UNCERTAIN_EVENT_COLOR, laneUncertainEventIds } from '../../utils/uncertainty'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import { assignEventStackRows, stackDepthOf } from '../../utils/eventStacking'
import './DataSheetPane.css'

const ROW_HEIGHT = 24
// Extra rows rendered above/below the visible window so fast scrolling
// doesn't show blank space for a frame before the next render catches up.
const OVERSCAN = 6
// Enforced both while dragging a resize handle and when fitting columns to the pane on
// first load (see computeInitialColumnWidths) — keeps a column from shrinking to the
// point of being useless once there are more of them to fit. Same as the row height, so a
// column can never get narrower than a row is tall.
const MIN_COLUMN_WIDTH = ROW_HEIGHT

interface ColumnDef {
  /** `'time'`, or `${fileId}:${laneId}` / `${fileId}:tracking` — composite so two files'
   * same-named lanes (e.g. both have a `behaviour` lane) don't collide. */
  id: string
  label: string
  defaultWidth: number
  /** Per-column floor for both the initial fit-to-pane shrink and manual drag-resize —
   * usually MIN_COLUMN_WIDTH, but Time overrides it to its own full default width (see
   * below) so its formatted time text doesn't get clipped before the event columns give
   * up any of their own space. */
  minWidth: number
}

// Time's minWidth equals its defaultWidth rather than the generic MIN_COLUMN_WIDTH: unlike
// a behaviour/Tracking column (whose blocks are just a colored fill — fine to squeeze
// thin), Time renders actual digits that clip unreadably below their natural width, and it
// should keep "enough space" whenever the other columns can still absorb the shrinkage
// instead.
const TIME_COLUMN: ColumnDef = { id: 'time', label: 'Time', defaultWidth: 76, minWidth: 76 }
const BEHAVIOUR_LANE_DEFAULT_WIDTH = 160

// Fixed width for a collapsed group's header cell — unlike MIN_COLUMN_WIDTH (sized for
// data columns), this needs room for a filename + chevron.
const COLLAPSED_GROUP_WIDTH = 120

// A group of columns belonging to one loaded file, shown under a single collapsible
// super-header (like an Ableton group track) — 'time' is never part of a group, since it's
// shared across every file. One group per currently loaded file.
interface ColumnGroup {
  id: string
  label: string
  columnIds: string[]
}

// One entry per horizontally-visible slot in the header/content area, in left-to-right
// order — 'time', then each group's own columns (expanded) or a single collapsed-group
// stub (collapsed). columnOffsets/totalContentWidth fold over this instead of COLUMNS
// directly, so a collapsed group's columns simply don't take up any space.
interface LeafSlot {
  id: string
  width: number
  kind: 'column' | 'collapsed-group'
}

/**
 * Column widths for the first time the table becomes visible at a known pane width: the
 * defaults if they already fit, otherwise shrunk proportionally to exactly fill the pane —
 * but only down to each column's own minWidth (see COLUMNS). If the pane isn't even wide
 * enough to give every column its minimum, there's no sensible way to make everything fit,
 * so every column just gets its minimum and horizontal scrolling (see the CSS) takes over
 * instead.
 *
 * Shrinking happens in rounds rather than a single proportional pass: clamping one column
 * up to its minimum can push another, previously-fine column's share below its own minimum
 * too (its "fair share" of a smaller remaining pool is smaller) — each round clamps
 * whichever columns are newly below their minimum and shrinks the remaining pool
 * accordingly, stopping once a round clamps nothing. The final round hands the last column
 * whatever's left over from flooring the others, so the total always matches
 * containerWidth exactly.
 */
function computeInitialColumnWidths(containerWidth: number, columns: ColumnDef[]): Record<string, number> {
  const totalDefault = columns.reduce((sum, column) => sum + column.defaultWidth, 0)
  if (totalDefault <= containerWidth) {
    return Object.fromEntries(columns.map((column) => [column.id, column.defaultWidth]))
  }

  const totalMin = columns.reduce((sum, column) => sum + column.minWidth, 0)
  if (containerWidth < totalMin) {
    return Object.fromEntries(columns.map((column) => [column.id, column.minWidth]))
  }

  const widths = new Map(columns.map((column) => [column.id, column.defaultWidth]))
  const fixed = new Set<string>()
  let remainingWidth = containerWidth

  while (fixed.size < columns.length) {
    const flexible = columns.filter((column) => !fixed.has(column.id))
    const flexibleDefaultTotal = flexible.reduce((sum, column) => sum + column.defaultWidth, 0)

    let anyNewlyFixed = false
    for (const column of flexible) {
      const share = Math.floor(remainingWidth * (column.defaultWidth / flexibleDefaultTotal))
      if (share < column.minWidth) {
        widths.set(column.id, column.minWidth)
        fixed.add(column.id)
        remainingWidth -= column.minWidth
        anyNewlyFixed = true
      }
    }

    if (!anyNewlyFixed) {
      let distributed = 0
      flexible.forEach((column, index) => {
        const isLast = index === flexible.length - 1
        const width = isLast
          ? remainingWidth - distributed
          : Math.floor(remainingWidth * (column.defaultWidth / flexibleDefaultTotal))
        widths.set(column.id, width)
        distributed += width
      })
      break
    }
  }

  return Object.fromEntries(widths)
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${secs}`
}

/** Measures a conditionally-rendered element's size, kept live via ResizeObserver. A
 * callback ref rather than useRef + a mount-only effect, since the tracked element (the
 * scroll body) only exists once a CSV is loaded. Width is needed too now, not just height
 * — for fitting columns to the pane on first load (see computeInitialColumnWidths). */
function useElementSize<T extends HTMLElement>() {
  const observerRef = useRef<ResizeObserver | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  const refCallback = useCallback((element: T | null) => {
    observerRef.current?.disconnect()
    observerRef.current = null
    if (!element) return

    setSize({ width: element.clientWidth, height: element.clientHeight })
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    observerRef.current = observer
  }, [])

  return [refCallback, size] as const
}

interface EventBlock {
  id: string
  /** Which column (by composite id) this event belongs in — used to look up its left/width. */
  column: string
  /** Same-category rows in a Loopy file can genuinely overlap in time — subColumn is this
   * event's horizontal slot within its own column (0 unless it overlaps another event in
   * the same lane), subColumnCount how many slots the column is divided into for it, so
   * overlapping blocks render side by side instead of on top of each other. */
  subColumn: number
  subColumnCount: number
  label: string
  color: string
  flagged: boolean
  /** A merged event (Merge Events pane) — drawn with a double left edge. */
  merged: boolean
  tooltip: string
  startIndex: number
  endIndex: number
  onClick: () => void
}

interface BlockProps {
  block: EventBlock
  left: number
  width: number
  /** The actually-visible row range (no overscan padding) — used only to decide whether to
   * show the "continues beyond what's visible" arrows, not to decide what gets rendered. */
  viewportStartIndex: number
  viewportEndIndex: number
}

function Block({ block, left, width, viewportStartIndex, viewportEndIndex }: BlockProps) {
  const className = `data-sheet__block${block.flagged ? ' data-sheet__block--flagged' : ''}${block.merged ? ' data-sheet__block--merged' : ''}`

  const continuesAbove = block.startIndex < viewportStartIndex
  const continuesBelow = block.endIndex > viewportEndIndex

  return (
    <div
      className={className}
      style={{
        top: block.startIndex * ROW_HEIGHT,
        height: (block.endIndex - block.startIndex + 1) * ROW_HEIGHT,
        left,
        width,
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

interface TriStateCheckboxProps {
  checked: boolean
  indeterminate: boolean
  onChange: () => void
}

// A plain checkbox's "indeterminate" visual (the dash state used here for "some but not
// all of this group's columns are visible") isn't a prop — it's only ever settable
// imperatively on the DOM node, hence the ref + effect instead of just passing it down.
function TriStateCheckbox({ checked, indeterminate, onChange }: TriStateCheckboxProps) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return <input ref={ref} type="checkbox" checked={checked} onChange={onChange} />
}

export function DataSheetPane() {
  const [scrollRefCallback, containerSize] = useElementSize<HTMLDivElement>()
  const containerHeight = containerSize.height
  const scrollElementRef = useRef<HTMLDivElement | null>(null)
  // Which column-id set the pane was last fitted against (see the effect below) — null
  // means "never fitted yet", not "fitted against an empty set".
  const lastFitColumnsKeyRef = useRef<string | null>(null)
  // The header's own horizontal scroll is never user-driven (see the CSS: overflow is
  // hidden there) — it only ever moves because the body's onScroll below sets it, so
  // there's no feedback loop to guard against.
  const headerScrollRef = useRef<HTMLDivElement>(null)

  const [scrollTop, setScrollTop] = useState(0)
  const [autoScroll, setAutoScroll] = useState(true)
  // Seeded with only the one fixed column — every file/lane column is dynamic (unknown
  // until a file is loaded) — the effect below backfills/fits a width for each the first
  // time it shows up.
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => ({
    [TIME_COLUMN.id]: TIME_COLUMN.defaultWidth,
  }))
  const resizeStateRef = useRef<{ columnId: string; startX: number; startWidth: number } | null>(null)
  // Which individual columns are hidden — not which groups are "collapsed": a group with
  // zero visible columns renders as a folded stub (see leafSlots), so collapsing is just
  // the derived special case of hiding every column in a group at once. The filter popup
  // and the group header's own click both funnel through toggleGroupVisibility/
  // toggleColumnVisibility below, so there's one source of truth for visibility.
  const [hiddenColumnIds, setHiddenColumnIds] = useState<Set<string>>(() => new Set())
  const [filterMenuOpen, setFilterMenuOpen, filterMenuRef] = useDismissableMenu<HTMLDivElement>()

  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const controller = usePlaybackStore((state) => state.controller)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const fps = usePlaybackStore((state) => state.fps)
  const focusEventDetails = useFocusEventDetails()

  // The shared row/time axis once more than one file can be loaded at once — one row per
  // real video frame, independent of any file's own sampling. Every file's events are
  // positioned into this grid by time-lookup (see buildLaneBlocks below).
  const masterFrames = useMemo(() => buildMasterFrames(videoDuration, fps), [videoDuration, fps])
  const currentIndex = useMemo(() => findFrameIndexAtTime(masterFrames, currentTime), [masterFrames, currentTime])

  // One color map per (file, lane) pair, each with its own hue (laneHue) — lanes are
  // independent by construction (most visibly true for Loopy's per-category lanes, and now
  // also true of two different files' own lanes), so each gets its own hue rather than
  // competing over one shared band; within a lane, distinct keys vary by saturation instead
  // (see buildKeyColorMap). Keyed by the same composite column id used everywhere else here.
  const colorsByColumn = useMemo(() => {
    const colors = new Map<string, Map<string, string>>()
    for (const fileId of fileOrder) {
      const file = filesById[fileId]
      for (const [laneId, events] of Object.entries(file.behaviourLanes)) {
        const columnId = `${fileId}:${laneId}`
        colors.set(columnId, buildKeyColorMap(events.map((event) => event.key), laneHue(columnId)))
      }
      if (file.trackingEvents !== null) {
        const columnId = `${fileId}:tracking`
        colors.set(columnId, buildKeyColorMap(file.trackingEvents.map((event) => event.key), laneHue(columnId)))
      }
    }
    return colors
  }, [fileOrder, filesById])

  // One column per (file, lane) pair — however many behaviour lanes each loaded file
  // declares (one for plain CSV/Solomon Coder, one per category for Loopy), plus a tracking
  // column for any file that declared tracking data.
  const columns = useMemo<ColumnDef[]>(() => {
    const fileColumns: ColumnDef[] = []
    for (const fileId of fileOrder) {
      const file = filesById[fileId]
      for (const laneId of Object.keys(file.behaviourLanes)) {
        fileColumns.push({
          id: `${fileId}:${laneId}`,
          label: laneDisplayLabel(laneId),
          defaultWidth: BEHAVIOUR_LANE_DEFAULT_WIDTH,
          minWidth: MIN_COLUMN_WIDTH,
        })
      }
      if (file.trackingEvents !== null) {
        fileColumns.push({
          id: `${fileId}:tracking`,
          label: laneDisplayLabel('tracking'),
          defaultWidth: BEHAVIOUR_LANE_DEFAULT_WIDTH,
          minWidth: MIN_COLUMN_WIDTH,
        })
      }
    }
    return [TIME_COLUMN, ...fileColumns]
  }, [fileOrder, filesById])

  // One group per currently loaded file.
  const groups = useMemo<ColumnGroup[]>(
    () =>
      fileOrder.map((fileId) => {
        const file = filesById[fileId]
        return {
          id: fileId,
          label: file.csvFileName,
          columnIds: [
            ...Object.keys(file.behaviourLanes).map((laneId) => `${fileId}:${laneId}`),
            ...(file.trackingEvents !== null ? [`${fileId}:tracking`] : []),
          ],
        }
      }),
    [fileOrder, filesById],
  )

  // Toggles every column in a group at once (the group header's own click, and the
  // filter popup's per-group checkbox): if any of them are currently visible, hide them
  // all; if they're all already hidden, show them all.
  const toggleGroupVisibility = useCallback((group: ColumnGroup) => {
    setHiddenColumnIds((current) => {
      const next = new Set(current)
      const allHidden = group.columnIds.every((id) => next.has(id))
      for (const id of group.columnIds) {
        if (allHidden) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }, [])

  const toggleColumnVisibility = useCallback((columnId: string) => {
    setHiddenColumnIds((current) => {
      const next = new Set(current)
      if (next.has(columnId)) next.delete(columnId)
      else next.add(columnId)
      return next
    })
  }, [])

  // 'time' first, then each group's own visible columns, or — once every one of a
  // group's columns is hidden — a single collapsed-group stub (see LeafSlot) so the
  // group's header still has somewhere to show its label. Hiding never touches
  // columnWidths itself, only which slots show up here, so a re-shown column comes back
  // at whatever width it had before.
  const leafSlots = useMemo<LeafSlot[]>(() => {
    const slots: LeafSlot[] = [{ id: 'time', width: columnWidths.time, kind: 'column' }]
    for (const group of groups) {
      const visibleColumnIds = group.columnIds.filter((id) => !hiddenColumnIds.has(id))
      if (visibleColumnIds.length === 0) {
        slots.push({ id: group.id, width: COLLAPSED_GROUP_WIDTH, kind: 'collapsed-group' })
      } else {
        for (const columnId of visibleColumnIds) {
          slots.push({ id: columnId, width: columnWidths[columnId], kind: 'column' })
        }
      }
    }
    return slots
  }, [groups, hiddenColumnIds, columnWidths])

  // Each slot's left offset is the running sum of the widths before it — never a
  // percentage of available space, so columns don't get squeezed as more are added;
  // once they no longer all fit, the scroll container below just grows a scrollbar.
  const columnOffsets = useMemo(() => {
    const offsets: Record<string, number> = {}
    let cumulative = 0
    for (const slot of leafSlots) {
      offsets[slot.id] = cumulative
      cumulative += slot.width
    }
    return offsets
  }, [leafSlots])

  const totalContentWidth = useMemo(() => leafSlots.reduce((sum, slot) => sum + slot.width, 0), [leafSlots])

  // One block per event (not per frame) — found fresh from `masterFrames` each time via
  // findRowRangeForEvent, so an edited event's block always reflects its current boundary
  // rather than relying on frameStart/frameEnd. There are only ever a handful of events
  // (tens to low hundreds) per lane, so unlike the frame rows below, these don't need to be
  // virtualized. One builder for every (file, lane) pair now that an event's label/color
  // both come generically from its `key` rather than named fields.
  const buildLaneBlocks = useCallback(
    (fileId: string, lane: EventLane, events: GenericEvent[], columnId: string, uncertainIds: Set<string>): EventBlock[] => {
      const colors = colorsByColumn.get(columnId) ?? new Map<string, string>()
      // Same-category rows in a Loopy file can genuinely overlap in time — give each event
      // a horizontal slot within the column so overlapping blocks render side by side.
      const stackRows = assignEventStackRows(events)
      const subColumnCount = stackDepthOf(stackRows)
      const blocks: EventBlock[] = []
      for (const event of events) {
        const range = findRowRangeForEvent(masterFrames, event)
        if (!range) continue
        blocks.push({
          id: event.id,
          column: columnId,
          subColumn: stackRows[event.id] ?? 0,
          subColumnCount,
          label: event.key,
          // Uncertain events (see utils/uncertainty.ts) are red, same as in the Timeline.
          color: uncertainIds.has(event.id) ? UNCERTAIN_EVENT_COLOR : keyColor(colors, event.key),
          // A reviewer's own verdict, not the AI pipeline's own flags — those are now
          // ordinary dynamic categorical metadata with no special meaning to this generic
          // renderer.
          flagged: event.valid === false,
          tooltip: `${event.key}  ${formatTime(event.start)}–${formatTime(event.end)}${event.members ? `  · merged from ${event.members.length} events` : ''}${uncertainIds.has(event.id) ? '  · uncertain' : ''}`,
          merged: event.members !== undefined,
          startIndex: range.startIndex,
          endIndex: range.endIndex,
          onClick: () => {
            controller?.seek(event.start)
            focusEventDetails(fileId, lane)
          },
        })
      }
      return blocks
    },
    [masterFrames, colorsByColumn, controller, focusEventDetails],
  )

  const allBlocks = useMemo(() => {
    const blocks: EventBlock[] = []
    for (const fileId of fileOrder) {
      const file = filesById[fileId]
      for (const [laneId, events] of Object.entries(file.behaviourLanes)) {
        blocks.push(...buildLaneBlocks(fileId, laneId, events, `${fileId}:${laneId}`, laneUncertainEventIds(file, laneId, events)))
      }
      if (file.trackingEvents !== null) {
        blocks.push(...buildLaneBlocks(fileId, 'tracking', file.trackingEvents, `${fileId}:tracking`, new Set()))
      }
    }
    return blocks
  }, [fileOrder, filesById, buildLaneBlocks])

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

  // Fits columns to the pane whenever the set of columns actually changes (a file loads,
  // unloads, or its lane set otherwise changes) — so a newly-loaded file's columns (however
  // many a Loopy import declares) are always shrunk to fit the pane first, only overflowing
  // once they can't be shrunk below their own minWidth (see computeInitialColumnWidths).
  // Keyed on the column id set, not run on every render, so a bare pane resize afterward
  // doesn't re-fit and fight with the user's own manual column resizing. An effect (rather
  // than the render-time-adjustment pattern used elsewhere in this file) because this
  // genuinely synchronizes with an external system — the pane's measured DOM width — rather
  // than deriving from props/state already available during render.
  useEffect(() => {
    if (containerSize.width <= 0) return
    const columnsKey = columns.map((column) => column.id).join('|')
    if (lastFitColumnsKeyRef.current === columnsKey) return
    lastFitColumnsKeyRef.current = columnsKey
    setColumnWidths((widths) => ({ ...widths, ...computeInitialColumnWidths(containerSize.width, columns) }))
  }, [containerSize.width, columns])

  // Keeps the current row centered while auto-scroll is on.
  useEffect(() => {
    if (!autoScroll) return
    const element = scrollElementRef.current
    if (!element || currentIndex < 0 || containerHeight === 0) return

    const target = currentIndex * ROW_HEIGHT - containerHeight / 2 + ROW_HEIGHT / 2
    const maxScrollTop = Math.max(0, masterFrames.length * ROW_HEIGHT - containerHeight)
    const clamped = Math.min(Math.max(0, target), maxScrollTop)

    if (Math.abs(element.scrollTop - clamped) < 1) return
    element.scrollTop = clamped
  }, [autoScroll, currentIndex, containerHeight, masterFrames.length])

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop)
    // The header has no scrollbar of its own (see the CSS) — this is the only thing
    // that ever moves it horizontally, keeping it in lockstep with the body.
    if (headerScrollRef.current) headerScrollRef.current.scrollLeft = event.currentTarget.scrollLeft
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

  const handleResizePointerDown = (columnId: string, event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    resizeStateRef.current = { columnId, startX: event.clientX, startWidth: columnWidths[columnId] }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handleResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resize = resizeStateRef.current
    if (!resize) return
    const minWidth = columns.find((column) => column.id === resize.columnId)?.minWidth ?? MIN_COLUMN_WIDTH
    const newWidth = Math.max(minWidth, resize.startWidth + (event.clientX - resize.startX))
    setColumnWidths((widths) => ({ ...widths, [resize.columnId]: newWidth }))
  }

  const handleResizePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    resizeStateRef.current = null
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const totalHeight = masterFrames.length * ROW_HEIGHT
  // The true visible row range (no overscan padding) — only used to decide whether a
  // block's "continues beyond what's visible" arrows should show.
  const viewportStartIndex = Math.floor(scrollTop / ROW_HEIGHT)
  const viewportEndIndex = Math.ceil((scrollTop + containerHeight) / ROW_HEIGHT) - 1

  const startIndex = Math.max(0, viewportStartIndex - OVERSCAN)
  const visibleCount = Math.ceil(containerHeight / ROW_HEIGHT) + OVERSCAN * 2
  const endIndex = Math.min(masterFrames.length, startIndex + visibleCount)
  const visibleFrames = masterFrames.slice(startIndex, endIndex)

  return (
    <div className="data-sheet-pane">
      <div className="data-sheet-pane__toolbar">
        <div className="data-sheet-pane__filter" ref={filterMenuRef}>
          <button
            type="button"
            className="data-sheet-pane__filter-button"
            aria-expanded={filterMenuOpen}
            aria-label="Filter columns"
            title="Filter columns"
            onClick={() => setFilterMenuOpen((open) => !open)}
          >
            <FilterIcon />
          </button>
          {filterMenuOpen && (
            <div className="data-sheet-pane__filter-dropdown">
              {groups.map((group) => {
                const visibleColumnIds = group.columnIds.filter((id) => !hiddenColumnIds.has(id))
                const allVisible = visibleColumnIds.length === group.columnIds.length
                const noneVisible = visibleColumnIds.length === 0
                return (
                  <div key={group.id} className="data-sheet-pane__filter-group">
                    <label className="data-sheet-pane__filter-item data-sheet-pane__filter-item--group">
                      <TriStateCheckbox
                        checked={allVisible}
                        indeterminate={!allVisible && !noneVisible}
                        onChange={() => toggleGroupVisibility(group)}
                      />
                      {group.label}
                    </label>
                    {group.columnIds.map((columnId) => {
                      const column = columns.find((candidate) => candidate.id === columnId)
                      if (!column) return null
                      return (
                        <label key={columnId} className="data-sheet-pane__filter-item data-sheet-pane__filter-item--column">
                          <input
                            type="checkbox"
                            checked={!hiddenColumnIds.has(columnId)}
                            onChange={() => toggleColumnVisibility(columnId)}
                          />
                          {column.label}
                        </label>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <label className="data-sheet-pane__auto-scroll">
          <input type="checkbox" checked={autoScroll} onChange={(event) => setAutoScroll(event.target.checked)} />
          Auto-scroll
        </label>
      </div>

      {masterFrames.length === 0 ? (
        <div className="data-sheet-pane__placeholder">Open a video to see the data sheet</div>
      ) : (
        <div className="data-sheet-pane__table">
          <div ref={headerScrollRef} className="data-sheet-pane__header-scroll">
            <div className="data-sheet-pane__row data-sheet-pane__row--group-header" style={{ width: totalContentWidth }}>
              <div className="data-sheet__cell data-sheet-pane__group-row-spacer" style={{ width: columnWidths.time }} />
              {groups.map((group) => {
                const visibleColumnIds = group.columnIds.filter((id) => !hiddenColumnIds.has(id))
                const collapsed = visibleColumnIds.length === 0
                const width = collapsed
                  ? COLLAPSED_GROUP_WIDTH
                  : visibleColumnIds.reduce((sum, columnId) => sum + columnWidths[columnId], 0)
                return (
                  <div
                    key={group.id}
                    className="data-sheet__cell data-sheet-pane__group-cell"
                    style={{ width }}
                    onClick={() => toggleGroupVisibility(group)}
                  >
                    <span className="data-sheet-pane__group-chevron">{collapsed ? '▸' : '▾'}</span>
                    <span className="data-sheet-pane__group-label">{group.label}</span>
                  </div>
                )
              })}
            </div>
            <div className="data-sheet-pane__row data-sheet-pane__row--header" style={{ width: totalContentWidth }}>
              {leafSlots.map((slot) => {
                if (slot.kind === 'collapsed-group') {
                  return <div key={slot.id} className="data-sheet__cell data-sheet-pane__group-filler" style={{ width: slot.width }} />
                }
                const column = columns.find((candidate) => candidate.id === slot.id)
                if (!column) return null
                return (
                  <div
                    key={column.id}
                    className="data-sheet__cell data-sheet-pane__header-cell"
                    style={{ width: slot.width }}
                  >
                    {column.label}
                    <div
                      className="data-sheet-pane__resize-handle"
                      onPointerDown={(event) => handleResizePointerDown(column.id, event)}
                      onPointerMove={handleResizePointerMove}
                      onPointerUp={handleResizePointerUp}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          <div
            ref={setScrollElement}
            className="data-sheet-pane__scroll"
            onScroll={handleScroll}
            onWheel={handleWheelScrollIntent}
            onPointerDown={handlePointerDownScrollIntent}
          >
            <div className="data-sheet-pane__content" style={{ height: totalHeight, width: totalContentWidth }}>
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
                    style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT, left: columnOffsets.time, width: columnWidths.time }}
                    onClick={() => controller?.seek(frame.timeS)}
                  >
                    {formatTime(frame.timeS)}
                  </div>
                )
              })}

              {allBlocks.map((block) => {
                // Column belongs to a collapsed group — nothing to draw it against.
                if (columnOffsets[block.column] === undefined) return null
                const columnWidth = columnWidths[block.column] / block.subColumnCount
                return (
                  <Block
                    key={block.id}
                    block={block}
                    left={columnOffsets[block.column] + block.subColumn * columnWidth}
                    width={columnWidth}
                    viewportStartIndex={viewportStartIndex}
                    viewportEndIndex={viewportEndIndex}
                  />
                )
              })}

              {currentIndex >= 0 && (
                <div
                  className="data-sheet-pane__playhead"
                  style={{
                    top: currentIndex * ROW_HEIGHT + ROW_HEIGHT / 2,
                    left: columnOffsets.time + columnWidths.time,
                    width: totalContentWidth - (columnOffsets.time + columnWidths.time),
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
