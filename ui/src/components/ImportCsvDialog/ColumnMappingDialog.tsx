import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ColumnMapping, ProvenanceTag, TimeUnit, TrackingColumnMapping } from '../../types/annotation'
import { missingMappingColumns } from '../../utils/csvImport/columnMapping'
import type { ParsedGenericAnnotations } from '../../utils/csvImport/genericAnnotationParser'
import { FACTORY_PRESETS } from '../../utils/csvImport/importPresets'
import { ColumnSelect } from './ColumnSelect'
import { TagList } from './TagList'
import './ImportCsvDialog.css'

const CATEGORICAL_HELP = 'Stays the same for a whole event. When its value changes, the event splits into two.'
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

export interface ColumnMappingDialogProps {
  pendingFile: PendingImportFile
  dialogTitle: string
  showPresetSection: boolean
  showTrackingSection: boolean
  showTimeUnitPicker: boolean
  initialMapping: ColumnMapping
  defaultProvenance: ProvenanceTag
  parse: (mapping: ColumnMapping) => ParsedGenericAnnotations | null
  onImport: (mapping: ColumnMapping, provenance: ProvenanceTag) => void
  /** An extra section rendered right after the Behaviour section, before the summary row —
   * called with the dialog's own live draft mapping (e.g. Solomon Coder's subject picker,
   * whose per-option event counts depend on the current column mapping). */
  extraSections?: (mapping: ColumnMapping) => ReactNode
}

/** The shared body of every column-mapping-based import dialog (plain CSV and Solomon
 * Coder today) — Time/Behaviour/Tracking sections, missing-columns/duration-mismatch
 * banners, provenance toggle, and footer, all format-agnostic. Each format's own thin
 * wrapper component supplies the bits that differ: whether to show the preset dropdown,
 * the tracking section, and the time-unit picker; the initial mapping; the default
 * provenance; and how to actually parse/commit a mapping. */
export function ColumnMappingDialog({
  pendingFile,
  dialogTitle,
  showPresetSection,
  showTrackingSection,
  showTimeUnitPicker,
  initialMapping,
  defaultProvenance,
  parse,
  onImport,
  extraSections,
}: ColumnMappingDialogProps) {
  const close = useImportDialogStore((state) => state.close)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const videoFps = usePlaybackStore((state) => state.fps)
  const { headers } = pendingFile

  const [mapping, setMapping] = useState<ColumnMapping>(initialMapping)
  const [provenance, setProvenance] = useState<ProvenanceTag>(defaultProvenance)

  // The preset dropdown's own selection — independent of whether `mapping` still actually
  // matches that preset, since the user is free to tweak individual columns afterward.
  const defaultPreset = FACTORY_PRESETS[0]
  const [selectedPresetName, setSelectedPresetName] = useState(defaultPreset.name)

  const applyPreset = (name: string) => {
    const preset = FACTORY_PRESETS.find((p) => p.name === name)
    if (!preset) return
    setSelectedPresetName(name)
    setMapping(preset.mapping)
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

  // Columns the current mapping references (a preset's or hand-picked) that this file's
  // header row doesn't actually have — e.g. a preset built for a different file. Drives the
  // red highlighting on every dropdown/tag below and gates Import until they're all fixed.
  const missingColumns = useMemo(() => missingMappingColumns(mapping, headers), [mapping, headers])
  const missingColumnSet = useMemo(() => new Set(missingColumns.map((c) => c.trim().toLowerCase())), [missingColumns])
  const isMissing = (value: string) => value !== '' && missingColumnSet.has(value.trim().toLowerCase())

  // The one real full parse in the whole flow — "Import" just commits this
  // already-computed result rather than re-parsing.
  const parsed = useMemo(() => parse(mapping), [parse, mapping])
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
  const canImport = fieldsComplete && missingColumns.length === 0 && parsed !== null

  const handleConfirm = () => {
    if (!canImport) return
    onImport(mapping, provenance)
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">{dialogTitle}</h2>
          <span className="import-dialog__filename">{pendingFile.name}</span>
        </div>

        <div className="import-dialog__step">
          {showPresetSection && (
            <section className="import-dialog__section">
              <h3 className="import-dialog__section-title">Preset</h3>
              <div className="import-dialog__field-row">
                <select aria-label="Factory presets" value={selectedPresetName} onChange={(e) => applyPreset(e.target.value)}>
                  {FACTORY_PRESETS.map((preset) => (
                    <option key={preset.name} value={preset.name}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </div>
            </section>
          )}

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Time</h3>
            <div className="import-dialog__field-row-pair">
              <div className="import-dialog__field-row">
                <label>Time column</label>
                <ColumnSelect headers={headers} value={mapping.timeColumn} onChange={setTimeColumn} isMissing={isMissing} />
              </div>
              {showTimeUnitPicker && (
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
              )}
            </div>
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Behaviour</h3>
            <div className="import-dialog__field-row">
              <label>Key column</label>
              <ColumnSelect headers={headers} value={mapping.behaviour.keyColumn} onChange={setBehaviourKey} isMissing={isMissing} />
            </div>
            <TagList
              label="Categorical metadata"
              help={CATEGORICAL_HELP}
              tags={mapping.behaviour.categoricalColumns}
              options={behaviourCategoricalOptions}
              isMissing={isMissing}
              onAdd={addBehaviourCategorical}
              onRemove={removeBehaviourCategorical}
            />
            <TagList
              label="Numerical metadata"
              help={NUMERICAL_HELP}
              tags={mapping.behaviour.numericalColumns}
              options={behaviourNumericalOptions}
              isMissing={isMissing}
              onAdd={addBehaviourNumerical}
              onRemove={removeBehaviourNumerical}
            />
          </section>

          {showTrackingSection && (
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
                    <ColumnSelect headers={headers} value={tracking.keyColumn} onChange={setTrackingKey} isMissing={isMissing} />
                  </div>

                  <div className="import-dialog__field-row">
                    <label>Coordinates (x0, y0, x1, y1)</label>
                    <div className="import-dialog__coords">
                      {([0, 1, 2, 3] as const).map((index) => (
                        <ColumnSelect
                          key={index}
                          headers={headers}
                          value={tracking.bboxColumns[index]}
                          onChange={(value) => setTrackingCoord(index, value)}
                          isMissing={isMissing}
                          placeholder="…"
                        />
                      ))}
                    </div>
                  </div>

                  <TagList
                    label="Categorical metadata"
                    help={CATEGORICAL_HELP}
                    tags={tracking.categoricalColumns}
                    options={trackingCategoricalOptions}
                    isMissing={isMissing}
                    onAdd={addTrackingCategorical}
                    onRemove={removeTrackingCategorical}
                  />
                  <TagList
                    label="Numerical metadata"
                    help={NUMERICAL_HELP}
                    tags={tracking.numericalColumns}
                    options={trackingNumericalOptions}
                    isMissing={isMissing}
                    onAdd={addTrackingNumerical}
                    onRemove={removeTrackingNumerical}
                  />
                </>
              )}
            </section>
          )}

          {extraSections?.(mapping)}

          <div className="import-dialog__summary">
            <div className="import-dialog__summary-row">
              <span>Rows</span>
              <span>{parsed ? parsed.frames.length : '—'}</span>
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
