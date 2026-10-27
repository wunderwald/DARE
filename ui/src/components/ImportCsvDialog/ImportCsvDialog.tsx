import { usePlaybackStore } from '../../store/playbackStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import { emptyColumnMapping } from '../../utils/csvImport/columnMapping'
import { importCsv } from '../../utils/csvImport/loadCsv'
import { parseGenericAnnotationCsv } from '../../utils/csvImport/genericAnnotationParser'
import { FACTORY_PRESETS, presetMatchesHeaders } from '../../utils/csvImport/importPresets'
import { ColumnMappingDialog } from './ColumnMappingDialog'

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
  const videoFps = usePlaybackStore((state) => state.fps)
  const { headers, text } = pendingFile

  const defaultPreset = FACTORY_PRESETS[0]
  const initialMapping = presetMatchesHeaders(defaultPreset, headers) ? defaultPreset.mapping : emptyColumnMapping()

  return (
    <ColumnMappingDialog
      pendingFile={pendingFile}
      dialogTitle="Import CSV"
      showPresetSection
      showTrackingSection
      showTimeUnitPicker
      initialMapping={initialMapping}
      defaultProvenance="ai-generated"
      parse={(mapping) => {
        try {
          return parseGenericAnnotationCsv(text, mapping, videoFps)
        } catch {
          return null
        }
      }}
      onImport={(mapping, provenance) => {
        importCsv(pendingFile.name, text, mapping, { format: 'csv', provenance })
        close()
      }}
    />
  )
}
