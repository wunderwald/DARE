import { useState } from 'react'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ColumnMapping, ProvenanceTag } from '../../types/annotation'
import { emptyColumnMapping, isLegacyStandardSchema, legacyStandardColumnMapping } from '../../utils/csvImport/columnMapping'
import { importCsv } from '../../utils/csvImport/loadCsv'
import { ColumnMappingStep } from './steps/ColumnMappingStep'
import { ReviewStep } from './steps/ReviewStep'
import './ImportCsvDialog.css'

type Step = 'columns' | 'review'

// A `key`'d inner component rather than resetting state in an effect: a fresh file
// (different name) gets a fresh mount, so step/mapping/provenance always start clean for
// each new import rather than carrying over stale state from whatever was open before.
export function ImportCsvDialog() {
  const pendingFile = useImportDialogStore((state) => state.pendingFile)
  if (!pendingFile) return null
  return <ImportCsvDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function ImportCsvDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)

  const [step, setStep] = useState<Step>('columns')
  const [mapping, setMapping] = useState<ColumnMapping>(() =>
    isLegacyStandardSchema(pendingFile.headers) ? legacyStandardColumnMapping() : emptyColumnMapping(),
  )
  const [provenance, setProvenance] = useState<ProvenanceTag>('ai-generated')

  const handleConfirm = () => {
    importCsv(pendingFile.name, pendingFile.text, mapping, { format: 'csv', provenance })
    close()
  }

  return (
    <div className="import-dialog__backdrop" onClick={close}>
      <div className="import-dialog__card" onClick={(event) => event.stopPropagation()}>
        <div className="import-dialog__header">
          <h2 className="import-dialog__title">Import CSV</h2>
          <span className="import-dialog__filename">{pendingFile.name}</span>
        </div>

        {step === 'columns' ? (
          <ColumnMappingStep
            headers={pendingFile.headers}
            mapping={mapping}
            onChange={setMapping}
            onNext={() => setStep('review')}
            onCancel={close}
          />
        ) : (
          <ReviewStep
            pendingFile={pendingFile}
            mapping={mapping}
            provenance={provenance}
            onProvenanceChange={setProvenance}
            onBack={() => setStep('columns')}
            onConfirm={handleConfirm}
          />
        )}
      </div>
    </div>
  )
}
