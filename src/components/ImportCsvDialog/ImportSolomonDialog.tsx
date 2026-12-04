import { useMemo, useState } from 'react'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { GenericEvent, ProvenanceTag } from '../../types/annotation'
import { parseCsvTable } from '../../utils/csvImport/csvTable'
import { importSolomon } from '../../utils/csvImport/loadSolomon'
import {
  buildSolomonTable,
  detectSolomonSubjectCount,
  extractSolomonSubjectFrames,
  solomonCategoryColumns,
  solomonColumnEvents,
  solomonColumnMapping,
} from '../../utils/csvImport/solomonAnnotationParser'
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
  const table = useMemo(() => buildSolomonTable(headers, rows), [headers, rows])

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

  const subjectCount = useMemo(() => detectSolomonSubjectCount(table), [table])
  const [selectedSubject, setSelectedSubject] = useState(0)
  const [provenance, setProvenance] = useState<ProvenanceTag>('human-made')

  // Each subject's frame axis only depends on the Time column, never on which categories
  // are checked — extracted once per subject rather than on every checkbox toggle.
  const subjectFrames = useMemo(() => {
    if (!hasTimeColumn) return []
    return Array.from({ length: subjectCount }, (_, i) => extractSolomonSubjectFrames(table, i))
  }, [table, subjectCount, hasTimeColumn])

  // Every (subject, column) pair's events, computed once regardless of the current
  // checkbox selection — this is the expensive full frame-build + grouping pass, and it no
  // longer reruns on every toggle. Toggling a checkbox only changes which of these
  // already-computed arrays get summed/shown below.
  const columnEventsBySubject = useMemo(() => {
    if (!hasTimeColumn) return []
    return subjectFrames.map(({ subjectRows }) => {
      const byColumn: Record<string, GenericEvent[]> = {}
      for (const column of candidateColumns) byColumn[column] = solomonColumnEvents(headers, subjectRows, column)
      return byColumn
    })
  }, [headers, subjectFrames, candidateColumns, hasTimeColumn])

  const parsed = useMemo(() => {
    if (!hasTimeColumn) return null
    const frameData = subjectFrames[selectedSubject]
    const byColumn = columnEventsBySubject[selectedSubject]
    if (!frameData || !byColumn) return null
    const behaviourLanes: Record<string, GenericEvent[]> = {}
    for (const column of selectedColumnList) behaviourLanes[column] = byColumn[column] ?? []
    return {
      session: frameData.session,
      frames: frameData.frames,
      behaviourLanes,
      trackingEvents: null,
      rawHeaders: headers,
      rawRows: rows,
      mapping: solomonColumnMapping(),
      trackingMapping: null,
    }
  }, [hasTimeColumn, subjectFrames, columnEventsBySubject, selectedSubject, selectedColumnList, headers, rows])

  // Per-subject TOTAL event count across every currently-checked column — just a sum over
  // the already-computed columnEventsBySubject cache, so toggling a checkbox is O(subjects
  // × selected columns) with no re-parsing involved.
  const subjectEventCounts = useMemo(() => {
    if (!hasTimeColumn) return []
    return columnEventsBySubject.map((byColumn) =>
      selectedColumnList.reduce((sum, column) => sum + (byColumn[column]?.length ?? 0), 0),
    )
  }, [columnEventsBySubject, selectedColumnList, hasTimeColumn])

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
