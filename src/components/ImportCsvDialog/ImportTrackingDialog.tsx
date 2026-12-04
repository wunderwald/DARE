import { useMemo, useState } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ProvenanceTag, TimeUnit, TrackingColumnMapping } from '../../types/annotation'
import { emptyTrackingColumnMapping, missingTrackingMappingColumns } from '../../utils/csvImport/columnMapping'
import { TRACKING_FACTORY_PRESETS, findMatchingTrackingPreset } from '../../utils/csvImport/importPresets'
import { importTracking } from '../../utils/csvImport/loadTracking'
import { parseTrackingCsv } from '../../utils/csvImport/trackingAnnotationParser'
import { ColumnSelect } from './ColumnSelect'
import { TagList } from './TagList'
import './ImportCsvDialog.css'

const KEY_HELP = 'Rows with the same value in a row become one tracking event, including rows without a bounding box (e.g. "absent").'
const CATEGORICAL_HELP = 'Stays the same for a whole event. When its value changes, the event splits into two.'
const LIST_HELP = 'Semicolon-separated lists, e.g. "feral;kin;yolo". Stays the same for a whole event. When the list changes, the event splits into two.'
const NUMERICAL_HELP = 'Can change frame by frame within one event. Shown as a small graph over time, does not split events.'

const TIME_UNIT_OPTIONS: { value: TimeUnit; label: string }[] = [
  { value: 'seconds', label: 'Seconds' },
  { value: 'milliseconds', label: 'Milliseconds' },
  { value: 'timecode', label: 'Timecode (HH:MM:SS)' },
  { value: 'frames', label: 'Frames (video frame rate)' },
]

function formatSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

// A `key`'d inner component, same reasoning as the other import dialogs: a fresh file gets
// a fresh mount so draft state never carries over from whatever was open before.
export function ImportTrackingDialog() {
  const pendingFile = useImportDialogStore((state) => state.pendingFile)
  if (!pendingFile || pendingFile.kind !== 'tracking') return null
  return <ImportTrackingDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function ImportTrackingDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const videoFps = usePlaybackStore((state) => state.fps)
  const { headers, text } = pendingFile

  const matchedPreset = useMemo(() => findMatchingTrackingPreset(headers), [headers])
  const [mapping, setMapping] = useState<TrackingColumnMapping>(() => matchedPreset?.mapping ?? emptyTrackingColumnMapping())
  const [selectedPresetName, setSelectedPresetName] = useState(matchedPreset?.name ?? TRACKING_FACTORY_PRESETS[0].name)
  const [provenance, setProvenance] = useState<ProvenanceTag>('ai-generated')

  const applyPreset = (name: string) => {
    const preset = TRACKING_FACTORY_PRESETS.find((p) => p.name === name)
    if (!preset) return
    setSelectedPresetName(name)
    setMapping(preset.mapping)
  }

  const setTimeColumn = (value: string) => setMapping((m) => ({ ...m, timeColumn: value }))
  const setTimeUnit = (value: TimeUnit) => setMapping((m) => ({ ...m, timeUnit: value }))
  const setKeyColumn = (value: string) => setMapping((m) => ({ ...m, keyColumn: value }))
  const setCoord = (index: 0 | 1 | 2 | 3, value: string) =>
    setMapping((m) => {
      const bboxColumns = [...m.bboxColumns] as [string, string, string, string]
      bboxColumns[index] = value
      return { ...m, bboxColumns }
    })
  const setSentinel = (value: string) => setMapping((m) => ({ ...m, noDetectionSentinel: value === '' ? undefined : value }))
  const addCategorical = (c: string) => setMapping((m) => ({ ...m, categoricalColumns: [...m.categoricalColumns, c] }))
  const removeCategorical = (c: string) => setMapping((m) => ({ ...m, categoricalColumns: m.categoricalColumns.filter((x) => x !== c) }))
  const addList = (c: string) => setMapping((m) => ({ ...m, listColumns: [...(m.listColumns ?? []), c] }))
  const removeList = (c: string) => setMapping((m) => ({ ...m, listColumns: (m.listColumns ?? []).filter((x) => x !== c) }))
  const addNumerical = (c: string) => setMapping((m) => ({ ...m, numericalColumns: [...m.numericalColumns, c] }))
  const removeNumerical = (c: string) => setMapping((m) => ({ ...m, numericalColumns: m.numericalColumns.filter((x) => x !== c) }))

  // Every header except those already doing structural duty (time, key, coordinates) or
  // already tagged on one of the other lists.
  const structural = new Set([mapping.timeColumn, mapping.keyColumn, ...mapping.bboxColumns])
  const listColumns = mapping.listColumns ?? []
  const optionsExcluding = (...taken: string[][]) => headers.filter((h) => !structural.has(h) && !taken.some((columns) => columns.includes(h)))
  const categoricalOptions = optionsExcluding(listColumns, mapping.numericalColumns)
  const listOptions = optionsExcluding(mapping.categoricalColumns, mapping.numericalColumns)
  const numericalOptions = optionsExcluding(mapping.categoricalColumns, listColumns)

  const missingColumns = useMemo(() => missingTrackingMappingColumns(mapping, headers), [mapping, headers])
  const missingColumnSet = useMemo(() => new Set(missingColumns.map((c) => c.trim().toLowerCase())), [missingColumns])
  const isMissing = (value: string) => value !== '' && missingColumnSet.has(value.trim().toLowerCase())

  const fieldsComplete = mapping.timeColumn !== '' && mapping.keyColumn !== '' && mapping.bboxColumns.every((c) => c !== '')

  // Parsed once for the preview; "Import" re-parses through importTracking, same as the CSV
  // dialog's commit path. Only attempted once every role is filled and present.
  const parsed = useMemo(() => {
    if (!fieldsComplete || missingColumns.length > 0) return null
    try {
      return parseTrackingCsv(text, mapping, videoFps)
    } catch {
      return null
    }
  }, [text, mapping, videoFps, fieldsComplete, missingColumns])

  // Event count per key value, e.g. "sam3: 12, absent: 5" — sorted by count, most common first.
  const eventCountsByKey = useMemo(() => {
    const counts = new Map<string, number>()
    for (const event of parsed?.trackingEvents ?? []) counts.set(event.key, (counts.get(event.key) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [parsed])
  const framesWithBox = useMemo(() => parsed?.frames.filter((frame) => frame.tracking?.bbox).length ?? 0, [parsed])

  const csvExtent = parsed && parsed.frames.length > 0 ? parsed.frames[parsed.frames.length - 1].timeS : 0
  // Half a second of slack so float rounding on either side doesn't trip a spurious warning.
  const durationMismatch =
    parsed && videoDuration > 0 && csvExtent > 0
      ? csvExtent < videoDuration - 0.5
        ? 'shorter'
        : csvExtent > videoDuration + 0.5
          ? 'longer'
          : null
      : null

  const canImport = fieldsComplete && missingColumns.length === 0 && parsed !== null

  const handleConfirm = () => {
    if (!canImport) return
    importTracking(pendingFile.name, text, mapping, provenance)
    close()
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">Import Tracking CSV</h2>
          <span className="import-dialog__filename">{pendingFile.name}</span>
        </div>

        <div className="import-dialog__step">
          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Preset</h3>
            <div className="import-dialog__field-row">
              <select aria-label="Factory presets" value={selectedPresetName} onChange={(e) => applyPreset(e.target.value)}>
                {TRACKING_FACTORY_PRESETS.map((preset) => (
                  <option key={preset.name} value={preset.name}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </div>
            <p className="import-dialog__hint">One row per sampled video frame, with one bounding box per row.</p>
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Time</h3>
            <div className="import-dialog__field-row-pair">
              <div className="import-dialog__field-row">
                <label>Time column</label>
                <ColumnSelect headers={headers} value={mapping.timeColumn} onChange={setTimeColumn} isMissing={isMissing} />
              </div>
              <div className="import-dialog__field-row">
                <label>Unit</label>
                <select value={mapping.timeUnit} onChange={(e) => setTimeUnit(e.target.value as TimeUnit)}>
                  {TIME_UNIT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value} disabled={option.value === 'frames' && videoFps <= 0}>
                      {option.label}
                      {option.value === 'frames' && videoFps <= 0 ? ' — video frame rate unknown' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Bounding box</h3>
            <div className="import-dialog__field-row">
              <label>Coordinates (x0, y0, x1, y1)</label>
              <div className="import-dialog__coords">
                {([0, 1, 2, 3] as const).map((index) => (
                  <ColumnSelect
                    key={index}
                    headers={headers}
                    value={mapping.bboxColumns[index]}
                    onChange={(value) => setCoord(index, value)}
                    isMissing={isMissing}
                    placeholder="…"
                  />
                ))}
              </div>
            </div>
            <div className="import-dialog__field-row">
              <label>"No box" value</label>
              <input
                type="text"
                value={mapping.noDetectionSentinel ?? ''}
                onChange={(e) => setSentinel(e.target.value)}
                placeholder="Blank cells only"
              />
            </div>
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Tracking events</h3>
            <div className="import-dialog__field-row">
              <label title={KEY_HELP}>Key column</label>
              <ColumnSelect headers={headers} value={mapping.keyColumn} onChange={setKeyColumn} isMissing={isMissing} />
            </div>
            <p className="import-dialog__hint">{KEY_HELP}</p>
            <TagList
              label="Categorical metadata"
              help={CATEGORICAL_HELP}
              tags={mapping.categoricalColumns}
              options={categoricalOptions}
              isMissing={isMissing}
              onAdd={addCategorical}
              onRemove={removeCategorical}
            />
            <TagList
              label="List metadata"
              help={LIST_HELP}
              tags={listColumns}
              options={listOptions}
              isMissing={isMissing}
              onAdd={addList}
              onRemove={removeList}
            />
            <TagList
              label="Numerical metadata"
              help={NUMERICAL_HELP}
              tags={mapping.numericalColumns}
              options={numericalOptions}
              isMissing={isMissing}
              onAdd={addNumerical}
              onRemove={removeNumerical}
            />
          </section>

          <div className="import-dialog__summary">
            <div className="import-dialog__summary-row">
              <span>Rows</span>
              <span>{parsed ? parsed.frames.length : '—'}</span>
            </div>
            <div className="import-dialog__summary-row">
              <span>Rows with a bounding box</span>
              <span>{parsed ? framesWithBox : '—'}</span>
            </div>
            <div className="import-dialog__summary-row">
              <span>Events</span>
              <span>{parsed ? eventCountsByKey.map(([key, count]) => `${key}: ${count}`).join(', ') || '0' : '—'}</span>
            </div>
          </div>

          {missingColumns.length > 0 && (
            <div className="import-dialog__banner import-dialog__banner--error">
              Not in this file's header row: {missingColumns.join(', ')}. Fix the fields highlighted in red above before
              importing.
            </div>
          )}

          {missingColumns.length === 0 && fieldsComplete && parsed === null && (
            <div className="import-dialog__banner import-dialog__banner--error">
              This file couldn't be parsed with the current column choices.
            </div>
          )}

          {durationMismatch && (
            <div className="import-dialog__banner">
              {durationMismatch === 'shorter'
                ? `This file covers ${formatSeconds(csvExtent)}, shorter than the video (${formatSeconds(videoDuration)}) — the rest of the video won't have any boxes.`
                : `This file covers ${formatSeconds(csvExtent)}, longer than the video (${formatSeconds(videoDuration)}) — the extra rows will be cropped.`}
            </div>
          )}

          <div className="import-dialog__field-row">
            <label>Source</label>
            <div className="import-dialog__provenance">
              <button
                type="button"
                className={provenance === 'ai-generated' ? 'import-dialog__provenance-btn import-dialog__provenance-btn--active' : 'import-dialog__provenance-btn'}
                onClick={() => setProvenance('ai-generated')}
              >
                AI-generated
              </button>
              <button
                type="button"
                className={provenance === 'human-made' ? 'import-dialog__provenance-btn import-dialog__provenance-btn--active' : 'import-dialog__provenance-btn'}
                onClick={() => setProvenance('human-made')}
              >
                Human-made
              </button>
            </div>
          </div>
        </div>

        <div className="import-dialog__footer">
          <div className="import-dialog__actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="button" disabled={!canImport} onClick={handleConfirm}>
              Import
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
