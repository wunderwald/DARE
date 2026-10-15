import { useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useTimelineStore } from '../../store/timelineStore'
import { usePlaybackStore } from '../../store/playbackStore'
import { parseAnnotationCsv } from '../TimelinePane/annotationCsv'
import { exportEventsJson, exportExtendedCsv } from '../../store/exportAnnotations'
import './IOPane.css'

// The single home for loading/exporting data — previously duplicated between
// TimelinePane/DataSheetPane (CSV picker + export buttons) and VideoPane (video picker).
export function IOPane() {
  const csvFileInputRef = useRef<HTMLInputElement>(null)
  const videoFileInputRef = useRef<HTMLInputElement>(null)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)
  const videoFileName = usePlaybackStore((state) => state.videoFileName)
  const setVideoFile = usePlaybackStore((state) => state.setVideoFile)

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
          <span className="io-pane__filename">{csvFileName ?? 'No events loaded'}</span>
          <input ref={csvFileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleCsvChange} />
        </div>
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
