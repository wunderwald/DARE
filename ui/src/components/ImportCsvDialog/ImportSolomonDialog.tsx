import { useMemo, useState } from 'react'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ProvenanceTag } from '../../types/annotation'
import { parseCsvTable } from '../../utils/csvImport/csvTable'
import { importSolomon } from '../../utils/csvImport/loadSolomon'
import { detectSolomonSubjectCount, parseSolomonAnnotationCsv, solomonCategoryColumns } from '../../utils/csvImport/solomonAnnotationParser'
import './ImportCsvDialog.css'

// A `key`'d inner component, same reasoning as the other import dialogs: a fresh file gets
// a fresh mount so draft state (checked categories, subject, provenance) never carries over
// from whatever was open before.
export function ImportSolomonDialog() {
  const pendingFile = useImportDialogStore((state) => state.pendingFile)
  if (!pendingFile || pendingFile.kind !== 'solomon') return null
  return <ImportSolomonDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function ImportSolomonDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)
  const { text } = pendingFile

  const { headers, rows } = useMemo(() => parseCsvTable(text), [text])
  const hasTimeColumn = useMemo(() => headers.some((header) => header.trim().toLowerCase() === 'time'), [headers])
  const candidateColumns = useMemo(() => solomonCategoryColumns(headers), [headers])

  // All checked by default — the common case ("import everything") takes zero clicks; the
  // user unchecks whichever columns turn out to be irrelevant (e.g. always-blank ones).
  const [selectedColumns, setSelectedColumns] = useState<Set<string>>(() => new Set(candidateColumns))
  const toggleColumn = (column: string) =>
    setSelectedColumns((current) => {
      const next = new Set(current)
      if (next.has(column)) next.delete(column)
      else next.add(column)
      return next
    })
  const selectedColumnList = useMemo(
    () => candidateColumns.filter((column) => selectedColumns.has(column)),
    [candidateColumns, selectedColumns],
  )

  const subjectCount = useMemo(() => detectSolomonSubjectCount(headers, rows), [headers, rows])
  const [selectedSubject, setSelectedSubject] = useState(0)
  const [provenance, setProvenance] = useState<ProvenanceTag>('human-made')

  const parsed = useMemo(() => {
    if (!hasTimeColumn) return null
    try {
      return parseSolomonAnnotationCsv(text, selectedSubject, selectedColumnList)
    } catch {
      return null
    }
  }, [text, selectedSubject, selectedColumnList, hasTimeColumn])

  // Per-subject TOTAL event count across every currently-checked column — recomputed
  // whenever the selection or subject changes. Running the real parse per subject (rather
  // than a cheaper approximation) guarantees this always matches what Import would
  // actually produce; cheap enough for realistic file sizes (a session's samples are a few
  // thousand rows, subjectCount a handful).
  const subjectEventCounts = useMemo(() => {
    if (!hasTimeColumn) return []
    return Array.from({ length: subjectCount }, (_, i) => {
      try {
        const result = parseSolomonAnnotationCsv(text, i, selectedColumnList)
        return Object.values(result.behaviourLanes).reduce((sum, events) => sum + events.length, 0)
      } catch {
        return null
      }
    })
  }, [text, subjectCount, selectedColumnList, hasTimeColumn])

  const canImport = hasTimeColumn && selectedColumnList.length > 0 && parsed !== null

  const handleConfirm = () => {
    if (!parsed) return
    importSolomon(pendingFile.name, text, selectedSubject, selectedColumnList, { format: 'solomon', provenance })
    close()
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">Import Solomon Coder CSV</h2>
          <span className="import-dialog__filename">{pendingFile.name}</span>
        </div>

        <div className="import-dialog__step">
          {!hasTimeColumn ? (
            <div className="import-dialog__banner import-dialog__banner--error">
              This file doesn't look like a Solomon Coder export — no "Time" column found.
            </div>
          ) : (
            <>
              <section className="import-dialog__section">
                <h3 className="import-dialog__section-title">Categories</h3>
                <div className="import-dialog__checklist">
                  {candidateColumns.map((column) => (
                    <label key={column} className="import-dialog__checkbox-row">
                      <input type="checkbox" checked={selectedColumns.has(column)} onChange={() => toggleColumn(column)} />
                      {column}
                    </label>
                  ))}
                </div>
                <p className="import-dialog__hint">Each checked column is imported as its own lane of named events.</p>
              </section>

              <section className="import-dialog__section">
                <h3 className="import-dialog__section-title">Subject</h3>
                <div className="import-dialog__field-row">
                  <label>Which subject to import</label>
                  <select value={selectedSubject} onChange={(e) => setSelectedSubject(Number(e.target.value))}>
                    {Array.from({ length: subjectCount }, (_, i) => {
                      const count = subjectEventCounts[i]
                      return (
                        <option key={i} value={i}>
                          Subject {i + 1} — {count === null || count === undefined ? '—' : `${count} event${count === 1 ? '' : 's'}`}
                        </option>
                      )
                    })}
                  </select>
                </div>
              </section>

              <div className="import-dialog__summary">
                <div className="import-dialog__summary-row">
                  <span>Rows</span>
                  <span>{parsed ? parsed.frames.length : '—'}</span>
                </div>
              </div>

              {selectedColumnList.length === 0 && (
                <div className="import-dialog__banner import-dialog__banner--error">Select at least one category to import.</div>
              )}
            </>
          )}

          <div className="import-dialog__field-row">
            <label>Source</label>
            <div className="import-dialog__provenance">
              <button
                type="button"
                className={
                  provenance === 'ai-generated'
                    ? 'import-dialog__provenance-btn import-dialog__provenance-btn--active'
                    : 'import-dialog__provenance-btn'
                }
                onClick={() => setProvenance('ai-generated')}
              >
                AI-generated
              </button>
              <button
                type="button"
                className={
                  provenance === 'human-made'
                    ? 'import-dialog__provenance-btn import-dialog__provenance-btn--active'
                    : 'import-dialog__provenance-btn'
                }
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
