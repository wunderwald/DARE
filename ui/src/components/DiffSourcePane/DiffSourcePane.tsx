import { useState } from 'react'
import type { SVGProps } from 'react'
import { DIFF_LANE_PREFIX, isTrackingFile, useTimelineStore } from '../../store/timelineStore'
import type { DiffInfo, DiffSourceDescriptor } from '../../store/timelineStore'
import { buildDiffEvents, commonCategoricalFields } from '../../utils/diff/computeDiff'
import type { DiffSourceSelection } from '../../utils/diff/computeDiff'
import { laneDisplayLabel } from '../TimelinePane/laneLabels'
import './DiffSourcePane.css'

const DEFAULT_TOLERANCE_S = 0.1

interface SourceRow {
  fileId: string | null
  category: string | null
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

function PlusIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" {...props}>
      <path d="M10 4v12M4 10h12" />
    </svg>
  )
}

/** Strips a trailing file extension (e.g. "foo.csv" -> "foo") for use in the suggested diff
 * name — a bare filename reads oddly once it's sitting inside an underscore-joined id like
 * `diff_nrefs1__behaviour_foo__20261028_143207`. */
function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot > 0 ? fileName.slice(0, dot) : fileName
}

/** `YYYYMMDD_HHmmss`, local time — compact and sortable, no characters that look out of
 * place inside an underscore-joined id. Seconds resolution is enough: this is only ever
 * regenerated once per distinct source configuration (see suggestedName's own
 * lastSuggestedNameBase tracking below), never on every render, so two diffs created back
 * to back from the same sources still each get their own real creation time. */
function formatNameTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

/** A row is "complete" once both dropdowns are set — only then does it count toward
 * commonCategoricalFields, duplicate detection, or being sent to buildDiffEvents. */
function isComplete(row: SourceRow): row is { fileId: string; category: string } {
  return row.fileId !== null && row.category !== null
}

/** Where the files/categories being diffed are picked — any number of (file, category)
 * sources (first = "base", rest = "references"), plus which fields to compare and a
 * duration tolerance, producing a new diff "file" that behaves like any other loaded file
 * in Timeline/Data Sheet. */
export function DiffSourcePane() {
  const fileOrder = useTimelineStore((state) => state.fileOrder)
  const filesById = useTimelineStore((state) => state.filesById)
  const loadDiffResult = useTimelineStore((state) => state.loadDiffResult)
  const unloadAnnotations = useTimelineStore((state) => state.unloadAnnotations)

  const [sourceRows, setSourceRows] = useState<SourceRow[]>([
    { fileId: null, category: null },
    { fileId: null, category: null },
  ])
  const [toleranceS, setToleranceS] = useState(DEFAULT_TOLERANCE_S)
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [lastCreatedSignature, setLastCreatedSignature] = useState<string | null>(null)

  const allRowsComplete = sourceRows.every(isComplete)
  const completeRows = sourceRows.filter(isComplete)
  const selections: DiffSourceSelection[] = completeRows.map((row) => ({ fileId: row.fileId, category: row.category }))
  const hasDuplicatePair = allRowsComplete && new Set(selections.map((s) => `${s.fileId}:${s.category}`)).size !== selections.length

  const commonFields = allRowsComplete && !hasDuplicatePair ? commonCategoricalFields(selections, filesById) : []
  const commonFieldsKey = commonFields.join('\u0001')

  // Resets the checked-field set to "every common field" whenever that common-field set
  // itself changes (a row's file/category changed) — same reset-during-render pattern used
  // by EventDetailsPane for its editingForEventId — rather than an effect, since this is
  // purely deriving from already-available render state.
  const [selectedFields, setSelectedFields] = useState<Set<string>>(() => new Set(commonFields))
  const [lastCommonFieldsKey, setLastCommonFieldsKey] = useState(commonFieldsKey)
  if (commonFieldsKey !== lastCommonFieldsKey) {
    setLastCommonFieldsKey(commonFieldsKey)
    setSelectedFields(new Set(commonFields))
  }

  // sourceRows.length - 1: reference count only, not base+references — the base is always
  // exactly one of them, so counting it too would be redundant and just confuse "how many
  // sources is this diffing" with "how many things disagree with the base."
  const suggestedNameBase =
    allRowsComplete && !hasDuplicatePair
      ? `diff_nrefs${sourceRows.length - 1}__${selections[0].category}_${stripExtension(filesById[selections[0].fileId].csvFileName)}`
      : ''

  // The timestamp suffix is only regenerated when the base actually changes (same
  // reset-during-render pattern as selectedFields/lastCommonFieldsKey above) — recomputing
  // it from `new Date()` on every render would make suggestedName differ from `name` on
  // every render too, which'd fight setName below forever instead of settling.
  const [lastSuggestedNameBase, setLastSuggestedNameBase] = useState(suggestedNameBase)
  const [nameTimestamp, setNameTimestamp] = useState(() => formatNameTimestamp(new Date()))
  if (suggestedNameBase !== lastSuggestedNameBase) {
    setLastSuggestedNameBase(suggestedNameBase)
    setNameTimestamp(formatNameTimestamp(new Date()))
  }

  const suggestedName = suggestedNameBase ? `${suggestedNameBase}__${nameTimestamp}` : ''
  if (!nameTouched && name !== suggestedName) setName(suggestedName)

  const canCreate = allRowsComplete && !hasDuplicatePair && sourceRows.length >= 2 && name.trim() !== ''
  // Deliberately excludes `name` — editing the name text alone shouldn't re-enable Create;
  // only something that actually changes the computed diff should.
  const signature = JSON.stringify({ sourceRows, fields: [...selectedFields].sort(), toleranceS })
  const createDisabled = !canCreate || signature === lastCreatedSignature

  const updateRow = (index: number, patch: Partial<SourceRow>) =>
    setSourceRows((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const handleFileChange = (index: number, fileId: string) => updateRow(index, { fileId: fileId || null, category: null })
  const handleCategoryChange = (index: number, category: string) => updateRow(index, { category: category || null })

  const handleAddRow = () => setSourceRows((rows) => [...rows, { fileId: null, category: null }])
  const handleRemoveRow = (index: number) => setSourceRows((rows) => (rows.length <= 2 ? rows : rows.filter((_, i) => i !== index)))

  const toggleField = (field: string) =>
    setSelectedFields((current) => {
      const next = new Set(current)
      if (next.has(field)) next.delete(field)
      else next.add(field)
      return next
    })

  const handleCreate = () => {
    if (createDisabled) return
    const [base, ...references] = selections
    const events = buildDiffEvents({ base, references, selectedFields: [...selectedFields], toleranceS, filesById })
    const toDescriptor = (selection: DiffSourceSelection): DiffSourceDescriptor => ({
      fileId: selection.fileId,
      fileName: filesById[selection.fileId].csvFileName,
      category: selection.category,
    })
    const diffInfo: DiffInfo = {
      base: toDescriptor(base),
      references: references.map(toDescriptor),
      comparedFields: [...selectedFields],
      toleranceS,
    }
    loadDiffResult(name.trim(), `${DIFF_LANE_PREFIX}${base.category}`, events, diffInfo)
    setLastCreatedSignature(signature)
  }

  const diffFileIds = fileOrder.filter((id) => filesById[id].diffInfo !== undefined)
  // Tracking files have no behaviour lanes, so there's nothing in them to diff.
  const sourceFileIds = fileOrder.filter((id) => !isTrackingFile(filesById[id]))

  return (
    <div className="diff-source-pane">
      {/* The padding lives here, one level in from the scrolling root — Chromium doesn't
          reliably include a scroll container's own bottom padding in its scrollable area,
          so the last row ends up clipped right at the edge; a plain content wrapper inside
          the scroller (whose own padding is just an ordinary child box) doesn't have that
          problem. */}
      <div className="diff-source-pane__content">
        <div className="diff-source-pane__section">
          <div className="diff-source-pane__section-label">Sources</div>
          <div className="diff-source-pane__rows">
            {sourceRows.map((row, index) => {
              const categories = row.fileId ? Object.keys(filesById[row.fileId]?.behaviourLanes ?? {}) : []
              return (
                <div key={index} className="diff-source-pane__row">
                  <span
                    className={index === 0 ? 'diff-source-pane__row-role diff-source-pane__row-role--base' : 'diff-source-pane__row-role'}
                  >
                    {index === 0 ? 'Base' : 'Reference'}
                  </span>
                  <select value={row.fileId ?? ''} onChange={(e) => handleFileChange(index, e.target.value)}>
                    <option value="" disabled>
                      Select file…
                    </option>
                    {sourceFileIds.map((fileId) => (
                      <option key={fileId} value={fileId}>
                        {filesById[fileId].csvFileName}
                      </option>
                    ))}
                  </select>
                  <select value={row.category ?? ''} onChange={(e) => handleCategoryChange(index, e.target.value)} disabled={!row.fileId}>
                    <option value="" disabled>
                      Select category…
                    </option>
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {laneDisplayLabel(category)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="diff-source-pane__row-remove"
                    disabled={sourceRows.length <= 2}
                    title="Remove this source"
                    aria-label="Remove this source"
                    onClick={() => handleRemoveRow(index)}
                  >
                    ✕
                  </button>
                </div>
              )
            })}
          </div>
          <button type="button" className="diff-source-pane__add-row" onClick={handleAddRow}>
            <PlusIcon className="diff-source-pane__add-row-icon" />
            Add source
          </button>
          {hasDuplicatePair && (
            <div className="diff-source-pane__warning">Two sources point at the same file and category — pick a different one.</div>
          )}
        </div>

        <div className="diff-source-pane__section">
          <div className="diff-source-pane__section-label">Compared fields</div>
          <div className="diff-source-pane__fields">
            <label className="diff-source-pane__field-row">
              <input type="checkbox" checked readOnly disabled />
              Name
            </label>
            <label className="diff-source-pane__field-row">
              <input type="checkbox" checked readOnly disabled />
              Duration
              <span className="diff-source-pane__tolerance">
                tolerance
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={toleranceS}
                  onChange={(e) => setToleranceS(Math.max(0, Number(e.target.value) || 0))}
                />
                s
              </span>
            </label>
            {commonFields.map((field) => (
              <label key={field} className="diff-source-pane__field-row">
                <input type="checkbox" checked={selectedFields.has(field)} onChange={() => toggleField(field)} />
                {field}
              </label>
            ))}
            {allRowsComplete && !hasDuplicatePair && commonFields.length === 0 && (
              <div className="diff-source-pane__hint">No metadata fields are common to every selected source.</div>
            )}
          </div>
        </div>

        <div className="diff-source-pane__section">
          <input
            type="text"
            className="diff-source-pane__name-input"
            placeholder="Diff name…"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setNameTouched(true)
            }}
          />
          <button type="button" className="diff-source-pane__create-btn" disabled={createDisabled} onClick={handleCreate}>
            Create Diff Events
          </button>
        </div>

        <div className="diff-source-pane__section">
          <div className="diff-source-pane__section-label">Diff Results</div>
          {diffFileIds.length === 0 ? (
            <div className="diff-source-pane__results-empty">No diffs created yet</div>
          ) : (
            <div className="diff-source-pane__results">
              {diffFileIds.map((fileId) => {
                const file = filesById[fileId]
                const info = file.diffInfo!
                return (
                  <div key={fileId} className="diff-source-pane__result-row">
                    <div className="diff-source-pane__result-group">
                      <span className="diff-source-pane__result-name">{file.csvFileName}</span>
                      <button
                        type="button"
                        className="diff-source-pane__result-delete"
                        title="Delete this diff"
                        aria-label="Delete this diff"
                        onClick={() => unloadAnnotations(fileId)}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                    <div className="diff-source-pane__result-sources">
                      <span className="diff-source-pane__result-base">
                        Base: {info.base.fileName} — {laneDisplayLabel(info.base.category)}
                      </span>
                      {info.references.map((reference, i) => (
                        <span key={i} className="diff-source-pane__result-reference">
                          Ref: {reference.fileName} — {laneDisplayLabel(reference.category)}
                        </span>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
