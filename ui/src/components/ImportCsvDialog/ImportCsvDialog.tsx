import { useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ColumnMapping, ProvenanceTag, TimeUnit, TrackingColumnMapping } from '../../types/annotation'
import { emptyColumnMapping } from '../../utils/csvImport/columnMapping'
import { importCsv } from '../../utils/csvImport/loadCsv'
import { parseGenericAnnotationCsv } from '../../utils/csvImport/genericAnnotationParser'
import { FACTORY_PRESETS, exportPresetJson, parsePresetJson, presetMatchesHeaders } from '../../utils/csvImport/importPresets'
import type { ImportPreset } from '../../utils/csvImport/importPresets'
import { downloadTextFile } from '../../utils/downloadTextFile'
import { TagList } from './TagList'
import './ImportCsvDialog.css'

const CATEGORICAL_HELP = 'Stays the same for a whole event — when its value changes, the event splits into two.'
const NUMERICAL_HELP = 'Can change frame by frame within one event. Shown as a small graph over time, never splits an event.'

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

// A `key`'d inner component rather than resetting state in an effect: a fresh file
// (different name) gets a fresh mount, so all draft state always starts clean for each new
// import rather than carrying over stale state from whatever was open before.
export function ImportCsvDialog() {
  const pendingFile = useImportDialogStore((state) => state.pendingFile)
  if (!pendingFile) return null
  return <ImportCsvDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function ImportCsvDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const videoFps = usePlaybackStore((state) => state.fps)
  const { headers, text } = pendingFile

  const defaultPreset = FACTORY_PRESETS[0]
  const [mapping, setMapping] = useState<ColumnMapping>(() =>
    presetMatchesHeaders(defaultPreset, headers) ? defaultPreset.mapping : emptyColumnMapping(),
  )
  const [provenance, setProvenance] = useState<ProvenanceTag>('ai-generated')

  // The preset dropdown's own selection — independent of whether `mapping` still actually
  // matches that preset, since the user is free to tweak individual columns afterward.
  const [selectedPresetName, setSelectedPresetName] = useState(defaultPreset.name)
  const [exportName, setExportName] = useState(defaultPreset.name)
  const [loadedPresets, setLoadedPresets] = useState<ImportPreset[]>([])
  const [presetError, setPresetError] = useState<string | null>(null)
  const presetFileInputRef = useRef<HTMLInputElement>(null)
  const allPresets = [...FACTORY_PRESETS, ...loadedPresets]

  const applyPreset = (name: string) => {
    const preset = allPresets.find((p) => p.name === name)
    if (!preset) return
    setSelectedPresetName(name)
    setExportName(name)
    setMapping(preset.mapping)
    setPresetError(null)
  }

  const handleLoadPresetFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const preset = parsePresetJson(await file.text())
      setLoadedPresets((presets) => [...presets.filter((p) => p.name !== preset.name), preset])
      setSelectedPresetName(preset.name)
      setExportName(preset.name)
      setMapping(preset.mapping)
      setPresetError(null)
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : 'Could not load that preset file.')
    }
  }

  const handleExportPreset = () => {
    const name = exportName.trim() || 'Custom preset'
    downloadTextFile(`${name.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.json`, exportPresetJson(name, mapping), 'application/json')
  }

  const tracking = mapping.tracking

  const setTimeColumn = (value: string) => setMapping((m) => ({ ...m, timeColumn: value }))
  const setTimeUnit = (value: TimeUnit) => setMapping((m) => ({ ...m, timeUnit: value }))
  const setBehaviourKey = (value: string) => setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, keyColumn: value } }))
  const addBehaviourCategorical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, categoricalColumns: [...m.behaviour.categoricalColumns, c] } }))
  const removeBehaviourCategorical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, categoricalColumns: m.behaviour.categoricalColumns.filter((x) => x !== c) } }))
  const addBehaviourNumerical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, numericalColumns: [...m.behaviour.numericalColumns, c] } }))
  const removeBehaviourNumerical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, numericalColumns: m.behaviour.numericalColumns.filter((x) => x !== c) } }))

  const setTrackingEnabled = (enabled: boolean) =>
    setMapping((m) => ({
      ...m,
      tracking: enabled
        ? (m.tracking ?? ({ keyColumn: '', bboxColumns: ['', '', '', ''], categoricalColumns: [], numericalColumns: [] } as TrackingColumnMapping))
        : null,
    }))
  const setTrackingKey = (value: string) => setMapping((m) => (m.tracking ? { ...m, tracking: { ...m.tracking, keyColumn: value } } : m))
  const setTrackingCoord = (index: 0 | 1 | 2 | 3, value: string) =>
    setMapping((m) => {
      if (!m.tracking) return m
      const bboxColumns = [...m.tracking.bboxColumns] as [string, string, string, string]
      bboxColumns[index] = value
      return { ...m, tracking: { ...m.tracking, bboxColumns } }
    })
  const addTrackingCategorical = (c: string) =>
    setMapping((m) => (m.tracking ? { ...m, tracking: { ...m.tracking, categoricalColumns: [...m.tracking.categoricalColumns, c] } } : m))
  const removeTrackingCategorical = (c: string) =>
    setMapping((m) =>
      m.tracking ? { ...m, tracking: { ...m.tracking, categoricalColumns: m.tracking.categoricalColumns.filter((x) => x !== c) } } : m,
    )
  const addTrackingNumerical = (c: string) =>
    setMapping((m) => (m.tracking ? { ...m, tracking: { ...m.tracking, numericalColumns: [...m.tracking.numericalColumns, c] } } : m))
  const removeTrackingNumerical = (c: string) =>
    setMapping((m) =>
      m.tracking ? { ...m, tracking: { ...m.tracking, numericalColumns: m.tracking.numericalColumns.filter((x) => x !== c) } } : m,
    )

  // Options offered to each tag list: every header except the time column and whichever
  // columns are already doing structural duty (this lane's own key, tracking's own
  // coordinates) or already tagged on the OTHER list for the SAME lane — a column can't be
  // both categorical and numerical for one lane, but the same header can still be metadata
  // for both lanes at once (e.g. the legacy schema's unusable/unclear/is_test columns).
  const behaviourCategoricalOptions = headers.filter((h) => h !== mapping.timeColumn && h !== mapping.behaviour.keyColumn && !mapping.behaviour.numericalColumns.includes(h))
  const behaviourNumericalOptions = headers.filter((h) => h !== mapping.timeColumn && h !== mapping.behaviour.keyColumn && !mapping.behaviour.categoricalColumns.includes(h))
  const trackingCategoricalOptions = tracking
    ? headers.filter((h) => h !== mapping.timeColumn && h !== tracking.keyColumn && !tracking.bboxColumns.includes(h) && !tracking.numericalColumns.includes(h))
    : []
  const trackingNumericalOptions = tracking
    ? headers.filter((h) => h !== mapping.timeColumn && h !== tracking.keyColumn && !tracking.bboxColumns.includes(h) && !tracking.categoricalColumns.includes(h))
    : []

  // The one real full parse in the whole flow — "Import" just commits this
  // already-computed result rather than re-parsing. Wrapped in try/catch because a loaded
  // preset (or a hand-edited mapping) can reference a column name that isn't actually in
  // this file's header row — that must surface as a banner, not a crash.
  const parsed = useMemo(() => {
    try {
      return parseGenericAnnotationCsv(text, mapping, videoFps)
    } catch {
      return null
    }
  }, [text, mapping, videoFps])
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

  const fieldsComplete =
    mapping.timeColumn !== '' && mapping.behaviour.keyColumn !== '' && (!tracking || (tracking.keyColumn !== '' && tracking.bboxColumns.every((c) => c !== '')))
  const canImport = fieldsComplete && parsed !== null

  const handleConfirm = () => {
    if (!canImport) return
    importCsv(pendingFile.name, text, mapping, { format: 'csv', provenance })
    close()
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">Import CSV</h2>
          <span className="import-dialog__filename">{pendingFile.name}</span>
        </div>

        <div className="import-dialog__step">
          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Preset</h3>
            <div className="import-dialog__field-row">
              <label>Factory presets</label>
              <select value={selectedPresetName} onChange={(e) => applyPreset(e.target.value)}>
                {allPresets.map((preset) => (
                  <option key={preset.name} value={preset.name}>
                    {preset.name}
                    {FACTORY_PRESETS.includes(preset) ? '' : ' (loaded)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="import-dialog__preset-actions">
              <button type="button" onClick={() => presetFileInputRef.current?.click()}>
                Load preset…
              </button>
              <input
                ref={presetFileInputRef}
                type="file"
                accept="application/json,.json"
                className="import-dialog__hidden-file-input"
                onChange={handleLoadPresetFile}
              />
              <input
                className="import-dialog__preset-name-input"
                value={exportName}
                onChange={(e) => setExportName(e.target.value)}
                placeholder="Preset name"
                aria-label="Preset name for export"
              />
              <button type="button" onClick={handleExportPreset}>
                Export preset…
              </button>
            </div>
            {presetError && <div className="import-dialog__banner import-dialog__banner--error">{presetError}</div>}
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Time</h3>
            <div className="import-dialog__field-row-pair">
              <div className="import-dialog__field-row">
                <label>Time column</label>
                <select value={mapping.timeColumn} onChange={(e) => setTimeColumn(e.target.value)}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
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
            <h3 className="import-dialog__section-title">Behaviour</h3>
            <div className="import-dialog__field-row">
              <label>Key column</label>
              <select value={mapping.behaviour.keyColumn} onChange={(e) => setBehaviourKey(e.target.value)}>
                <option value="" disabled>
                  Choose…
                </option>
                {headers.map((header) => (
                  <option key={header} value={header}>
                    {header}
                  </option>
                ))}
              </select>
            </div>
            <TagList
              label="Categorical metadata"
              help={CATEGORICAL_HELP}
              tags={mapping.behaviour.categoricalColumns}
              options={behaviourCategoricalOptions}
              onAdd={addBehaviourCategorical}
              onRemove={removeBehaviourCategorical}
            />
            <TagList
              label="Numerical metadata"
              help={NUMERICAL_HELP}
              tags={mapping.behaviour.numericalColumns}
              options={behaviourNumericalOptions}
              onAdd={addBehaviourNumerical}
              onRemove={removeBehaviourNumerical}
            />
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Tracking</h3>
            <label className="import-dialog__checkbox-row">
              <input type="checkbox" checked={tracking !== null} onChange={(e) => setTrackingEnabled(e.target.checked)} />
              This file has tracking data
            </label>

            {tracking && (
              <>
                <div className="import-dialog__field-row">
                  <label>Key column</label>
                  <select value={tracking.keyColumn} onChange={(e) => setTrackingKey(e.target.value)}>
                    <option value="" disabled>
                      Choose…
                    </option>
                    {headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="import-dialog__field-row">
                  <label>Coordinates (x0, y0, x1, y1)</label>
                  <div className="import-dialog__coords">
                    {([0, 1, 2, 3] as const).map((index) => (
                      <select key={index} value={tracking.bboxColumns[index]} onChange={(e) => setTrackingCoord(index, e.target.value)}>
                        <option value="" disabled>
                          …
                        </option>
                        {headers.map((header) => (
                          <option key={header} value={header}>
                            {header}
                          </option>
                        ))}
                      </select>
                    ))}
                  </div>
                </div>

                <TagList
                  label="Categorical metadata"
                  help={CATEGORICAL_HELP}
                  tags={tracking.categoricalColumns}
                  options={trackingCategoricalOptions}
                  onAdd={addTrackingCategorical}
                  onRemove={removeTrackingCategorical}
                />
                <TagList
                  label="Numerical metadata"
                  help={NUMERICAL_HELP}
                  tags={tracking.numericalColumns}
                  options={trackingNumericalOptions}
                  onAdd={addTrackingNumerical}
                  onRemove={removeTrackingNumerical}
                />
              </>
            )}
          </section>

          <div className="import-dialog__summary">
            <div className="import-dialog__summary-row">
              <span>Rows</span>
              <span>{parsed ? parsed.frames.length : '—'}</span>
            </div>
          </div>

          {fieldsComplete && parsed === null && (
            <div className="import-dialog__banner import-dialog__banner--error">
              These column choices don't match this file — one of the selected columns isn't in its header row. Check the
              {selectedPresetName ? ` "${selectedPresetName}" preset's` : ''} column names above, or pick them manually.
            </div>
          )}

          {durationMismatch && (
            <div className="import-dialog__banner">
              {durationMismatch === 'shorter'
                ? `This file covers ${formatSeconds(csvExtent)}, shorter than the video (${formatSeconds(videoDuration)}) — the rest of the video won't have any data.`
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
