import { useMemo, useState } from 'react'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ProvenanceTag } from '../../types/annotation'
import { importLoopy } from '../../utils/csvImport/loadLoopy'
import { parseLoopyAnnotationCsv, summarizeLoopyLanes } from '../../utils/csvImport/loopyAnnotationParser'
import '../ImportCsvDialog/ImportCsvDialog.css'

// A `key`'d inner component, same reasoning as ImportCsvDialog: a fresh file gets a fresh
// mount so draft state (provenance) never carries over from whatever was open before.
export function ImportLoopyDialog() {
  const pendingFile = useImportDialogStore((state) => state.pendingFile)
  if (!pendingFile || pendingFile.kind !== 'loopy') return null
  return <ImportLoopyDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function ImportLoopyDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)
  const [provenance, setProvenance] = useState<ProvenanceTag>('human-made')

  // Loopy has no column-mapping choices (its fields are fixed) and, per the final design,
  // no category picker either — every distinct Behaviour value becomes its own lane, all
  // at once. This is a preview, not a picker.
  const parsed = useMemo(() => {
    try {
      return parseLoopyAnnotationCsv(pendingFile.text)
    } catch {
      return null
    }
  }, [pendingFile.text])

  const laneSummaries = useMemo(() => (parsed ? summarizeLoopyLanes(parsed.behaviourLanes) : []), [parsed])
  const canImport = parsed !== null && laneSummaries.length > 0

  const handleConfirm = () => {
    if (!parsed) return
    importLoopy(pendingFile.name, pendingFile.text, { format: 'loopy', provenance })
    close()
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">Import Loopy CSV</h2>
          <span className="import-dialog__filename">{pendingFile.name}</span>
        </div>

        <div className="import-dialog__step">
          {parsed === null ? (
            <div className="import-dialog__banner import-dialog__banner--error">
              This file doesn't look like a Loopy export — expected columns including Scoring, Start, Stop, Behaviour,
              Value.
            </div>
          ) : laneSummaries.length === 0 ? (
            <div className="import-dialog__banner import-dialog__banner--error">
              No Behaviour values found in this file — there's nothing to import.
            </div>
          ) : (
            <section className="import-dialog__section">
              <h3 className="import-dialog__section-title">
                Categories{parsed.session ? ` — session ${parsed.session}` : ''}
              </h3>
              <div className="import-dialog__summary">
                {laneSummaries.map((lane) => (
                  <div className="import-dialog__summary-row" key={lane.category}>
                    <span>{lane.category}</span>
                    <span>
                      {lane.count} event{lane.count === 1 ? '' : 's'}
                      {lane.hasOverlap && <span className="import-dialog__lane-warning"> ⚠ overlapping events</span>}
                    </span>
                  </div>
                ))}
              </div>
              <p className="import-dialog__hint">Each category above will be imported as its own lane.</p>
            </section>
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
