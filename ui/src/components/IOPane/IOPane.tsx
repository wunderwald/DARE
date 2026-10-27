import { useEffect, useMemo, useRef } from 'react'
import type { ChangeEvent, SVGProps } from 'react'
import { useTimelineStore } from '../../store/timelineStore'
import { usePlaybackStore } from '../../store/playbackStore'
import { useBoundingBoxStore } from '../../store/boundingBoxStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { EventLane } from '../../store/eventDetailsStore'
import type { FileTags } from '../../types/annotation'
import { peekCsvHeaders } from '../../utils/csvImport/csvTable'
import { exportEventsJson, exportExtendedCsv } from '../../store/exportAnnotations'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import './IOPane.css'

interface FileEntry {
  id: string
  name: string
  tags: FileTags
  hasTrackingData: boolean
  categories: string[]
}

function CategoriesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="3" y="4" width="6" height="6" rx="1" />
      <rect x="11" y="4" width="6" height="6" rx="1" />
      <rect x="3" y="12" width="6" height="4" rx="1" />
      <rect x="11" y="12" width="6" height="4" rx="1" />
    </svg>
  )
}

function BoundingBoxIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 7V4h3" />
      <path d="M13 4h3v3" />
      <path d="M16 13v3h-3" />
      <path d="M7 16H4v-3" />
    </svg>
  )
}

function TrashIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M2.5 6h15" />
      <path d="M7.5 6V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M4.5 6l.8 12a1 1 0 0 0 1 .9h7.4a1 1 0 0 0 1-.9l.8-12" />
      <path d="M8 9v6M12 9v6" />
    </svg>
  )
}

// The single home for loading/exporting data — previously duplicated between
// TimelinePane/DataSheetPane (CSV picker + export buttons) and VideoPane (video picker +
// bounding-box controls).
export function IOPane() {
  const csvFileInputRef = useRef<HTMLInputElement>(null)
  const loopyFileInputRef = useRef<HTMLInputElement>(null)
  const solomonFileInputRef = useRef<HTMLInputElement>(null)
  const videoFileInputRef = useRef<HTMLInputElement>(null)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const columnMapping = useTimelineStore((state) => state.columnMapping)
  const behaviourLanes = useTimelineStore((state) => state.behaviourLanes)
  const tags = useTimelineStore((state) => state.tags)
  const unloadAnnotations = useTimelineStore((state) => state.unloadAnnotations)
  const videoUrl = usePlaybackStore((state) => state.videoUrl)
  const videoFileName = usePlaybackStore((state) => state.videoFileName)
  const setVideoFile = usePlaybackStore((state) => state.setVideoFile)
  const bboxSourceFileId = useBoundingBoxStore((state) => state.sourceFileId)
  const bboxLane = useBoundingBoxStore((state) => state.lane)
  const setBboxSource = useBoundingBoxStore((state) => state.setSource)
  const setBboxLane = useBoundingBoxStore((state) => state.setLane)
  const openImportDialog = useImportDialogStore((state) => state.open)

  // Only one file can ever be loaded today, so this list has at most one entry — but it's
  // a list (not a single optional record) so the Files section below is already shaped
  // for the coming multi-file overhaul. categories mirrors the column/lane set
  // DataSheetPane and TimelinePane group under this same file (see ColumnGroup/LaneGroup
  // there) — fixed to Behaviour (+ Tracking if the file declared it) for now, but variable
  // per file once "Modify columns" actually does something.
  const files = useMemo<FileEntry[]>(() => {
    if (!csvFileName || !columnMapping || !tags) return []
    const hasTrackingData = columnMapping.tracking !== null
    return [
      {
        id: csvFileName,
        name: csvFileName,
        tags,
        hasTrackingData,
        categories: [...Object.keys(behaviourLanes).map(laneDisplayLabel), ...(hasTrackingData ? ['Tracking'] : [])],
      },
    ]
  }, [csvFileName, columnMapping, behaviourLanes, tags])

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
  const handlePickLoopy = () => loopyFileInputRef.current?.click()
  const handlePickSolomon = () => solomonFileInputRef.current?.click()

  const openFileForImport = async (file: File, kind: 'csv' | 'loopy' | 'solomon') => {
    try {
      const text = await file.text()
      openImportDialog({ name: file.name, text, headers: peekCsvHeaders(text), kind })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      window.alert(`Could not read "${file.name}": ${message}`)
    }
  }

  const handleCsvChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) openFileForImport(file, 'csv')
  }

  const handleLoopyChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) openFileForImport(file, 'loopy')
  }

  const handleSolomonChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) openFileForImport(file, 'solomon')
  }

  // TODO(loading overhaul): unloads the one CSV outright, since that's all the store can
  // hold today — once multiple files are loadable this needs to unload specifically the
  // file matching `fileId`, not the whole store.
  const handleUnloadFile = (_fileId: string) => unloadAnnotations()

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
          <button
            type="button"
            onClick={handlePickCsv}
            disabled={videoUrl === null}
            title={videoUrl === null ? 'Load a video before importing a CSV' : undefined}
          >
            Open CSV…
          </button>
          <input ref={csvFileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleCsvChange} />
        </div>
        <div className="io-pane__row">
          <button
            type="button"
            onClick={handlePickLoopy}
            disabled={videoUrl === null}
            title={videoUrl === null ? 'Load a video before importing a CSV' : undefined}
          >
            Open Loopy CSV…
          </button>
          <input ref={loopyFileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleLoopyChange} />
        </div>
        <div className="io-pane__row">
          <button
            type="button"
            onClick={handlePickSolomon}
            disabled={videoUrl === null}
            title={videoUrl === null ? 'Load a video before importing a CSV' : undefined}
          >
            Open Solomon Coder CSV…
          </button>
          <input ref={solomonFileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleSolomonChange} />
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
                      <span className="io-pane__file-tag">{file.tags.format}</span>
                      <span className="io-pane__file-tag">{file.tags.provenance}</span>
                    </div>
                    <button
                      type="button"
                      className="io-pane__file-delete"
                      title="Unload this file"
                      aria-label="Unload this file"
                      onClick={() => handleUnloadFile(file.id)}
                    >
                      <TrashIcon />
                    </button>
                  </div>

                  <div className="io-pane__file-group">
                    <CategoriesIcon className="io-pane__file-group-icon" />
                    <span className="io-pane__file-category-count">
                      {file.categories.length} data {file.categories.length === 1 ? 'category' : 'categories'}
                    </span>
                    <button type="button" disabled title="Not implemented yet">
                      Manage
                    </button>
                  </div>

                  {file.hasTrackingData && (
                    <div className="io-pane__file-group">
                      <BoundingBoxIcon className="io-pane__file-group-icon" />
                      <button
                        type="button"
                        className={
                          isBoundingBoxSource
                            ? 'io-pane__file-bbox-toggle io-pane__file-bbox-toggle--active'
                            : 'io-pane__file-bbox-toggle'
                        }
                        onClick={() => setBboxSource(isBoundingBoxSource ? null : file.id)}
                      >
                        Show bounding boxes
                      </button>
                      {isBoundingBoxSource && (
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
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="io-pane__section">
        <div className="io-pane__section-label">Export</div>
        <div className="io-pane__row">
          <button
            type="button"
            disabled={frames.length === 0 || tags?.format === 'loopy' || tags?.format === 'solomon'}
            title={
              // Both formats can now produce an arbitrary number of independently-named
              // lanes (one per Loopy category / per checked Solomon column) — Extended
              // CSV's format only has room for one fixed "behaviour" column set, so it
              // can't represent either.
              tags?.format === 'loopy'
                ? "Not available for Loopy imports — events aren't 1:1 with source rows"
                : tags?.format === 'solomon'
                  ? 'Not available for Solomon Coder imports — this file may have more than one category'
                  : undefined
            }
            onClick={exportExtendedCsv}
          >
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
