import { useMemo, useState } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useImportDialogStore } from '../../store/importDialogStore'
import type { PendingImportFile } from '../../store/importDialogStore'
import type { ColumnMapping } from '../../types/annotation'
import { parseCsvTable } from '../../utils/csvImport/csvTable'
import { DEFAULT_BEHAVIOUR_LANE_ID } from '../../utils/csvImport/genericAnnotationParser'
import { importSolomon } from '../../utils/csvImport/loadSolomon'
import { detectSolomonSubjectCount, parseSolomonAnnotationCsv } from '../../utils/csvImport/solomonAnnotationParser'
import { ColumnMappingDialog } from './ColumnMappingDialog'

export function ImportSolomonDialog() {
  const pendingFile = useImportDialogStore((state) => state.pendingFile)
  if (!pendingFile || pendingFile.kind !== 'solomon') return null
  return <ImportSolomonDialogContent key={pendingFile.name} pendingFile={pendingFile} />
}

function emptySolomonMapping(): ColumnMapping {
  return {
    timeColumn: '',
    timeUnit: 'seconds',
    behaviour: { keyColumn: '', categoricalColumns: [], numericalColumns: [] },
    tracking: null,
  }
}

function ImportSolomonDialogContent({ pendingFile }: { pendingFile: PendingImportFile }) {
  const close = useImportDialogStore((state) => state.close)
  const videoFps = usePlaybackStore((state) => state.fps)
  const { text } = pendingFile

  const subjectCount = useMemo(() => {
    const { headers, rows } = parseCsvTable(text)
    return detectSolomonSubjectCount(headers, rows)
  }, [text])

  const [selectedSubject, setSelectedSubject] = useState(0)

  return (
    <ColumnMappingDialog
      pendingFile={pendingFile}
      dialogTitle="Import Solomon Coder CSV"
      showPresetSection={false}
      showTrackingSection={false}
      showTimeUnitPicker={false}
      initialMapping={emptySolomonMapping()}
      defaultProvenance="human-made"
      parse={(mapping) => {
        try {
          return parseSolomonAnnotationCsv(text, selectedSubject, mapping, videoFps)
        } catch {
          return null
        }
      }}
      onImport={(mapping, provenance) => {
        importSolomon(pendingFile.name, text, selectedSubject, mapping, { format: 'solomon', provenance })
        close()
      }}
      extraSections={(mapping) => (
        <SubjectSection
          text={text}
          subjectCount={subjectCount}
          selectedSubject={selectedSubject}
          onChange={setSelectedSubject}
          mapping={mapping}
          fps={videoFps}
        />
      )}
    />
  )
}

interface SubjectSectionProps {
  text: string
  subjectCount: number
  selectedSubject: number
  onChange: (subjectIndex: number) => void
  mapping: ColumnMapping
  fps: number
}

/** Solomon Coder files code multiple subjects at once; the user has to pick exactly one to
 * import. Running the real parse for every subject on every mapping change (rather than a
 * cheaper approximation) guarantees these counts always match what Import would actually
 * produce — worth the cost for realistic file sizes (a session's samples are a few
 * thousand rows; subjectCount is a handful). */
function SubjectSection({ text, subjectCount, selectedSubject, onChange, mapping, fps }: SubjectSectionProps) {
  const counts = useMemo(
    () =>
      Array.from({ length: subjectCount }, (_, i) => {
        try {
          return parseSolomonAnnotationCsv(text, i, mapping, fps).behaviourLanes[DEFAULT_BEHAVIOUR_LANE_ID]?.length ?? 0
        } catch {
          return null
        }
      }),
    [text, subjectCount, mapping, fps],
  )

  return (
    <section className="import-dialog__section">
      <h3 className="import-dialog__section-title">Subject</h3>
      <div className="import-dialog__field-row">
        <label>Which subject to import</label>
        <select value={selectedSubject} onChange={(e) => onChange(Number(e.target.value))}>
          {Array.from({ length: subjectCount }, (_, i) => (
            <option key={i} value={i}>
              Subject {i + 1} — {counts[i] === null ? '—' : `${counts[i]} behaviour event${counts[i] === 1 ? '' : 's'}`}
            </option>
          ))}
        </select>
      </div>
    </section>
  )
}
