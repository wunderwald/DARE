import { useMemo, useState } from 'react'
import { useExportDialogStore } from '../../store/exportDialogStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { LoadedFile } from '../../store/timelineStore'
import { usePlaybackStore } from '../../store/playbackStore'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import { runJsonExport } from '../../store/exportAnnotations'
import type { ExportTimeFormat } from '../../store/exportAnnotations'
import '../ImportCsvDialog/ImportCsvDialog.css'
import './ExportJsonDialog.css'

function laneKey(fileId: string, laneId: string): string {
  return `${fileId}:${laneId}`
}

interface FileLaneGroup {
  fileId: string
  file: LoadedFile
  laneIds: string[]
}

export function ExportJsonDialog() {
  const isOpen = useExportDialogStore((state) => state.isOpen)
  // Returning null (rather than hiding via CSS) unmounts the content below whenever the
  // dialog closes, so every fresh open starts from scratch — same "no stale draft state"
  // guarantee the import dialogs get from being keyed by pendingFile.name, just without
  // needing a key here since there's no varying identity to key on.
  if (!isOpen) return null
  return <ExportJsonDialogContent />
}

function ExportJsonDialogContent() {
  const close = useExportDialogStore((state) => state.close)
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const videoFileName = usePlaybackStore((state) => state.videoFileName)
  const fps = usePlaybackStore((state) => state.fps)
  const duration = usePlaybackStore((state) => state.duration)

  // Every loaded file (diff/resolve files included — same parity with what Timeline/Data
  // Sheet show as lane groups, not IOPane's own narrower "real files" Files list) and every
  // one of its lanes (behaviour categories, plus 'tracking' if present).
  const groups = useMemo<FileLaneGroup[]>(
    () =>
      fileOrder.map((fileId) => {
        const file = filesById[fileId]
        return { fileId, file, laneIds: [...Object.keys(file.behaviourLanes), ...(file.trackingEvents !== null ? ['tracking'] : [])] }
      }),
    [fileOrder, filesById],
  )

  const [selectedLaneKeys, setSelectedLaneKeys] = useState<Set<string>>(
    () => new Set(groups.flatMap((group) => group.laneIds.map((laneId) => laneKey(group.fileId, laneId)))),
  )
  const [timeFormat, setTimeFormat] = useState<ExportTimeFormat>('ms')
  const [structure, setStructure] = useState<'combined' | 'perFile'>('combined')

  const toggleLane = (fileId: string, laneId: string) =>
    setSelectedLaneKeys((current) => {
      const next = new Set(current)
      const key = laneKey(fileId, laneId)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const toggleFile = (group: FileLaneGroup, checkAll: boolean) =>
    setSelectedLaneKeys((current) => {
      const next = new Set(current)
      for (const laneId of group.laneIds) {
        const key = laneKey(group.fileId, laneId)
        if (checkAll) next.add(key)
        else next.delete(key)
      }
      return next
    })

  const selectedFiles = groups
    .map((group) => ({ file: group.file, laneIds: group.laneIds.filter((laneId) => selectedLaneKeys.has(laneKey(group.fileId, laneId))) }))
    .filter((entry) => entry.laneIds.length > 0)

  const canExport = selectedFiles.length > 0
  const multipleFilesSelected = selectedFiles.length > 1
  // Frame numbers need the video's own master frame axis (see buildMasterFrames), which
  // only exists once a video with a known fps/duration is loaded — without one, "frames"/
  // "both" would silently fall back to every event's stale frameStart/frameEnd instead.
  const frameDataAvailable = fps > 0 && duration > 0

  const handleExport = () => {
    if (!canExport) return
    runJsonExport({
      files: selectedFiles,
      timeFormat,
      structure: multipleFilesSelected ? structure : 'combined',
      videoFileName,
      fps,
      duration,
    })
    close()
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">Export JSON</h2>
        </div>

        <div className="import-dialog__step">
          {groups.length === 0 ? (
            <div className="import-dialog__banner import-dialog__banner--error">No files loaded — nothing to export.</div>
          ) : (
            <section className="import-dialog__section">
              <h3 className="import-dialog__section-title">Files &amp; categories</h3>
              <div className="export-dialog__file-tree">
                {groups.map((group) => {
                  const fileLaneKeys = group.laneIds.map((laneId) => laneKey(group.fileId, laneId))
                  const checkedCount = fileLaneKeys.filter((key) => selectedLaneKeys.has(key)).length
                  const allChecked = checkedCount > 0 && checkedCount === fileLaneKeys.length
                  const someChecked = checkedCount > 0 && !allChecked
                  return (
                    <div key={group.fileId} className="export-dialog__file-group">
                      <label className="import-dialog__checkbox-row">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          ref={(element) => {
                            if (element) element.indeterminate = someChecked
                          }}
                          onChange={() => toggleFile(group, !allChecked)}
                        />
                        <strong>{group.file.csvFileName}</strong>
                      </label>
                      <div className="export-dialog__lane-list">
                        {group.laneIds.map((laneId) => (
                          <label key={laneId} className="import-dialog__checkbox-row">
                            <input
                              type="checkbox"
                              checked={selectedLaneKeys.has(laneKey(group.fileId, laneId))}
                              onChange={() => toggleLane(group.fileId, laneId)}
                            />
                            {laneDisplayLabel(laneId)}
                          </label>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Time format</h3>
            <div className="export-dialog__radio-group">
              <label className="import-dialog__checkbox-row">
                <input type="radio" name="export-time-format" checked={timeFormat === 'ms'} onChange={() => setTimeFormat('ms')} />
                Milliseconds
              </label>
              <label className="import-dialog__checkbox-row">
                <input
                  type="radio"
                  name="export-time-format"
                  checked={timeFormat === 'frames'}
                  disabled={!frameDataAvailable}
                  onChange={() => setTimeFormat('frames')}
                />
                Frames
              </label>
              <label className="import-dialog__checkbox-row">
                <input
                  type="radio"
                  name="export-time-format"
                  checked={timeFormat === 'both'}
                  disabled={!frameDataAvailable}
                  onChange={() => setTimeFormat('both')}
                />
                Both
              </label>
            </div>
            {!frameDataAvailable && (
              <p className="import-dialog__hint">
                Frame numbers need a loaded video with a known frame rate — only milliseconds is available right now.
              </p>
            )}
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Output file structure</h3>
            <div className="export-dialog__radio-group">
              <label className="import-dialog__checkbox-row">
                <input
                  type="radio"
                  name="export-structure"
                  checked={structure === 'combined' || !multipleFilesSelected}
                  disabled={!multipleFilesSelected}
                  onChange={() => setStructure('combined')}
                />
                One combined JSON file
              </label>
              <label className="import-dialog__checkbox-row">
                <input
                  type="radio"
                  name="export-structure"
                  checked={structure === 'perFile' && multipleFilesSelected}
                  disabled={!multipleFilesSelected}
                  onChange={() => setStructure('perFile')}
                />
                One JSON file per selected file
              </label>
            </div>
            {!multipleFilesSelected && <p className="import-dialog__hint">Only one file is selected — nothing to split.</p>}
          </section>
        </div>

        <div className="import-dialog__footer">
          <div className="import-dialog__actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="button" disabled={!canExport} onClick={handleExport}>
              Export
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
