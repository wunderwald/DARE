import { useMemo, useState } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ColumnMapping, ImportFormat, ProvenanceTag, TimeUnit } from '../../types/annotation'
import { emptyColumnMapping, missingMappingColumns } from '../../utils/csvImport/columnMapping'
import { importCsv } from '../../utils/csvImport/loadCsv'
import { DEFAULT_BEHAVIOUR_LANE_ID, parseGenericAnnotationCsv } from '../../utils/csvImport/genericAnnotationParser'
import { DEFAULT_CONFIDENCE_THRESHOLD, detectConfidenceSettings, uncertainEventIds } from '../../utils/uncertainty'
import { FACTORY_PRESETS, findMatchingPreset } from '../../utils/csvImport/importPresets'
import { ColumnSelect } from './ColumnSelect'
import { TagList } from './TagList'
import './ImportCsvDialog.css'

const CATEGORICAL_HELP = 'Stays the same for a whole event. When its value changes, the event splits into two.'
const LIST_HELP = 'Semicolon-separated lists, e.g. "feral;kin;yolo". Stays the same for a whole event. When the list changes, the event splits into two.'
const NUMERICAL_HELP = 'Can change frame by frame within one event. Shown as a small graph over time, does not split events.'

const CONFIDENCE_HELP = 'Values from 0 to 1. An event with any value below the threshold is marked as uncertain (shown in red) for review.'

/** A mapping with no confidence column picks up a column named "confidence" automatically. */
function withDetectedConfidence(mapping: ColumnMapping, headers: string[]): ColumnMapping {
  return mapping.confidence ? mapping : { ...mapping, confidence: detectConfidenceSettings(headers) }
}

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
  if (!pendingFile || pendingFile.kind !== 'csv') return null
  return <ImportCsvDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function ImportCsvDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const videoFps = usePlaybackStore((state) => state.fps)
  const { headers, text } = pendingFile

  // With more than one factory preset, "the" default is whichever one actually matches this
  // file's headers (if any) — falling back to an empty 'frames' mapping, same as before.
  const matchedPreset = useMemo(() => findMatchingPreset(headers), [headers])
  const [mapping, setMapping] = useState<ColumnMapping>(() => withDetectedConfidence(matchedPreset?.mapping ?? emptyColumnMapping(), headers))
  const [provenance, setProvenance] = useState<ProvenanceTag>('ai-generated')

  // The preset dropdown's own selection — independent of whether `mapping` still actually
  // matches that preset, since the user is free to tweak individual columns afterward.
  const [selectedPresetName, setSelectedPresetName] = useState(matchedPreset?.name ?? FACTORY_PRESETS[0].name)

  const applyPreset = (name: string) => {
    const preset = FACTORY_PRESETS.find((p) => p.name === name)
    if (!preset) return
    setSelectedPresetName(name)
    resetMapping(preset.mapping)
  }

  // Switching format resets the mapping to a blank one for that format — frames- and
  // events-only fields (time column vs. start/end/duration) don't carry over
  // meaningfully across the switch, so starting clean avoids stale half-applied state.
  const setFormat = (format: ImportFormat) => resetMapping(emptyColumnMapping(format))

  const setConfidenceColumn = (column: string) =>
    setMapping((m) => ({
      ...m,
      confidence: column === '' ? null : { column, threshold: m.confidence?.threshold ?? DEFAULT_CONFIDENCE_THRESHOLD },
    }))
  // Kept as typed text so a half-typed value ("0.") doesn't fight the input; the mapping
  // only takes it once it's a number in range.
  const [thresholdInput, setThresholdInput] = useState(() => String(mapping.confidence?.threshold ?? DEFAULT_CONFIDENCE_THRESHOLD))
  // Replaces the whole mapping (preset or format switch) — keeps the threshold text in step.
  function resetMapping(next: ColumnMapping) {
    const withConfidence = withDetectedConfidence(next, headers)
    setMapping(withConfidence)
    setThresholdInput(String(withConfidence.confidence?.threshold ?? DEFAULT_CONFIDENCE_THRESHOLD))
  }
  const thresholdValue = Number(thresholdInput)
  const thresholdValid = thresholdInput.trim() !== '' && Number.isFinite(thresholdValue) && thresholdValue >= 0 && thresholdValue <= 1
  const setThreshold = (text: string) => {
    setThresholdInput(text)
    const value = Number(text)
    if (text.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 1) {
      setMapping((m) => (m.confidence ? { ...m, confidence: { ...m.confidence, threshold: value } } : m))
    }
  }

  const setTimeColumn = (value: string) => setMapping((m) => ({ ...m, timeColumn: value }))
  const setTimeUnit = (value: TimeUnit) => setMapping((m) => ({ ...m, timeUnit: value }))
  const setEventsStart = (value: string) => setMapping((m) => ({ ...m, events: { ...m.events, startColumn: value } }))
  const setEventsEnd = (value: string) => setMapping((m) => ({ ...m, events: { ...m.events, endColumn: value } }))
  const setEventsDuration = (value: string) => setMapping((m) => ({ ...m, events: { ...m.events, durationColumn: value } }))
  const setBehaviourKey = (value: string) => setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, keyColumn: value } }))
  const addBehaviourCategorical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, categoricalColumns: [...m.behaviour.categoricalColumns, c] } }))
  const removeBehaviourCategorical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, categoricalColumns: m.behaviour.categoricalColumns.filter((x) => x !== c) } }))
  const addBehaviourList = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, listColumns: [...(m.behaviour.listColumns ?? []), c] } }))
  const removeBehaviourList = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, listColumns: (m.behaviour.listColumns ?? []).filter((x) => x !== c) } }))
  const addBehaviourNumerical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, numericalColumns: [...m.behaviour.numericalColumns, c] } }))
  const removeBehaviourNumerical = (c: string) =>
    setMapping((m) => ({ ...m, behaviour: { ...m.behaviour, numericalColumns: m.behaviour.numericalColumns.filter((x) => x !== c) } }))

  // Options offered to each tag list: every header except the time column and whichever
  // columns are already doing structural duty (the key) or already tagged on the OTHER
  // lists — a column can only be in one of categorical, list or numerical.
  // 'events' format has no numerical metadata (see the Behaviour section below) and no time
  // column of its own — start/end/duration take that structural role instead.
  const behaviourListColumns = mapping.behaviour.listColumns ?? []
  const structuralColumns =
    mapping.format === 'events'
      ? [mapping.events.startColumn, mapping.events.endColumn, mapping.events.durationColumn, mapping.behaviour.keyColumn]
      : [mapping.timeColumn, mapping.behaviour.keyColumn]
  const optionsExcluding = (...taken: string[][]) =>
    headers.filter((h) => !structuralColumns.includes(h) && !taken.some((columns) => columns.includes(h)))
  const behaviourCategoricalOptions = optionsExcluding(behaviourListColumns, mapping.behaviour.numericalColumns)
  const behaviourListOptions = optionsExcluding(mapping.behaviour.categoricalColumns, mapping.behaviour.numericalColumns)
  const behaviourNumericalOptions = optionsExcluding(mapping.behaviour.categoricalColumns, behaviourListColumns)

  // Columns the current mapping references (a preset's or hand-picked) that this file's
  // header row doesn't actually have — e.g. a preset built for a different file. Drives the
  // red highlighting on every dropdown/tag below and gates Import until they're all fixed.
  const missingColumns = useMemo(() => missingMappingColumns(mapping, headers), [mapping, headers])
  const missingColumnSet = useMemo(() => new Set(missingColumns.map((c) => c.trim().toLowerCase())), [missingColumns])
  const isMissing = (value: string) => value !== '' && missingColumnSet.has(value.trim().toLowerCase())

  // The one real full parse in the whole flow — "Import" just commits this
  // already-computed result rather than re-parsing. Wrapped in try/catch as a last-resort
  // safety net — missingColumns above is what should actually prevent a bad parse attempt.
  const parsed = useMemo(() => {
    try {
      return parseGenericAnnotationCsv(text, mapping, videoFps)
    } catch {
      return null
    }
  }, [text, mapping, videoFps])
  const parsedEvents = parsed?.behaviourLanes[DEFAULT_BEHAVIOUR_LANE_ID] ?? null
  const uncertainCount = useMemo(
    () => (parsed && parsedEvents && mapping.confidence ? uncertainEventIds(parsed.frames, mapping, parsedEvents).size : null),
    [parsed, parsedEvents, mapping],
  )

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
    mapping.format === 'events'
      ? mapping.events.startColumn !== '' &&
        (mapping.events.endColumn !== '' || mapping.events.durationColumn !== '') &&
        mapping.behaviour.keyColumn !== ''
      : mapping.timeColumn !== '' && mapping.behaviour.keyColumn !== ''
  const canImport = fieldsComplete && missingColumns.length === 0 && parsed !== null && (!mapping.confidence || thresholdValid)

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
              <select aria-label="Factory presets" value={selectedPresetName} onChange={(e) => applyPreset(e.target.value)}>
                {FACTORY_PRESETS.map((preset) => (
                  <option key={preset.name} value={preset.name}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </div>
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Format</h3>
            <div className="import-dialog__segmented">
              <button
                type="button"
                className={mapping.format === 'frames' ? 'import-dialog__segmented-btn import-dialog__segmented-btn--active' : 'import-dialog__segmented-btn'}
                onClick={() => setFormat('frames')}
              >
                Frames
              </button>
              <button
                type="button"
                className={mapping.format === 'events' ? 'import-dialog__segmented-btn import-dialog__segmented-btn--active' : 'import-dialog__segmented-btn'}
                onClick={() => setFormat('events')}
              >
                Events
              </button>
            </div>
            <p className="import-dialog__hint">
              {mapping.format === 'events'
                ? 'One row per event — start/end (or start/duration) are read directly off each row.'
                : 'One row per video frame/timestamp — contiguous rows sharing the same key become one event.'}
            </p>
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Time</h3>
            {mapping.format === 'events' ? (
              <>
                <div className="import-dialog__field-row-pair">
                  <div className="import-dialog__field-row">
                    <label>Start column</label>
                    <ColumnSelect headers={headers} value={mapping.events.startColumn} onChange={setEventsStart} isMissing={isMissing} />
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
                <div className="import-dialog__field-row-pair">
                  <div className="import-dialog__field-row">
                    <label>End column</label>
                    <ColumnSelect headers={headers} value={mapping.events.endColumn} onChange={setEventsEnd} isMissing={isMissing} placeholder="None" />
                  </div>
                  <div className="import-dialog__field-row">
                    <label>Duration column</label>
                    <ColumnSelect headers={headers} value={mapping.events.durationColumn} onChange={setEventsDuration} isMissing={isMissing} placeholder="None" />
                  </div>
                </div>
              </>
            ) : (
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
            )}
            {mapping.format === 'events' && mapping.events.endColumn === '' && mapping.events.durationColumn === '' && (
              <p className="import-dialog__hint">Pick an end column, a duration column, or both (end wins if both are set).</p>
            )}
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
              label="List metadata"
              help={LIST_HELP}
              tags={behaviourListColumns}
              options={behaviourListOptions}
              isMissing={isMissing}
              onAdd={addBehaviourList}
              onRemove={removeBehaviourList}
            />
            {mapping.format !== 'events' && (
              <TagList
                label="Numerical metadata"
                help={NUMERICAL_HELP}
                tags={mapping.behaviour.numericalColumns}
                options={behaviourNumericalOptions}
                isMissing={isMissing}
                onAdd={addBehaviourNumerical}
                onRemove={removeBehaviourNumerical}
              />
            )}
          </section>

          <section className="import-dialog__section">
            <h3 className="import-dialog__section-title">Confidence</h3>
            <div className="import-dialog__field-row-pair">
              <div className="import-dialog__field-row">
                <label title={CONFIDENCE_HELP}>Confidence column</label>
                <ColumnSelect
                  headers={headers}
                  value={mapping.confidence?.column ?? ''}
                  onChange={setConfidenceColumn}
                  isMissing={isMissing}
                  placeholder="None"
                  clearable
                />
              </div>
              <div className="import-dialog__field-row">
                <label>Threshold</label>
                <input
                  type="text"
                  inputMode="decimal"
                  className={mapping.confidence && !thresholdValid ? 'import-dialog__input--invalid' : undefined}
                  value={thresholdInput}
                  onChange={(e) => setThreshold(e.target.value)}
                  disabled={!mapping.confidence}
                />
              </div>
            </div>
            <p className="import-dialog__hint">
              {mapping.confidence && !thresholdValid ? 'Enter a threshold between 0 and 1.' : CONFIDENCE_HELP}
            </p>
          </section>

          <div className="import-dialog__summary">
            <div className="import-dialog__summary-row">
              <span>{mapping.format === 'events' ? 'Events' : 'Rows'}</span>
              <span>{parsed ? (mapping.format === 'events' ? (parsedEvents?.length ?? 0) : parsed.frames.length) : '—'}</span>
            </div>
            {uncertainCount !== null && (
              <div className="import-dialog__summary-row">
                <span>Uncertain events</span>
                <span>
                  {uncertainCount} of {parsedEvents?.length ?? 0}
                </span>
              </div>
            )}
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
