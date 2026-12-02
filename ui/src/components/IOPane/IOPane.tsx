import { useEffect, useMemo, useRef } from 'react'
import type { ChangeEvent, SVGProps } from 'react'
import { isTrackingFile, useTimelineStore } from '../../store/timelineStore'
import { usePlaybackStore } from '../../store/playbackStore'
import { useBoundingBoxStore } from '../../store/boundingBoxStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import { useExportDialogStore } from '../../store/exportDialogStore'
import type { FileTags } from '../../types/annotation'
import { peekCsvHeaders } from '../../utils/csvImport/csvTable'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import './IOPane.css'

interface FileEntry {
  id: string
  name: string
  tags: FileTags
  hasTrackingData: boolean
  categories: string[]
}

/** One choice in a tracking file's "hover card shows…" dropdown. */
interface CardSourceOption {
  value: string
  label: string
}

/** The dropdown's value for "the tracking file's own data" — every other value is
 * `${fileId}:${laneId}` (file ids are UUIDs, so the first ':' always splits correctly). */
const TRACKING_CARD_VALUE = 'tracking'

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
  const trackingFileInputRef = useRef<HTMLInputElement>(null)
  const videoFileInputRef = useRef<HTMLInputElement>(null)

  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const unloadAnnotations = useTimelineStore((state) => state.unloadAnnotations)
  const videoUrl = usePlaybackStore((state) => state.videoUrl)
  const videoFileName = usePlaybackStore((state) => state.videoFileName)
  const setVideoFile = usePlaybackStore((state) => state.setVideoFile)
  const bboxSourceFileId = useBoundingBoxStore((state) => state.sourceFileId)
  const cardSource = useBoundingBoxStore((state) => state.cardSource)
  const setBboxSource = useBoundingBoxStore((state) => state.setSource)
  const setCardSource = useBoundingBoxStore((state) => state.setCardSource)
  const openImportDialog = useImportDialogStore((state) => state.open)
  const openExportDialog = useExportDialogStore((state) => state.open)

  // One row per currently loaded file — categories mirrors the column/lane set
  // DataSheetPane and TimelinePane group under that same file (see ColumnGroup/LaneGroup
  // there). Two loaded files can share a csvFileName (e.g. two raters' copies of the same
  // export) — disambiguated in the displayed name with a short id suffix when that happens.
  // Computed diff "files" (file.diffInfo set) are excluded — those get their own list at
  // the bottom of the Diff Source pane instead.
  const files = useMemo<FileEntry[]>(() => {
    const realFileOrder = fileOrder.filter((id) => filesById[id].diffInfo === undefined)
    const nameCounts = new Map<string, number>()
    for (const id of realFileOrder) {
      const name = filesById[id].csvFileName
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
    }
    return realFileOrder.map((id) => {
      const file = filesById[id]
      const hasTrackingData = file.trackingEvents !== null
      const isDuplicateName = (nameCounts.get(file.csvFileName) ?? 0) > 1
      return {
        id,
        name: isDuplicateName ? `${file.csvFileName} (${id.slice(0, 6)})` : file.csvFileName,
        tags: file.tags,
        hasTrackingData,
        categories: [...Object.keys(file.behaviourLanes).map(laneDisplayLabel), ...(hasTrackingData ? ['Tracking'] : [])],
      }
    })
  }, [fileOrder, filesById])

  // What a bounding box's hover card can show: the tracking file's own data, or the event
  // at the current time in any behaviour lane of any other loaded (non-diff) file.
  const cardSourceOptions = useMemo<CardSourceOption[]>(() => {
    const options: CardSourceOption[] = [{ value: TRACKING_CARD_VALUE, label: 'Tracking' }]
    for (const entry of files) {
      const file = filesById[entry.id]
      if (isTrackingFile(file)) continue
      for (const lane of Object.keys(file.behaviourLanes)) {
        options.push({ value: `${entry.id}:${lane}`, label: `${entry.name} · ${laneDisplayLabel(lane)}` })
      }
    }
    return options
  }, [files, filesById])

  const cardSourceValue = cardSource ? `${cardSource.fileId}:${cardSource.lane}` : TRACKING_CARD_VALUE
  const handleCardSourceChange = (value: string) => {
    if (value === TRACKING_CARD_VALUE) {
      setCardSource(null)
      return
    }
    const separator = value.indexOf(':')
    setCardSource({ fileId: value.slice(0, separator), lane: value.slice(separator + 1) })
  }

  // The first newly-loaded file with tracking data auto-activates as the bounding-box
  // source, but only if nothing is the source yet — loading more files afterward never
  // changes an already-set source. Unloading the active source's file clears it back to
  // null (same clearing logic as before, just checking "does this id still exist" instead
  // of "does it still equal the one loaded file").
  const previousFileOrderRef = useRef<string[]>([])
  useEffect(() => {
    const previousFileOrder = previousFileOrderRef.current
    previousFileOrderRef.current = fileOrder
    const newFileIds = fileOrder.filter((id) => !previousFileOrder.includes(id))

    if (bboxSourceFileId === null) {
      const firstNewWithTracking = newFileIds.find((id) => filesById[id]?.trackingEvents !== null)
      if (firstNewWithTracking) setBboxSource(firstNewWithTracking)
    } else if (!filesById[bboxSourceFileId]) {
      setBboxSource(null)
    }

    // Same for the hover card's behaviour source: falls back to the tracking data once its
    // file (or lane) is gone.
    if (cardSource && !(cardSource.lane in (filesById[cardSource.fileId]?.behaviourLanes ?? {}))) {
      setCardSource(null)
    }
  }, [fileOrder, filesById, bboxSourceFileId, setBboxSource, cardSource, setCardSource])

  const handlePickCsv = () => csvFileInputRef.current?.click()
  const handlePickLoopy = () => loopyFileInputRef.current?.click()
  const handlePickSolomon = () => solomonFileInputRef.current?.click()
  const handlePickTracking = () => trackingFileInputRef.current?.click()

  const openFileForImport = async (file: File, kind: 'csv' | 'loopy' | 'solomon' | 'tracking') => {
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

  const handleTrackingChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) openFileForImport(file, 'tracking')
  }

  const handleUnloadFile = (fileId: string) => unloadAnnotations(fileId)

  const handlePickVideo = () => videoFileInputRef.current?.click()

  const handleVideoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) setVideoFile(file)
  }

  return (
    <div className="io-pane">
      {/* The padding lives here, one level in from the scrolling root — Chromium doesn't
          reliably include a scroll container's own bottom padding in its scrollable area,
          so the last row ends up clipped right at the edge; a plain content wrapper inside
          the scroller (whose own padding is just an ordinary child box) doesn't have that
          problem. */}
      <div className="io-pane__content">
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
            <button
              type="button"
              onClick={handlePickTracking}
              disabled={videoUrl === null}
              title={videoUrl === null ? 'Load a video before importing a CSV' : 'Bounding boxes, one row per sampled frame'}
            >
              Open Tracking CSV…
            </button>
            <input ref={trackingFileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleTrackingChange} />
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
                        {file.categories.length} event {file.categories.length === 1 ? 'category' : 'categories'}
                      </span>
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
                            value={cardSourceValue}
                            onChange={(event) => handleCardSourceChange(event.target.value)}
                            title="Which data to show when hovering a bounding box"
                          >
                            {cardSourceOptions.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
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
            {/* fileOrder.length, not files.length — the export dialog offers every loaded
                file (diff/resolve ones included), not just IOPane's own "real files" list. */}
            <button type="button" disabled={fileOrder.length === 0} onClick={openExportDialog}>
              Export JSON…
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
