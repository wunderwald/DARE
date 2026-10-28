import { useMemo, useState } from 'react'
import type { SVGProps } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent, LoadedFile } from '../../store/timelineStore'
import { findActiveEvent, findFrameIndexAtTime, frameDurationOf, frameWindow } from '../../store/timelineSelectors'
import { useEventDetailsStore } from '../../store/eventDetailsStore'
import type { EventLane } from '../../store/eventDetailsStore'
import type { DiffOpinion } from '../../types/annotation'
import { buildKeyColorMap, keyColor, laneHue } from '../TimelinePane/eventColors'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import type { PaneParams } from '../PaneTab/PaneTab'
import './EventDetailsPane.css'

const GRAPH_WINDOW_SIZE = 1000
const SPARKLINE_COLORS = ['#4f8fef', '#00b8d9', '#f2c744', '#d93025', '#1aa260']

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${secs}`
}

/** Reverse of formatTime: accepts "m:ss[.ss]" or plain seconds. Returns null if unparseable. */
function parseTime(raw: string): number | null {
  const value = raw.trim()
  if (value === '') return null

  if (!value.includes(':')) {
    const seconds = Number(value)
    return Number.isFinite(seconds) ? seconds : null
  }

  const [minutesRaw, secondsRaw] = value.split(':')
  const minutes = Number(minutesRaw)
  const seconds = Number(secondsRaw)
  return Number.isFinite(minutes) && Number.isFinite(seconds) ? minutes * 60 + seconds : null
}

function Badge({ label, tone = 'default' }: { label: string; tone?: 'default' | 'warning' }) {
  return <span className={`event-details__badge event-details__badge--${tone}`}>{label}</span>
}

function PenIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12.5 4.5l3 3L6 17l-3.5.5L3 14 12.5 4.5Z" />
      <path d="M10.5 6.5l3 3" />
    </svg>
  )
}

interface ValidationSectionProps {
  eventId: string
  valid: boolean | null
  note: string
  onSetValidation: (eventId: string, valid: boolean) => void
  onSetNote: (eventId: string, note: string) => void
}

function ValidationSection({ eventId, valid, note, onSetValidation, onSetNote }: ValidationSectionProps) {
  return (
    <div className="event-details__group">
      <div className="event-details__group-title">Validation</div>
      <div className="event-details__validation-buttons">
        <button
          type="button"
          className={
            valid === true
              ? 'event-details__validation-btn event-details__validation-btn--valid event-details__validation-btn--selected'
              : 'event-details__validation-btn event-details__validation-btn--valid'
          }
          onClick={() => onSetValidation(eventId, true)}
        >
          ✓ Valid
        </button>
        <button
          type="button"
          className={
            valid === false
              ? 'event-details__validation-btn event-details__validation-btn--invalid event-details__validation-btn--selected'
              : 'event-details__validation-btn event-details__validation-btn--invalid'
          }
          onClick={() => onSetValidation(eventId, false)}
        >
          ✗ Invalid
        </button>
      </div>
      <textarea
        className="event-details__validation-note"
        placeholder="Notes…"
        value={note}
        onChange={(event) => onSetNote(eventId, event.target.value)}
      />
    </div>
  )
}

interface SparklineProps {
  title: string
  values: (number | null)[]
  centerOffset: number
  color: string
}

/** Small self-contained line graph: no external plotting library needed for ~1000 points. */
function Sparkline({ title, values, centerOffset, color }: SparklineProps) {
  const width = 300
  const height = 56
  const n = values.length
  const currentValue = centerOffset >= 0 && centerOffset < n ? values[centerOffset] : null

  const { path, centerX, centerY } = useMemo(() => {
    if (n === 0) return { path: '', centerX: 0, centerY: 0 }
    const xStep = n > 1 ? width / (n - 1) : 0
    const yFor = (value: number) => height - value * height

    let d = ''
    values.forEach((value, i) => {
      if (value === null) return
      const x = i * xStep
      const y = yFor(value)
      d += d === '' || values[i - 1] === null ? `M ${x} ${y}` : ` L ${x} ${y}`
    })

    const cx = centerOffset * xStep
    const cy = currentValue !== null ? yFor(currentValue) : 0
    return { path: d, centerX: cx, centerY: cy }
  }, [values, centerOffset, n, currentValue])

  return (
    <div className="event-details__sparkline-block">
      <div className="event-details__sparkline-header">
        <span>{title}</span>
        <span className="event-details__sparkline-value">{currentValue !== null ? currentValue.toFixed(3) : '—'}</span>
      </div>
      {n > 0 ? (
        <svg
          className="event-details__sparkline"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          {centerOffset >= 0 && (
            <line x1={centerX} y1={0} x2={centerX} y2={height} className="event-details__sparkline-cursor" />
          )}
          {path && <path d={path} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
          {currentValue !== null && <circle cx={centerX} cy={centerY} r={3} fill={color} />}
        </svg>
      ) : (
        <div className="event-details__sparkline-empty">No data</div>
      )}
    </div>
  )
}

/** One component for both lanes now that an event's identifying label/color is its `key`
 * and its other fields are a dynamic categorical/numerical metadata set, rather than two
 * separate named-field layouts. Scoped to one specific loaded file (`fileId`) — two files
 * can have a same-named lane (e.g. both have `behaviour`), so `lane` alone was never enough
 * to resolve which file's data to show. Range editing (previously behaviour-only) is now
 * available for both lanes, since resizeEventEdge is generic across lanes in the store
 * already. */
function LaneDetails({ fileId, file, lane }: { fileId: string; file: LoadedFile; lane: EventLane }) {
  const setEventValidation = useTimelineStore((state) => state.setEventValidation)
  const setEventNote = useTimelineStore((state) => state.setEventNote)
  const resizeEventEdge = useTimelineStore((state) => state.resizeEventEdge)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const fps = usePlaybackStore((state) => state.fps)

  const events = lane === 'tracking' ? file.trackingEvents : (file.behaviourLanes[lane] ?? null)
  const frames = file.frames

  const currentIndex = useMemo(() => findFrameIndexAtTime(frames, currentTime), [frames, currentTime])
  const colors = useMemo(
    () => buildKeyColorMap((events ?? []).map((event) => event.key), laneHue(`${fileId}:${lane}`)),
    [events, fileId, lane],
  )
  // pointTolerance: a zero-duration event (e.g. a Loopy row with a blank Stop) is only
  // ever an exact floating-point equality match for currentTime otherwise — which real
  // playback time essentially never is, even right after clicking straight to it.
  const event = useMemo(
    () => findActiveEvent(events ?? [], currentTime, frameDurationOf(frames, fps)),
    [events, currentTime, frames, fps],
  )

  const [editingRange, setEditingRange] = useState(false)
  const [startInput, setStartInput] = useState('')
  const [endInput, setEndInput] = useState('')

  // Cancel any in-progress range edit as soon as the active event changes
  // underneath it (a different event, or none) — done during render (React's
  // documented pattern for resetting state when an input changes) so a
  // stale editor for the wrong event never flashes on screen.
  const [editingForEventId, setEditingForEventId] = useState<string | undefined>(undefined)
  if (editingForEventId !== event?.id) {
    setEditingForEventId(event?.id)
    if (editingRange) setEditingRange(false)
  }

  // All hooks must run before the early returns below, so the window/series
  // memos are computed unconditionally even though they're only used when
  // an event is active.
  const { frames: windowFrames, centerOffset } = useMemo(
    () => frameWindow(frames, currentIndex, GRAPH_WINDOW_SIZE),
    [frames, currentIndex],
  )

  if (events === null) {
    return (
      <div className="event-details__placeholder">
        {lane === 'tracking' ? 'This file has no tracking data' : 'This category is not available in the loaded file'}
      </div>
    )
  }
  if (!event) {
    return <div className="event-details__placeholder">No {laneDisplayLabel(lane)} event at the current time</div>
  }

  const csvExtent = frames.length > 0 ? frames[frames.length - 1].timeS : 0
  const duration = videoDuration > 0 ? videoDuration : csvExtent

  const numericalColumns =
    (lane === 'tracking' ? file.columnMapping.tracking?.numericalColumns : file.columnMapping.behaviour.numericalColumns) ?? []

  const handleStartEditingRange = () => {
    setStartInput(formatTime(event.start))
    setEndInput(formatTime(event.end))
    setEditingRange(true)
  }

  const handleConfirmRange = () => {
    const newStart = parseTime(startInput)
    const newEnd = parseTime(endInput)
    if (newStart !== null) resizeEventEdge(fileId, lane, event.id, 'start', newStart, 0, duration)
    if (newEnd !== null) resizeEventEdge(fileId, lane, event.id, 'end', newEnd, 0, duration)
    setEditingRange(false)
  }

  const currentFrame = currentIndex >= 0 ? frames[currentIndex] : null
  const bbox = lane === 'tracking' ? (currentFrame?.tracking?.bbox ?? null) : null

  return (
    <div className="event-details__content">
      <div className="event-details__group">
        <div className="event-details__group-title">Event</div>
        <div className="event-details__row">
          <span className="event-details__chip" style={{ background: keyColor(colors, event.key) }} />
          <span className="event-details__value">{event.key}</span>
          {event.edited && <Badge label="Edited" />}
          {event.valid !== null && <Badge label="Validated" />}
        </div>
        {Object.entries(event.categorical)
          .filter(([, value]) => value !== '')
          .map(([column, value]) => (
            <div className="event-details__field" key={column}>
              <span className="event-details__label">{column}</span>
              <span className="event-details__value">{value}</span>
            </div>
          ))}
        <div className="event-details__field">
          <span className="event-details__label">Range</span>
          {editingRange ? (
            <span className="event-details__range-edit">
              <input type="text" value={startInput} onChange={(e) => setStartInput(e.target.value)} />
              <span>–</span>
              <input type="text" value={endInput} onChange={(e) => setEndInput(e.target.value)} />
              <button type="button" onClick={handleConfirmRange} title="Confirm">
                ✓
              </button>
              <button type="button" onClick={() => setEditingRange(false)} title="Cancel">
                ✕
              </button>
            </span>
          ) : (
            <span className="event-details__range-display">
              {formatTime(event.start)} – {formatTime(event.end)}
              <button
                type="button"
                className="event-details__pen-button"
                onClick={handleStartEditingRange}
                title="Edit start/end time"
              >
                <PenIcon />
              </button>
            </span>
          )}
        </div>
      </div>

      {lane === 'tracking' && (
        <div className="event-details__group">
          <div className="event-details__group-title">Current frame</div>
          <div className="event-details__field">
            <span className="event-details__label">Bounding box</span>
            <span className="event-details__value">
              {bbox ? `(${bbox[0]}, ${bbox[1]}) – (${bbox[2]}, ${bbox[3]})` : '—'}
            </span>
          </div>
        </div>
      )}

      {numericalColumns.length > 0 && (
        <div className="event-details__group">
          <div className="event-details__group-title">Metadata over time (±{Math.floor(GRAPH_WINDOW_SIZE / 2)} frames)</div>
          {numericalColumns.map((column, index) => (
            <Sparkline
              key={column}
              title={column}
              values={windowFrames.map((f) =>
                lane === 'tracking' ? (f.tracking?.numerical[column] ?? null) : (f.behaviour.numerical[column] ?? null),
              )}
              centerOffset={centerOffset}
              color={SPARKLINE_COLORS[index % SPARKLINE_COLORS.length]}
            />
          ))}
        </div>
      )}

      <ValidationSection
        eventId={event.id}
        valid={event.valid}
        note={event.validationNote}
        onSetValidation={(eventId, valid) => setEventValidation(fileId, lane, eventId, valid)}
        onSetNote={(eventId, note) => setEventNote(fileId, lane, eventId, note)}
      />
    </div>
  )
}

// A stable empty-array fallback — never inline `?? []`, which would create a fresh array
// reference every render and defeat the useMemo below it feeds (same pitfall as
// BoundingBoxOverlay's EMPTY_EVENTS/EMPTY_FRAMES constants).
const EMPTY_DIFF_EVENTS: GenericEvent[] = []

function diffReasonLabel(reason: string): string {
  if (reason === 'missing') return 'Missing'
  if (reason === 'name') return 'Name'
  if (reason === 'duration') return 'Duration'
  return reason
}

/** Splits a diff event's flat, multi-reason opinions list back out into one group per
 * reason (first-seen order) — a bundled event's `diffOpinions` spans every reason it was
 * raised for at once (see computeDiff.ts), so each reason's own histogram/chart below only
 * ever sees its own slice. */
function groupOpinionsByReason(opinions: DiffOpinion[]): Array<[string, DiffOpinion[]]> {
  const groups = new Map<string, DiffOpinion[]>()
  for (const opinion of opinions) {
    const group = groups.get(opinion.reason)
    if (group) group.push(opinion)
    else groups.set(opinion.reason, [opinion])
  }
  return [...groups.entries()]
}

/** One opinion per unique source (role + file), regardless of how many reasons that source
 * contributed an opinion to — a source's own underlying event is the same no matter which
 * reason(s) flagged it, so the Source Events list below shows it once rather than once per
 * reason. */
function uniqueSourceOpinions(opinions: DiffOpinion[]): DiffOpinion[] {
  const seen = new Map<string, DiffOpinion>()
  for (const opinion of opinions) {
    const key = `${opinion.role}:${opinion.sourceFileId}`
    if (!seen.has(key)) seen.set(key, opinion)
  }
  return [...seen.values()]
}

/** Buckets opinions by their own value (a `null` value — the "missing" reason's absent
 * references — gets its own bucket rather than being dropped), in first-seen order. */
function groupOpinionCounts(opinions: DiffOpinion[]): Array<[string, number]> {
  const counts = new Map<string, number>()
  for (const opinion of opinions) {
    const bucket = opinion.value ?? '— missing —'
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1)
  }
  return [...counts.entries()]
}

/** One small hand-rolled bar chart — same reasoning as Sparkline above, no charting library
 * needed for a handful of bars. */
function OpinionHistogram({ title, opinions }: { title: string; opinions: DiffOpinion[] }) {
  const entries = useMemo(() => groupOpinionCounts(opinions), [opinions])
  const max = Math.max(1, ...entries.map(([, count]) => count))
  return (
    <div className="event-details__histogram">
      <div className="event-details__histogram-title">
        {title} <span className="event-details__histogram-total">({opinions.length})</span>
      </div>
      {entries.length === 0 ? (
        <div className="event-details__histogram-empty">No data</div>
      ) : (
        <div className="event-details__histogram-bars">
          {entries.map(([value, count]) => (
            <div key={value} className="event-details__histogram-bar-row">
              <span className="event-details__histogram-bar-label">{value}</span>
              <div className="event-details__histogram-bar-track">
                <div className="event-details__histogram-bar-fill" style={{ width: `${(count / max) * 100}%` }} />
              </div>
              <span className="event-details__histogram-bar-count">{count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Distribution of one reason's own opinions, three ways — matches the three-histogram
 * layout described for every diff reason except `duration` (see DurationStackChart). Not
 * self-wrapped in a titled group — the caller (DiffLaneDetails) titles each reason's own
 * block, since a bundled diff event can show several of these side by side. */
function OpinionHistograms({ opinions }: { opinions: DiffOpinion[] }) {
  const aiOpinions = useMemo(() => opinions.filter((opinion) => opinion.sourceProvenance === 'ai-generated'), [opinions])
  const humanOpinions = useMemo(() => opinions.filter((opinion) => opinion.sourceProvenance === 'human-made'), [opinions])
  return (
    <>
      <OpinionHistogram title="All sources" opinions={opinions} />
      <OpinionHistogram title="AI-generated" opinions={aiOpinions} />
      <OpinionHistogram title="Human-made" opinions={humanOpinions} />
    </>
  )
}

/** A `duration` reason's own opinions as one bar per source, length proportional to that
 * source's own duration value, labeled/colored by AI vs human provenance — "a mini timeline
 * with stacked durations" per the spec, rows rather than a literal shared time axis (the
 * sources' durations aren't positioned in real time relative to each other, just compared
 * by length). Not self-wrapped in a titled group — same reasoning as OpinionHistograms. */
function DurationStackChart({ opinions }: { opinions: DiffOpinion[] }) {
  const rows = useMemo(
    () =>
      opinions
        .filter((opinion): opinion is DiffOpinion & { value: string } => opinion.value !== null)
        .map((opinion) => ({ ...opinion, durationS: Number(opinion.value) }))
        .sort((a, b) => b.durationS - a.durationS),
    [opinions],
  )
  const max = Math.max(1e-6, ...rows.map((row) => row.durationS))
  return (
    <div className="event-details__duration-chart">
      {rows.map((row, index) => (
        <div key={index} className="event-details__duration-row">
          <span
            className={`event-details__duration-label event-details__duration-label--${
              row.sourceProvenance === 'ai-generated' ? 'ai' : 'human'
            }`}
            title={row.sourceFileName}
          >
            {row.sourceFileName}
          </span>
          <div className="event-details__duration-track">
            <div
              className={`event-details__duration-fill event-details__duration-fill--${
                row.sourceProvenance === 'ai-generated' ? 'ai' : 'human'
              }`}
              style={{ width: `${(row.durationS / max) * 100}%` }}
            />
          </div>
          <span className="event-details__duration-value">{row.durationS.toFixed(2)}s</span>
        </div>
      ))}
    </div>
  )
}

/** Every participant's own underlying event — not just the single field being diffed — so
 * it's clear exactly what each source actually annotated (e.g. why several diff events can
 * share almost the same displayed range: distinct base events that each happened to match
 * the same long reference event). */
function SourceEventsList({ opinions }: { opinions: DiffOpinion[] }) {
  return (
    <div className="event-details__group">
      <div className="event-details__group-title">Source Events</div>
      <div className="event-details__source-events">
        {opinions.map((opinion, index) => (
          <div key={index} className="event-details__source-event">
            <div className="event-details__source-event-header">
              <span
                className={`event-details__source-event-role event-details__source-event-role--${opinion.role}`}
              >
                {opinion.role === 'base' ? 'Base' : 'Reference'}
              </span>
              <span className="event-details__source-event-file" title={opinion.sourceFileName}>
                {opinion.sourceFileName}
              </span>
              <span
                className={`event-details__source-event-provenance event-details__source-event-provenance--${
                  opinion.sourceProvenance === 'ai-generated' ? 'ai' : 'human'
                }`}
              >
                {opinion.sourceProvenance === 'ai-generated' ? 'AI' : 'Human'}
              </span>
            </div>
            {opinion.sourceEvent ? (
              <>
                <div className="event-details__field">
                  <span className="event-details__label">Name</span>
                  <span className="event-details__value">{opinion.sourceEvent.key}</span>
                </div>
                <div className="event-details__field">
                  <span className="event-details__label">Range</span>
                  <span className="event-details__value">
                    {formatTime(opinion.sourceEvent.start)} – {formatTime(opinion.sourceEvent.end)}
                  </span>
                </div>
                {Object.entries(opinion.sourceEvent.categorical)
                  .filter(([, value]) => value !== '')
                  .map(([column, value]) => (
                    <div className="event-details__field" key={column}>
                      <span className="event-details__label">{column}</span>
                      <span className="event-details__value">{value}</span>
                    </div>
                  ))}
              </>
            ) : (
              <div className="event-details__source-event-missing">No corresponding event found</div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** A computed diff event's details — no categorical field list, no numerical sparklines,
 * no Validation section (there's nothing to annotate on data that's itself derived), just
 * every reason its base occurrence was flagged for (a bundled event can have more than
 * one — see computeDiff.ts) and each one's own opinions' distribution. A separate
 * component (not a branch inside LaneDetails) so switching between a diff file and a real
 * file never changes which hooks run for the same component instance — see where this is
 * chosen in EventDetailsPane below. */
function DiffLaneDetails({ file, lane }: { file: LoadedFile; lane: EventLane }) {
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const events = file.behaviourLanes[lane] ?? EMPTY_DIFF_EVENTS
  const event = useMemo(() => findActiveEvent(events, currentTime), [events, currentTime])

  if (!event) {
    return <div className="event-details__placeholder">No {laneDisplayLabel(lane)} event at the current time</div>
  }

  const opinions = event.diffOpinions ?? []
  const reasonGroups = groupOpinionsByReason(opinions)

  return (
    <div className="event-details__content">
      <div className="event-details__group">
        <div className="event-details__group-title">Diff</div>
        <div className="event-details__row">
          <span className="event-details__value">
            {reasonGroups.length === 1 ? 'Reason' : 'Reasons'}: {reasonGroups.map(([reason]) => diffReasonLabel(reason)).join(', ')}
          </span>
        </div>
        <div className="event-details__field">
          <span className="event-details__label">Range</span>
          <span className="event-details__value">
            {formatTime(event.start)} – {formatTime(event.end)}
          </span>
        </div>
      </div>

      {reasonGroups.map(([reason, reasonOpinions]) => (
        <div key={reason} className="event-details__group">
          <div className="event-details__group-title">{diffReasonLabel(reason)}</div>
          {reason === 'duration' ? <DurationStackChart opinions={reasonOpinions} /> : <OpinionHistograms opinions={reasonOpinions} />}
        </div>
      ))}

      <SourceEventsList opinions={uniqueSourceOpinions(opinions)} />
    </div>
  )
}

function fileHasLane(file: LoadedFile, lane: EventLane): boolean {
  return lane === 'tracking' ? file.trackingEvents !== null : lane in file.behaviourLanes
}

function defaultLaneFor(file: LoadedFile): EventLane {
  return Object.keys(file.behaviourLanes)[0] ?? 'tracking'
}

export function EventDetailsPane({ api }: IDockviewPanelProps<PaneParams>) {
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const selection = useEventDetailsStore((state) => state.selectionByPaneId[api.id])
  const setSelection = useEventDetailsStore((state) => state.setSelection)

  if (fileOrder.length === 0) {
    return (
      <div className="event-details-pane">
        <div className="event-details__placeholder">Open a file to see event details</div>
      </div>
    )
  }

  // Falls back to the first loaded file whenever the pane's remembered selection points at
  // a file that's since been unloaded (or there's no selection yet).
  const selectedFileId = selection && filesById[selection.fileId] ? selection.fileId : fileOrder[0]
  const selectedFile = filesById[selectedFileId]
  // Keeps the same lane id across a file switch when possible (e.g. staying on `behaviour`
  // if both files have one), falling back to that file's own default lane otherwise.
  const selectedLane = selection && fileHasLane(selectedFile, selection.lane) ? selection.lane : defaultLaneFor(selectedFile)

  const tabLanes = [...Object.keys(selectedFile.behaviourLanes), ...(selectedFile.trackingEvents !== null ? ['tracking'] : [])]

  return (
    <div className="event-details-pane">
      <div className="event-details-pane__file-picker">
        <select
          value={selectedFileId}
          onChange={(e) => setSelection(api.id, { fileId: e.target.value, lane: selectedLane })}
        >
          {fileOrder.map((fileId) => (
            <option key={fileId} value={fileId}>
              {filesById[fileId].csvFileName}
            </option>
          ))}
        </select>
      </div>

      <div className="event-details-pane__tabs">
        {tabLanes.map((tabLane) => (
          <button
            key={tabLane}
            type="button"
            className={selectedLane === tabLane ? 'event-details-pane__tab event-details-pane__tab--active' : 'event-details-pane__tab'}
            onClick={() => setSelection(api.id, { fileId: selectedFileId, lane: tabLane })}
          >
            {laneDisplayLabel(tabLane)}
          </button>
        ))}
      </div>

      {selectedFile.diffInfo !== undefined ? (
        <DiffLaneDetails file={selectedFile} lane={selectedLane} />
      ) : (
        <LaneDetails fileId={selectedFileId} file={selectedFile} lane={selectedLane} />
      )}
    </div>
  )
}
