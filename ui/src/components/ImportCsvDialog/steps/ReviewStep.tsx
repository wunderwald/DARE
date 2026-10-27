import { useMemo } from 'react'
import { usePlaybackStore } from '../../../store/playbackStore'
import type { ColumnMapping, ProvenanceTag } from '../../../types/annotation'
import type { PendingImportFile } from '../../../store/importDialogStore'
import { parseGenericAnnotationCsv } from '../../../utils/csvImport/genericAnnotationParser'

function formatSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

interface ReviewStepProps {
  pendingFile: PendingImportFile
  mapping: ColumnMapping
  provenance: ProvenanceTag
  onProvenanceChange: (provenance: ProvenanceTag) => void
  onBack: () => void
  onConfirm: () => void
}

export function ReviewStep({ pendingFile, mapping, provenance, onProvenanceChange, onBack, onConfirm }: ReviewStepProps) {
  const videoDuration = usePlaybackStore((state) => state.duration)

  // The one real full parse in the whole flow — "Import" below just commits this
  // already-computed result rather than re-parsing.
  const parsed = useMemo(() => parseGenericAnnotationCsv(pendingFile.text, mapping), [pendingFile.text, mapping])

  const csvExtent = parsed.frames.length > 0 ? parsed.frames[parsed.frames.length - 1].timeS : 0
  // Half a second of slack so float rounding on either side doesn't trip a spurious warning.
  const mismatch =
    videoDuration > 0 && csvExtent > 0
      ? csvExtent < videoDuration - 0.5
        ? 'shorter'
        : csvExtent > videoDuration + 0.5
          ? 'longer'
          : null
      : null

  return (
    <div className="import-dialog__step">
      <div className="import-dialog__summary">
        <div className="import-dialog__summary-row">
          <span>Rows</span>
          <span>{parsed.frames.length}</span>
        </div>
        <div className="import-dialog__summary-row">
          <span>Behaviour</span>
          <span>
            {mapping.behaviour.keyColumn} key · {mapping.behaviour.categoricalColumns.length} categorical ·{' '}
            {mapping.behaviour.numericalColumns.length} numerical
          </span>
        </div>
        {mapping.tracking && (
          <div className="import-dialog__summary-row">
            <span>Tracking</span>
            <span>
              {mapping.tracking.keyColumn} key · {mapping.tracking.categoricalColumns.length} categorical ·{' '}
              {mapping.tracking.numericalColumns.length} numerical
            </span>
          </div>
        )}
      </div>

      {mismatch && (
        <div className="import-dialog__banner">
          {mismatch === 'shorter'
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
            onClick={() => onProvenanceChange('ai-generated')}
          >
            AI-generated
          </button>
          <button
            type="button"
            className={provenance === 'human-made' ? 'import-dialog__provenance-btn import-dialog__provenance-btn--active' : 'import-dialog__provenance-btn'}
            onClick={() => onProvenanceChange('human-made')}
          >
            Human-made
          </button>
        </div>
      </div>

      <div className="import-dialog__actions">
        <button type="button" onClick={onBack}>
          Back
        </button>
        <button type="button" onClick={onConfirm}>
          Import
        </button>
      </div>
    </div>
  )
}
