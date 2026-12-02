import { useState } from 'react'
import { isComputedFile, isTrackingFile, useTimelineStore } from '../../store/timelineStore'
import type { GenericEvent } from '../../store/timelineStore'
import { DEFAULT_MERGE_THRESHOLD_S, mergeShortEvents, previewMerge, unmergeEvents } from '../../utils/eventMerge'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import './MergeEventsPane.css'

const EMPTY_EVENTS: GenericEvent[] = []

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

/**
 * Auto-merge for one behaviour category: events of the same label where at least one is no
 * longer than the threshold are combined into merged ("meta") events, absorbing short
 * flickers of other labels in between — see utils/eventMerge.ts for the exact rules.
 * Re-applying with another threshold starts over from the original events, so results never
 * stack; "Unmerge all" restores them.
 */
export function MergeEventsPane() {
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const replaceLaneEvents = useTimelineStore((state) => state.replaceLaneEvents)

  // Behaviour data only: no tracking files, no computed diff files.
  const sourceFileIds = fileOrder.filter((id) => {
    const file = filesById[id]
    return !isComputedFile(file) && !isTrackingFile(file) && Object.keys(file.behaviourLanes).length > 0
  })

  const [chosen, setChosen] = useState<{ fileId: string; lane: string } | null>(null)
  // Falls back to the first file/category whenever the chosen one is gone (e.g. unloaded).
  const fileId = chosen && sourceFileIds.includes(chosen.fileId) ? chosen.fileId : (sourceFileIds[0] ?? null)
  const file = fileId ? filesById[fileId] : null
  const laneIds = file ? Object.keys(file.behaviourLanes) : []
  const lane = chosen && chosen.fileId === fileId && laneIds.includes(chosen.lane) ? chosen.lane : (laneIds[0] ?? null)
  const events = (file && lane && file.behaviourLanes[lane]) || EMPTY_EVENTS

  const [thresholdInput, setThresholdInput] = useState(String(DEFAULT_MERGE_THRESHOLD_S))
  const threshold = Number(thresholdInput)
  const thresholdValid = thresholdInput.trim() !== '' && Number.isFinite(threshold) && threshold > 0

  // A single linear pass over the lane — cheap enough to just recompute on render.
  const preview = thresholdValid ? previewMerge(events, threshold) : null
  const currentGroups = events.filter((event) => event.members).length

  const handleApply = () => {
    if (!fileId || !lane || !thresholdValid) return
    replaceLaneEvents(fileId, lane, mergeShortEvents(unmergeEvents(events), threshold).events)
  }

  const handleUnmergeAll = () => {
    if (!fileId || !lane) return
    replaceLaneEvents(fileId, lane, unmergeEvents(events))
  }

  return (
    <div className="merge-events-pane">
      <div className="merge-events-pane__content">
        {sourceFileIds.length === 0 ? (
          <div className="merge-events-pane__placeholder">Import a behaviour CSV to merge its events.</div>
        ) : (
          <>
            <div className="merge-events-pane__section">
              <div className="merge-events-pane__section-label">Events</div>
              <div className="merge-events-pane__row">
                <select value={fileId ?? ''} onChange={(e) => setChosen({ fileId: e.target.value, lane: '' })} aria-label="File">
                  {sourceFileIds.map((id) => (
                    <option key={id} value={id}>
                      {filesById[id].csvFileName}
                    </option>
                  ))}
                </select>
                <select
                  value={lane ?? ''}
                  onChange={(e) => fileId && setChosen({ fileId, lane: e.target.value })}
                  disabled={laneIds.length <= 1}
                  aria-label="Category"
                >
                  {laneIds.map((id) => (
                    <option key={id} value={id}>
                      {laneDisplayLabel(id)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="merge-events-pane__hint">
                {plural(events.length, 'event')}
                {currentGroups > 0 && `, ${plural(currentGroups, 'merged event')}`}
              </div>
            </div>

            <div className="merge-events-pane__section">
              <div className="merge-events-pane__section-label">Auto-merge short events</div>
              <label className="merge-events-pane__field">
                <span>Merge threshold (seconds)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                  className={thresholdValid ? undefined : 'merge-events-pane__input--invalid'}
                />
              </label>
              <p className="merge-events-pane__explainer">
                Events with the same label are merged when at least one of them is no longer than the threshold and they
                are less than the threshold apart. Short events of other labels in between are absorbed and relabeled.
              </p>
              {!thresholdValid && <div className="merge-events-pane__hint">Enter a threshold greater than 0.</div>}

              {preview && (
                <div className="merge-events-pane__summary">
                  <div className="merge-events-pane__summary-row merge-events-pane__summary-row--main">
                    <span>Events</span>
                    <span>
                      {preview.before} → {preview.events.length}
                      {preview.before !== preview.events.length && (
                        <span className="merge-events-pane__delta"> ({preview.events.length - preview.before})</span>
                      )}
                    </span>
                  </div>
                  <div className="merge-events-pane__summary-row">
                    <span>Merged events</span>
                    <span>
                      {preview.groupCount} (from {plural(preview.mergedEventCount, 'event')})
                    </span>
                  </div>
                  <div className="merge-events-pane__summary-row">
                    <span>Flickers relabeled</span>
                    <span>{preview.absorbedCount}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="merge-events-pane__section merge-events-pane__actions">
              <button type="button" className="merge-events-pane__apply-btn" disabled={!preview || !lane} onClick={handleApply}>
                {currentGroups > 0 ? 'Re-apply merge' : 'Apply merge'}
              </button>
              <button type="button" className="merge-events-pane__secondary-btn" disabled={currentGroups === 0} onClick={handleUnmergeAll}>
                Unmerge all
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
