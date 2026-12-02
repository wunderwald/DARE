import { useMemo, useState, type MouseEvent } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import { usePlaybackStore } from '../../store/playbackStore'
import { deriveResolveLaneId, isDiffLaneId, useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent } from '../../store/timelineStore'
import { useDiffResolverStore } from '../../store/diffResolverStore'
import type { DiffOpinion } from '../../types/annotation'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import type { PaneParams } from '../PaneTab/PaneTab'
import { parseListCell } from '../../utils/categoricalValue'
import { scoreOptions } from './resolveScoring'
import { buildSourceColorMap, sourceKey } from './resolverColors'
import { computeTimelineWindow, DiffEventTimeline } from './DiffEventTimeline'
import './DiffResolverPane.css'

// A stable empty-array fallback — never inline `?? []`, which would create a fresh array
// reference every render and defeat the useMemo below it feeds (same pitfall noted in
// EventDetailsPane's EMPTY_DIFF_EVENTS).
const EMPTY_OPINIONS: DiffOpinion[] = []

/** An imperative "Resolve X" heading for one categorical/name field row — "title" reads
 * better than the raw "name" reason for a human, every other field keeps its own column
 * name so it's unambiguous which field is being resolved. */
function resolveFieldHeading(reason: string): string {
  if (reason === 'name') return 'Resolve event title'
  return `Resolve ${reason}`
}

/** A passive (not imperative) label for a diff event's own reason(s) — shown as a second
 * line under "Diff event K of N" in the navigation bar. */
function diffReasonLabel(reason: string): string {
  if (reason === 'missing') return 'Missing'
  if (reason === 'name') return 'Name'
  if (reason === 'duration') return 'Duration'
  return reason
}

/** One opinion per unique source (role + file) — a source's own underlying event is the
 * same no matter which reason(s) flagged it. */
function uniqueSourceOpinions(opinions: DiffOpinion[]): DiffOpinion[] {
  const seen = new Map<string, DiffOpinion>()
  for (const opinion of opinions) {
    const key = sourceKey(opinion)
    if (!seen.has(key)) seen.set(key, opinion)
  }
  return [...seen.values()]
}

/** The base participant's own event title — used to communicate the title even for an
 * event where it's not a diff reason at all (titles agree, so no 'name' opinions exist in
 * `diffOpinions`), without implying there's anything to resolve about it. */
function baseTitleFrom(opinions: DiffOpinion[]): string | null {
  return uniqueSourceOpinions(opinions).find((opinion) => opinion.role === 'base')?.sourceEvent?.key ?? null
}

/** The user's own in-progress edits for whichever diff event they last touched — only ever
 * consulted when `eventId` matches the CURRENTLY selected event (see DiffResolverPane's own
 * resolvedFieldValues/resolvedStart/resolvedEnd derivation). Deliberately not reset via a
 * separate "event changed, clear the old state" step: that used to be a plain setState call
 * during render (mirroring currentEvent.start/end into their own state, reset whenever
 * currentEvent.id changed), which turned out not to reliably land before the very next
 * paint — for one render, a just-navigated-to event's own `opinions`/markers could show
 * while the override from the previous event was still in effect, producing a resolved bar
 * drawn in totally the wrong place (or off the visible window) and a Commit button whose
 * enabled state didn't match what was on screen. Deriving resolvedStart/End/fieldValues
 * fresh from `currentEvent` every render, with the override only ever applying when its own
 * `eventId` still matches, makes that whole class of bug structurally impossible — there's
 * no reset step to race, since "doesn't match anymore" IS the reset. */
interface ResolvedOverride {
  eventId: string
  fieldValues: Record<string, string>
  start: number
  end: number
}

/** Splits a diff event's flat, multi-reason opinions list back out into one group per
 * reason (first-seen order). */
function groupOpinionsByReason(opinions: DiffOpinion[]): Array<[string, DiffOpinion[]]> {
  const groups = new Map<string, DiffOpinion[]>()
  for (const opinion of opinions) {
    const group = groups.get(opinion.reason)
    if (group) group.push(opinion)
    else groups.set(opinion.reason, [opinion])
  }
  return [...groups.entries()]
}

interface HistogramBucket {
  value: string
  count: number
  /** One color per opinion in this bucket (the same colors buildSourceColorMap assigned
   * those sources' dots on the timeline above) — a bucket several sources agree on gets
   * more than one, which the bar renders as stripes instead of picking just one. */
  colors: string[]
}

/** Buckets opinions by their own value (a `null` value — the `missing` reason's absent
 * references — gets its own bucket rather than being dropped), in first-seen order. */
function groupOpinionBuckets(opinions: DiffOpinion[], colorByKey: Map<string, string>): HistogramBucket[] {
  const buckets = new Map<string, HistogramBucket>()
  for (const opinion of opinions) {
    const value = opinion.value ?? '— missing —'
    const color = colorByKey.get(sourceKey(opinion)) ?? '#888'
    const existing = buckets.get(value)
    if (existing) {
      existing.count += 1
      existing.colors.push(color)
    } else {
      buckets.set(value, { value, count: 1, colors: [color] })
    }
  }
  return [...buckets.values()]
}

const STRIPE_WIDTH_PX = 8

/** A bar's fill — a single source's own color when it's the only one behind that bucket,
 * otherwise a diagonal stripe cycling through every contributing source's color so the bar
 * itself shows *who* agrees, not just how many. */
function stripeBackground(colors: string[]): string {
  if (colors.length === 1) return colors[0]
  const stops = colors.map((color, index) => `${color} ${index * STRIPE_WIDTH_PX}px ${(index + 1) * STRIPE_WIDTH_PX}px`)
  return `repeating-linear-gradient(45deg, ${stops.join(', ')})`
}

/** One small hand-rolled bar chart — no charting library needed for a handful of bars. */
function OpinionHistogram({ title, opinions, colorByKey }: { title: string; opinions: DiffOpinion[]; colorByKey: Map<string, string> }) {
  const buckets = useMemo(() => groupOpinionBuckets(opinions, colorByKey), [opinions, colorByKey])
  const max = Math.max(1, ...buckets.map((bucket) => bucket.count))
  return (
    <div className="diff-resolver-pane__histogram">
      <div className="diff-resolver-pane__histogram-title">
        {title} <span className="diff-resolver-pane__histogram-total">({opinions.length})</span>
      </div>
      {buckets.length === 0 ? (
        <div className="diff-resolver-pane__histogram-empty">No data</div>
      ) : (
        <div className="diff-resolver-pane__histogram-bars">
          {buckets.map((bucket) => (
            <div key={bucket.value} className="diff-resolver-pane__histogram-bar-row">
              <span className="diff-resolver-pane__histogram-bar-label">{bucket.value}</span>
              <div className="diff-resolver-pane__histogram-bar-track">
                <div
                  className="diff-resolver-pane__histogram-bar-fill"
                  style={{ width: `${(bucket.count / max) * 100}%`, background: stripeBackground(bucket.colors) }}
                />
              </div>
              <span className="diff-resolver-pane__histogram-bar-count">{bucket.count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Distribution of one reason's own opinions, three ways — the "distribution plots"
 * originally in Event Details, moved here in full per the spec. Purely informational: the
 * actual choice happens in the options list below it. */
function OpinionHistograms({ opinions, colorByKey }: { opinions: DiffOpinion[]; colorByKey: Map<string, string> }) {
  const aiOpinions = useMemo(() => opinions.filter((opinion) => opinion.sourceProvenance === 'ai-generated'), [opinions])
  const humanOpinions = useMemo(() => opinions.filter((opinion) => opinion.sourceProvenance === 'human-made'), [opinions])
  return (
    <div className="diff-resolver-pane__histograms">
      <OpinionHistogram title="All sources" opinions={opinions} colorByKey={colorByKey} />
      <OpinionHistogram title="AI-generated" opinions={aiOpinions} colorByKey={colorByKey} />
      <OpinionHistogram title="Human-made" opinions={humanOpinions} colorByKey={colorByKey} />
    </div>
  )
}

function ResolveFieldRow({
  reason,
  opinions,
  colorByKey,
  selectedValue,
  onSelect,
}: {
  reason: string
  opinions: DiffOpinion[]
  colorByKey: Map<string, string>
  selectedValue: string
  onSelect: (value: string) => void
}) {
  const options = useMemo(() => scoreOptions(opinions), [opinions])
  return (
    <div className="diff-resolver-pane__field">
      <div className="diff-resolver-pane__field-label">{resolveFieldHeading(reason)}</div>
      <OpinionHistograms opinions={opinions} colorByKey={colorByKey} />
      <div className="diff-resolver-pane__field-hint">Pick the final value. Score = ai_votes + 2*human_votes.</div>
      <div className="diff-resolver-pane__options">
        {options.map((option) => (
          <label
            key={option.value}
            className={
              option.value === selectedValue
                ? 'diff-resolver-pane__option diff-resolver-pane__option--selected'
                : 'diff-resolver-pane__option'
            }
          >
            <input
              type="radio"
              name={`diff-resolver-field-${reason}`}
              checked={option.value === selectedValue}
              onChange={() => onSelect(option.value)}
            />
            <span className="diff-resolver-pane__option-value">{option.value}</span>
            <span className="diff-resolver-pane__option-dots">
              {option.voters.map((voter, index) => (
                <span
                  key={index}
                  className="diff-resolver-pane__dot"
                  style={{ background: colorByKey.get(sourceKey(voter)) }}
                  title={voter.sourceFileName}
                />
              ))}
            </span>
            <span className="diff-resolver-pane__option-score">{option.score} pts</span>
          </label>
        ))}
      </div>
    </div>
  )
}

/** Introduces every source behind the current diff event before the timeline — same color
 * each source gets on the marker timeline below, so a glance here tells you what each
 * marker color means before you even look at it. */
function SourceLegend({ opinions, colorByKey }: { opinions: DiffOpinion[]; colorByKey: Map<string, string> }) {
  const sources = useMemo(() => uniqueSourceOpinions(opinions), [opinions])
  return (
    <div className="diff-resolver-pane__legend">
      {sources.map((source, index) => (
        <div key={index} className="diff-resolver-pane__legend-row">
          <span className="diff-resolver-pane__dot" style={{ background: colorByKey.get(sourceKey(source)) }} />
          <span className="diff-resolver-pane__legend-name" title={source.sourceFileName}>
            {source.sourceFileName}
          </span>
          <span
            className={`diff-resolver-pane__legend-badge diff-resolver-pane__legend-badge--${source.role}`}
          >
            {source.role === 'base' ? 'Base' : 'Reference'}
          </span>
          <span
            className={`diff-resolver-pane__legend-badge diff-resolver-pane__legend-badge--${
              source.sourceProvenance === 'ai-generated' ? 'ai' : 'human'
            }`}
          >
            {source.sourceProvenance === 'ai-generated' ? 'AI' : 'Human'}
          </span>
        </div>
      ))}
    </div>
  )
}

function MissingReasonNote({ opinions }: { opinions: DiffOpinion[] }) {
  const missingSources = opinions.filter((opinion) => opinion.value === null)
  return (
    <div className="diff-resolver-pane__field">
      <div className="diff-resolver-pane__field-label">Missing</div>
      <div className="diff-resolver-pane__missing-note">
        <span className="diff-resolver-pane__missing-note-badge">No action needed</span> — not found in:{' '}
        {missingSources.map((opinion) => opinion.sourceFileName).join(', ')}
      </div>
    </div>
  )
}

/**
 * Steps through one diff lane's events, lets the user pick a final value for each
 * disagreement (the timeline for start/end, a scored options list for name/each field),
 * and commits the result into a parallel read-only "resolve" file/lane — see
 * timelineStore.ts's commitDiffResolution.
 */
export function DiffResolverPane({ api }: IDockviewPanelProps<PaneParams>) {
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const commitDiffResolution = useTimelineStore((state) => state.commitDiffResolution)
  const discardDiffEvent = useTimelineStore((state) => state.discardDiffEvent)
  const selection = useDiffResolverStore((state) => state.selectionByPaneId[api.id])
  const setSelection = useDiffResolverStore((state) => state.setSelection)
  const controller = usePlaybackStore((state) => state.controller)

  const diffFileIds = fileOrder.filter((id) => filesById[id].diffInfo !== undefined)

  // Falls back to the first loaded diff file/lane whenever the pane's remembered selection
  // points at one that's since been resolved away or unloaded — same pattern as
  // EventDetailsPane's own selection fallback.
  const selectedDiffFileId =
    selection && filesById[selection.diffFileId]?.diffInfo !== undefined ? selection.diffFileId : (diffFileIds[0] ?? null)
  const selectedDiffFile = selectedDiffFileId ? filesById[selectedDiffFileId] : null
  // Only the file's actual diff lanes — once any of its events has been resolved, the same
  // file also holds that lane's resolve_* sibling (see deriveResolveLaneId), which isn't
  // itself a lane of diffs to step through.
  const diffLanes = selectedDiffFile ? Object.keys(selectedDiffFile.behaviourLanes).filter(isDiffLaneId) : []
  const selectedLane =
    selection && selection.diffFileId === selectedDiffFileId && diffLanes.includes(selection.lane) ? selection.lane : (diffLanes[0] ?? null)

  // Only the events still awaiting resolution — a resolved one is kept in the lane (so it
  // stays visible, read-only, in Timeline/Data Sheet) but there's nothing left to do with
  // it here, so Diff Resolver's own navigation steps over it entirely.
  const laneEvents =
    selectedDiffFile && selectedLane
      ? [...(selectedDiffFile.behaviourLanes[selectedLane] ?? [])].filter((event) => !event.diffResolved).sort((a, b) => a.start - b.start)
      : []

  const currentEventId =
    selection &&
    selection.diffFileId === selectedDiffFileId &&
    selection.lane === selectedLane &&
    laneEvents.some((event) => event.id === selection.currentEventId)
      ? selection.currentEventId
      : (laneEvents[0]?.id ?? null)

  const currentIndex = laneEvents.findIndex((event) => event.id === currentEventId)
  const currentEvent = currentIndex >= 0 ? laneEvents[currentIndex] : null
  const opinions = currentEvent?.diffOpinions ?? EMPTY_OPINIONS
  const reasonGroups = groupOpinionsByReason(opinions)
  // `duration` is resolved through the timeline widget, `missing` is informational only —
  // neither gets a dropdown.
  const resolvableGroups = reasonGroups.filter(([reason]) => reason !== 'duration' && reason !== 'missing')
  const missingGroup = reasonGroups.find(([reason]) => reason === 'missing')
  const nameGroup = reasonGroups.find(([reason]) => reason === 'name')
  // Titles agree (no 'name' reason, no opinions for it) — still worth stating plainly next
  // to the timeline so it's clear what event is being resolved. When titles DO differ,
  // ResolveFieldRow below already renders the full title histogram + dropdown instead.
  const plainTitle = nameGroup ? null : baseTitleFrom(opinions)

  const colorByKey = useMemo(() => buildSourceColorMap(opinions), [opinions])

  // Every field's top-scored option — the default once there's no override in effect yet
  // for the current event (see ResolvedOverride above).
  const defaultFieldValues = useMemo(() => {
    const defaults: Record<string, string> = {}
    for (const [reason, reasonOpinions] of resolvableGroups) {
      const top = scoreOptions(reasonOpinions)[0]
      if (top) defaults[reason] = top.value
    }
    return defaults
  }, [resolvableGroups])

  const [override, setOverride] = useState<ResolvedOverride | null>(null)
  const overrideForCurrentEvent = currentEvent && override?.eventId === currentEvent.id ? override : null

  const resolvedFieldValues = overrideForCurrentEvent?.fieldValues ?? defaultFieldValues
  const resolvedStart = overrideForCurrentEvent?.start ?? currentEvent?.start ?? 0
  const resolvedEnd = overrideForCurrentEvent?.end ?? currentEvent?.end ?? 0

  const handleSelectDiffFile = (fileId: string) => {
    const file = filesById[fileId]
    const lane = Object.keys(file.behaviourLanes).filter(isDiffLaneId)[0] ?? ''
    setSelection(api.id, { diffFileId: fileId, lane, currentEventId: null })
  }

  const handleSelectLane = (lane: string) => {
    if (!selectedDiffFileId) return
    setSelection(api.id, { diffFileId: selectedDiffFileId, lane, currentEventId: null })
  }

  // The mini-timeline's own local window — not the raw event's own start — so switching to
  // a diff seeks the shared playhead to where that diff's timeline segment actually begins
  // (it's padded a little before the earliest marker; see computeTimelineWindow).
  const seekToTimelineSegmentStart = (event: GenericEvent) => {
    const times = [event.start, event.end]
    for (const opinion of event.diffOpinions ?? []) {
      if (opinion.sourceEvent) times.push(opinion.sourceEvent.start, opinion.sourceEvent.end)
    }
    const { windowStart } = computeTimelineWindow(times)
    controller?.seek(windowStart)
  }

  const handleNavigate = (direction: -1 | 1) => {
    if (!selectedDiffFileId || !selectedLane) return
    const nextEvent = laneEvents[currentIndex + direction]
    if (!nextEvent) return
    setSelection(api.id, { diffFileId: selectedDiffFileId, lane: selectedLane, currentEventId: nextEvent.id })
    seekToTimelineSegmentStart(nextEvent)
  }

  const handleFieldSelect = (reason: string, value: string) => {
    if (!currentEvent) return
    setOverride({ eventId: currentEvent.id, fieldValues: { ...resolvedFieldValues, [reason]: value }, start: resolvedStart, end: resolvedEnd })
  }

  const handleSpanChange = (start: number, end: number) => {
    if (!currentEvent) return
    setOverride({ eventId: currentEvent.id, fieldValues: resolvedFieldValues, start, end })
  }

  const canCommit = currentEvent !== null && resolvedStart < resolvedEnd

  const handleCommit = () => {
    if (!currentEvent || !selectedDiffFileId || !selectedLane || !selectedDiffFile || !canCommit) return

    const baseOpinion = uniqueSourceOpinions(opinions).find((opinion) => opinion.role === 'base')
    if (!baseOpinion?.sourceEvent) return

    const resolvedCategorical = { ...baseOpinion.sourceEvent.categorical }
    for (const [reason, value] of Object.entries(resolvedFieldValues)) {
      if (reason === 'name') continue
      // A list field's opinions are its joined text (see computeDiff.ts) — split it back
      // into items so the resolved event keeps the same shape as its source events.
      resolvedCategorical[reason] = Array.isArray(resolvedCategorical[reason]) ? parseListCell(value) : value
    }

    const resolveEvent: GenericEvent = {
      id: crypto.randomUUID(),
      start: resolvedStart,
      end: resolvedEnd,
      // Unused — the diff file this lands in has no `frames` to index into.
      frameStart: 0,
      frameEnd: 0,
      key: resolvedFieldValues.name ?? baseOpinion.sourceEvent.key,
      categorical: resolvedCategorical,
      edited: false,
      valid: null,
      validationNote: '',
    }

    commitDiffResolution({
      diffFileId: selectedDiffFileId,
      diffLane: selectedLane,
      diffEventId: currentEvent.id,
      resolveLaneId: deriveResolveLaneId(selectedLane),
      resolveEvent,
    })

    // Advance to whichever event now sits at the same index in the pre-commit order, or
    // the previous one if that was the last — falls back to null (nothing left to
    // resolve) once the lane is fully empty.
    const nextEvent = laneEvents[currentIndex + 1] ?? laneEvents[currentIndex - 1] ?? null
    setSelection(api.id, { diffFileId: selectedDiffFileId, lane: selectedLane, currentEventId: nextEvent?.id ?? null })
    if (nextEvent) seekToTimelineSegmentStart(nextEvent)
  }

  const handleDelete = (event: MouseEvent<HTMLButtonElement>) => {
    if (!currentEvent || !selectedDiffFileId || !selectedLane) return

    const view = event.currentTarget.ownerDocument.defaultView ?? window
    const confirmed = view.confirm('Delete this diff event without resolving it? It will not be added to the resolve lane.')
    if (!confirmed) return

    discardDiffEvent({ diffFileId: selectedDiffFileId, diffLane: selectedLane, diffEventId: currentEvent.id })

    const nextEvent = laneEvents[currentIndex + 1] ?? laneEvents[currentIndex - 1] ?? null
    setSelection(api.id, { diffFileId: selectedDiffFileId, lane: selectedLane, currentEventId: nextEvent?.id ?? null })
    if (nextEvent) seekToTimelineSegmentStart(nextEvent)
  }

  return (
    <div className="diff-resolver-pane">
      <div className="diff-resolver-pane__content">
        {diffFileIds.length === 0 ? (
          <div className="diff-resolver-pane__placeholder">No diffs to resolve. Create one in Diff Source first.</div>
        ) : (
          <>
            <div className="diff-resolver-pane__source-container">
              <div className="diff-resolver-pane__section-label">Load diff events</div>
              <div className="diff-resolver-pane__io-row">
                <select value={selectedDiffFileId ?? ''} onChange={(event) => handleSelectDiffFile(event.target.value)}>
                  {diffFileIds.map((id) => (
                    <option key={id} value={id}>
                      {filesById[id].csvFileName}
                    </option>
                  ))}
                </select>
                <select value={selectedLane ?? ''} onChange={(event) => handleSelectLane(event.target.value)} disabled={!selectedDiffFile}>
                  {diffLanes.map((lane) => (
                    <option key={lane} value={lane}>
                      {laneDisplayLabel(lane)}
                    </option>
                  ))}
                </select>
              </div>
              {selectedDiffFile && selectedLane && (
                <div className="diff-resolver-pane__resolve-target">
                  → resolving into <strong>{laneDisplayLabel(deriveResolveLaneId(selectedLane))}</strong>, right here in{' '}
                  {selectedDiffFile.csvFileName}
                </div>
              )}
            </div>

            {!currentEvent ? (
              <div className="diff-resolver-pane__placeholder">All diffs in this lane have been resolved.</div>
            ) : (
              <>
                <div className="diff-resolver-pane__section diff-resolver-pane__nav">
                  <button type="button" onClick={() => handleNavigate(-1)} disabled={currentIndex <= 0}>
                    ‹ Prev
                  </button>
                  <span className="diff-resolver-pane__nav-label">
                    <span className="diff-resolver-pane__nav-label-line">
                      Diff event {currentIndex + 1} of {laneEvents.length}
                    </span>
                    <span className="diff-resolver-pane__nav-label-line diff-resolver-pane__nav-label-line--reason">
                      {reasonGroups.length === 1 ? 'Reason' : 'Reasons'}:{' '}
                      {reasonGroups.map(([reason]) => diffReasonLabel(reason)).join(', ')}
                    </span>
                  </span>
                  <button type="button" onClick={() => handleNavigate(1)} disabled={currentIndex >= laneEvents.length - 1}>
                    Next ›
                  </button>
                </div>

                <div className="diff-resolver-pane__section">
                  <div className="diff-resolver-pane__section-label">Diff Sources</div>
                  <SourceLegend opinions={opinions} colorByKey={colorByKey} />
                </div>

                <div className="diff-resolver-pane__section">
                  <div className="diff-resolver-pane__section-label">
                    Resolve timing
                  </div>
                  {/* Only shown here, above the timeline, when there's at least one
                      categorical diff histogram below to balance it — otherwise (duration/
                      missing-only events) it moves below the timeline's own help text
                      instead, so this section doesn't open with an orphaned title line and
                      nothing else around it. */}
                  {plainTitle !== null && resolvableGroups.length > 0 && (
                    <div className="diff-resolver-pane__field">
                      <div className="diff-resolver-pane__field-label">Event title</div>
                      <div className="diff-resolver-pane__plain-title">{plainTitle}</div>
                    </div>
                  )}
                  <div className="diff-resolver-pane__field">
                    <DiffEventTimeline
                      opinions={opinions}
                      resolvedStart={resolvedStart}
                      resolvedEnd={resolvedEnd}
                      onResolvedSpanChange={handleSpanChange}
                    />
                  </div>
                  {plainTitle !== null && resolvableGroups.length === 0 && (
                    <div className="diff-resolver-pane__field">
                      <div className="diff-resolver-pane__field-label">Event title</div>
                      <div className="diff-resolver-pane__plain-title">{plainTitle}</div>
                    </div>
                  )}
                </div>

                <div className="diff-resolver-pane__section">
                  {resolvableGroups.length === 0 && !missingGroup && (
                    <div className="diff-resolver-pane__field-hint">
                      Only the duration differs for this event: nothing else needs resolving.
                    </div>
                  )}
                  {resolvableGroups.map(([reason, reasonOpinions]) => (
                    <ResolveFieldRow
                      key={reason}
                      reason={reason}
                      opinions={reasonOpinions}
                      colorByKey={colorByKey}
                      selectedValue={resolvedFieldValues[reason] ?? ''}
                      onSelect={(value) => handleFieldSelect(reason, value)}
                    />
                  ))}
                  {missingGroup && <MissingReasonNote opinions={missingGroup[1]} />}
                </div>

                <div className="diff-resolver-pane__section">
                  <button type="button" className="diff-resolver-pane__commit-btn" disabled={!canCommit} onClick={handleCommit}>
                    Commit
                  </button>
                  <button type="button" className="diff-resolver-pane__delete-btn" onClick={handleDelete}>
                    Delete without resolving
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
