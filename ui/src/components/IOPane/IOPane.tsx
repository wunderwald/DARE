import { useEffect, useMemo, useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useTimelineStore } from '../../store/timelineStore'
import { usePlaybackStore } from '../../store/playbackStore'
import { useBoundingBoxStore } from '../../store/boundingBoxStore'
import type { EventLane } from '../../store/eventDetailsStore'
import { parseAnnotationCsv } from '../TimelinePane/annotationCsv'
import { exportEventsJson, exportExtendedCsv } from '../../store/exportAnnotations'
import './IOPane.css'

interface FileEntry {
  id: string
  name: string
  tags: string[]
  hasTrackingData: boolean
}

// The single home for loading/exporting data — previously duplicated between
// TimelinePane/DataSheetPane (CSV picker + export buttons) and VideoPane (video picker +
// bounding-box controls).
export function IOPane() {
  const csvFileInputRef = useRef<HTMLInputElement>(null)
  const videoFileInputRef = useRef<HTMLInputElement>(null)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)
  const videoFileName = usePlaybackStore((state) => state.videoFileName)
  const setVideoFile = usePlaybackStore((state) => state.setVideoFile)
  const bboxSourceFileId = useBoundingBoxStore((state) => state.sourceFileId)
  const bboxLane = useBoundingBoxStore((state) => state.lane)
  const setBboxSource = useBoundingBoxStore((state) => state.setSource)
  const setBboxLane = useBoundingBoxStore((state) => state.setLane)

  // Only one file can ever be loaded today, so this list has at most one entry — but it's
  // a list (not a single optional record) so the Files section below is already shaped
  // for the coming multi-file overhaul.
  //
  // TODO(loading overhaul): hasTrackingData is hardcoded true because every file loaded
  // today is assumed to include tracking events. Once loading supports multiple files,
  // this needs to become something the user declares per file at load time instead.
  const files = useMemo<FileEntry[]>(
    () => (csvFileName ? [{ id: csvFileName, name: csvFileName, tags: ['csv'], hasTrackingData: true }] : []),
    [csvFileName],
  )

  // The very first file ever loaded auto-activates as the bounding-box source (there's
  // nothing else it could conflict with yet). Loading a replacement file afterward does
  // NOT carry activation over to it — instead, since its id no longer matches whatever
  // was active, that stale reference just gets cleared, leaving the new file deactivated
  // until the user turns it on again via its own "Show bounding boxes" button.
  const previousCsvFileNameRef = useRef<string | null>(null)
  useEffect(() => {
    const previousCsvFileName = previousCsvFileNameRef.current
    previousCsvFileNameRef.current = csvFileName

    if (previousCsvFileName === null && csvFileName !== null) {
      setBboxSource(csvFileName)
    } else if (bboxSourceFileId !== null && bboxSourceFileId !== csvFileName) {
      setBboxSource(null)
    }
  }, [csvFileName, bboxSourceFileId, setBboxSource])

  const handlePickCsv = () => csvFileInputRef.current?.click()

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

  const handlePickVideo = () => videoFileInputRef.current?.click()

  const handleVideoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) setVideoFile(file)
  }

  return (
    <div className="io-pane">
      <div className="io-pane__section">
        <div className="io-pane__section-label">Import</div>
        <div className="io-pane__row">
          <button type="button" onClick={handlePickVideo}>
            Open Video…
          </button>
          <span className="io-pane__filename">{videoFileName ?? 'No video loaded'}</span>
          <input ref={videoFileInputRef} type="file" accept="video/*" hidden onChange={handleVideoChange} />
        </div>
        <div className="io-pane__row">
          <button type="button" onClick={handlePickCsv}>
            Open CSV…
          </button>
          <input ref={csvFileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleCsvChange} />
        </div>
        <div className="io-pane__row">
          <button type="button" disabled title="Not implemented yet">
            Open Sensor Data…
          </button>
        </div>
      </div>

      <div className="io-pane__section">
        <div className="io-pane__section-label">Files</div>
        {files.length === 0 ? (
          <div className="io-pane__files-empty">No files loaded</div>
        ) : (
          <div className="io-pane__files">
            {files.map((file) => {
              const isBoundingBoxSource = bboxSourceFileId === file.id
              return (
                <div key={file.id} className="io-pane__file-row">
                  <div className="io-pane__file-group">
                    <span className="io-pane__file-name">{file.name}</span>
                    <div className="io-pane__file-tags">
                      {file.tags.map((tag) => (
                        <span key={tag} className="io-pane__file-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="io-pane__file-group">
                    <button type="button" disabled title="Not implemented yet">
                      Modify columns
                    </button>
                  </div>

                  <div className="io-pane__file-group">
                    <button
                      type="button"
                      className={
                        isBoundingBoxSource
                          ? 'io-pane__file-bbox-toggle io-pane__file-bbox-toggle--active'
                          : 'io-pane__file-bbox-toggle'
                      }
                      disabled={!file.hasTrackingData}
                      title={file.hasTrackingData ? undefined : 'No tracking data in this file'}
                      onClick={() => setBboxSource(isBoundingBoxSource ? null : file.id)}
                    >
                      Show bounding boxes
                    </button>
                    {file.hasTrackingData && isBoundingBoxSource && (
                      <select
                        className="io-pane__file-hover-info"
                        value={bboxLane}
                        onChange={(event) => setBboxLane(event.target.value as EventLane)}
                        title="Which category's data to show when hovering a bounding box"
                      >
                        <option value="tracking">Tracking</option>
                        <option value="behaviour">Behaviour</option>
                      </select>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="io-pane__section">
        <div className="io-pane__section-label">Export</div>
        <div className="io-pane__row">
          <button type="button" disabled={frames.length === 0} onClick={exportExtendedCsv}>
            Extended CSV
          </button>
          <button type="button" disabled={frames.length === 0} onClick={exportEventsJson}>
            JSON Events
          </button>
        </div>
      </div>
    </div>
  )
}
