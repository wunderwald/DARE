import type { IDockviewPanelProps } from 'dockview-react'
import { deriveMergedLaneId, isComputedFile, isResolveLaneId, isTrackingFile, useTimelineStore } from '../../store/timelineStore'
import { useDiffMergeStore } from '../../store/diffMergeStore'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import type { PaneParams } from '../PaneTab/PaneTab'
import { mergeResolvedEvents } from '../../utils/diff/mergeResolved'
import './DiffMergePane.css'

interface DataTarget {
  fileId: string
  lane: string | null
}

/**
 * Steps through once you've already resolved at least one diff event: pick a resolve lane
 * (the output of Diff Resolver's "Commit"), pick which data lane its events should overwrite
 * — auto-suggested from the diff's own original base source when that's still loaded, fully
 * overridable — and merge. Resolve events overwrite anything they overlap in the data lane
 * (deleting or trimming it; see mergeResolvedEvents), and the result lands in a fresh
 * `merged_<category>` lane right alongside the diff/resolve lanes it came from.
 */
export function DiffMergePane({ api }: IDockviewPanelProps<PaneParams>) {
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const writeMergedLane = useTimelineStore((state) => state.writeMergedLane)
  const selection = useDiffMergeStore((state) => state.selectionByPaneId[api.id])
  const setSelection = useDiffMergeStore((state) => state.setSelection)

  // Only diff files that actually have something resolved yet — nothing to merge otherwise.
  const resolveFileIds = fileOrder.filter((id) => {
    const file = filesById[id]
    return file.diffInfo !== undefined && Object.entries(file.behaviourLanes).some(([lane, events]) => isResolveLaneId(lane) && events.length > 0)
  })

  const selectedResolveFileId =
    selection && filesById[selection.resolveFileId]?.diffInfo !== undefined ? selection.resolveFileId : (resolveFileIds[0] ?? null)
  const selectedResolveFile = selectedResolveFileId ? filesById[selectedResolveFileId] : null

  const resolveLaneIds = selectedResolveFile
    ? Object.keys(selectedResolveFile.behaviourLanes).filter(
        (lane) => isResolveLaneId(lane) && selectedResolveFile.behaviourLanes[lane].length > 0,
      )
    : []
  const selectedResolveLane =
    selection && selection.resolveFileId === selectedResolveFileId && resolveLaneIds.includes(selection.resolveLane)
      ? selection.resolveLane
      : (resolveLaneIds[0] ?? null)

  const resolveEvents = selectedResolveFile && selectedResolveLane ? (selectedResolveFile.behaviourLanes[selectedResolveLane] ?? []) : []

  // Only real imported behaviour files — never another diff/resolve file, nor a tracking file
  // (no behaviour lanes to merge into) — are sensible merge targets.
  const dataFileIds = fileOrder.filter((id) => !isComputedFile(filesById[id]) && !isTrackingFile(filesById[id]))

  // The diff's own original base (file, category) is the obvious default merge target, when
  // it's still loaded and still has that lane — purely a default, fully overridable below.
  const info = selectedResolveFile?.diffInfo
  const baseFile = info ? filesById[info.base.fileId] : undefined
  const suggestedDataTarget: DataTarget | null =
    info && baseFile && !isComputedFile(baseFile) && info.base.category in baseFile.behaviourLanes
      ? { fileId: info.base.fileId, lane: info.base.category }
      : null
  const fallbackFileId = dataFileIds[0]
  const effectiveDefaultDataTarget: DataTarget | null =
    suggestedDataTarget ?? (fallbackFileId ? { fileId: fallbackFileId, lane: Object.keys(filesById[fallbackFileId].behaviourLanes)[0] ?? null } : null)

  const selectedDataFileId =
    selection &&
    selection.resolveFileId === selectedResolveFileId &&
    selection.dataFileId !== null &&
    dataFileIds.includes(selection.dataFileId)
      ? selection.dataFileId
      : (effectiveDefaultDataTarget?.fileId ?? null)
  const selectedDataFile = selectedDataFileId ? filesById[selectedDataFileId] : null
  const dataLaneIds = selectedDataFile ? Object.keys(selectedDataFile.behaviourLanes) : []
  const selectedDataLane =
    selection &&
    selection.resolveFileId === selectedResolveFileId &&
    selection.dataFileId === selectedDataFileId &&
    selection.dataLane !== null &&
    dataLaneIds.includes(selection.dataLane)
      ? selection.dataLane
      : selectedDataFileId === effectiveDefaultDataTarget?.fileId
        ? (effectiveDefaultDataTarget?.lane ?? dataLaneIds[0] ?? null)
        : (dataLaneIds[0] ?? null)

  const mergedLaneId = selectedResolveLane ? deriveMergedLaneId(selectedResolveLane) : null

  const handleSelectResolveFile = (fileId: string) => {
    const file = filesById[fileId]
    const lane = Object.keys(file.behaviourLanes).filter((l) => isResolveLaneId(l) && file.behaviourLanes[l].length > 0)[0] ?? ''
    setSelection(api.id, { resolveFileId: fileId, resolveLane: lane, dataFileId: null, dataLane: null })
  }

  const handleSelectResolveLane = (lane: string) => {
    if (!selectedResolveFileId) return
    setSelection(api.id, { resolveFileId: selectedResolveFileId, resolveLane: lane, dataFileId: null, dataLane: null })
  }

  const handleSelectDataFile = (fileId: string) => {
    if (!selectedResolveFileId || !selectedResolveLane) return
    const lane = Object.keys(filesById[fileId].behaviourLanes)[0] ?? null
    setSelection(api.id, { resolveFileId: selectedResolveFileId, resolveLane: selectedResolveLane, dataFileId: fileId, dataLane: lane })
  }

  const handleSelectDataLane = (lane: string) => {
    if (!selectedResolveFileId || !selectedResolveLane || !selectedDataFileId) return
    setSelection(api.id, { resolveFileId: selectedResolveFileId, resolveLane: selectedResolveLane, dataFileId: selectedDataFileId, dataLane: lane })
  }

  const canMerge = selectedResolveFile !== null && selectedResolveLane !== null && resolveEvents.length > 0 && selectedDataFile !== null && selectedDataLane !== null

  const handleMerge = () => {
    if (!canMerge || !selectedResolveFileId || !selectedDataFile || !selectedDataLane || !mergedLaneId) return
    const dataEvents = selectedDataFile.behaviourLanes[selectedDataLane] ?? []
    const merged = mergeResolvedEvents(dataEvents, resolveEvents)
    writeMergedLane({ fileId: selectedResolveFileId, laneId: mergedLaneId, events: merged })
  }

  return (
    <div className="diff-merge-pane">
      <div className="diff-merge-pane__content">
        {resolveFileIds.length === 0 ? (
          <div className="diff-merge-pane__placeholder">No resolved diffs to merge yet. Resolve some in Diff Resolver first.</div>
        ) : (
          <>
            <div className="diff-merge-pane__section">
              <div className="diff-merge-pane__section-label">Resolve source</div>
              <div className="diff-merge-pane__io-row">
                <select value={selectedResolveFileId ?? ''} onChange={(event) => handleSelectResolveFile(event.target.value)}>
                  {resolveFileIds.map((id) => (
                    <option key={id} value={id}>
                      {filesById[id].csvFileName}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedResolveLane ?? ''}
                  onChange={(event) => handleSelectResolveLane(event.target.value)}
                  disabled={!selectedResolveFile}
                >
                  {resolveLaneIds.map((lane) => (
                    <option key={lane} value={lane}>
                      {laneDisplayLabel(lane)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="diff-merge-pane__hint">
                {resolveEvents.length} resolved event{resolveEvents.length === 1 ? '' : 's'}
              </div>
            </div>

            <div className="diff-merge-pane__section">
              <div className="diff-merge-pane__section-label">Merge into</div>
              <div className="diff-merge-pane__io-row">
                <select value={selectedDataFileId ?? ''} onChange={(event) => handleSelectDataFile(event.target.value)} disabled={dataFileIds.length === 0}>
                  <option value="" disabled>
                    Select file…
                  </option>
                  {dataFileIds.map((id) => (
                    <option key={id} value={id}>
                      {filesById[id].csvFileName}
                    </option>
                  ))}
                </select>
                <select value={selectedDataLane ?? ''} onChange={(event) => handleSelectDataLane(event.target.value)} disabled={!selectedDataFile}>
                  <option value="" disabled>
                    Select lane…
                  </option>
                  {dataLaneIds.map((lane) => (
                    <option key={lane} value={lane}>
                      {laneDisplayLabel(lane)}
                    </option>
                  ))}
                </select>
              </div>
              {dataFileIds.length === 0 && <div className="diff-merge-pane__hint">No imported files loaded to merge into.</div>}
            </div>

            {mergedLaneId && selectedResolveFile && (
              <div className="diff-merge-pane__resolve-target">
                → resolve events overwrite overlapping events in{' '}
                <strong>{selectedDataFile && selectedDataLane ? laneDisplayLabel(selectedDataLane) : 'the selected lane'}</strong>; the result is written
                to <strong>{laneDisplayLabel(mergedLaneId)}</strong>, right here in {selectedResolveFile.csvFileName}.
              </div>
            )}

            <div className="diff-merge-pane__section">
              <button type="button" className="diff-merge-pane__merge-btn" disabled={!canMerge} onClick={handleMerge}>
                Merge
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
