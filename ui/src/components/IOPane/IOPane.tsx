import { useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useTimelineStore } from '../../store/timelineStore'
import { parseAnnotationCsv } from '../TimelinePane/annotationCsv'
import { exportEventsJson, exportExtendedCsv } from '../../store/exportAnnotations'
import './IOPane.css'

// The single home for loading/exporting annotation data — previously duplicated between
// TimelinePane and DataSheetPane (both had their own "Open CSV…" picker and export
// buttons acting on the same timelineStore).
export function IOPane() {
  const fileInputRef = useRef<HTMLInputElement>(null)

  const csvFileName = useTimelineStore((state) => state.csvFileName)
  const frames = useTimelineStore((state) => state.frames)
  const loadAnnotations = useTimelineStore((state) => state.loadAnnotations)

  const handlePickCsv = () => fileInputRef.current?.click()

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

  return (
    <div className="io-pane">
      <div className="io-pane__section">
        <div className="io-pane__section-label">Import</div>
        <div className="io-pane__row">
          <button type="button" onClick={handlePickCsv}>
            Open CSV…
          </button>
          <span className="io-pane__filename">{csvFileName ?? 'No events loaded'}</span>
          <input ref={fileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleCsvChange} />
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
