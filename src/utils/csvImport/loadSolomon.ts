import { useTimelineStore } from '../../store/timelineStore'
import type { FileTags } from '../../types/annotation'
import { parseSolomonAnnotationCsv } from './solomonAnnotationParser'

/** The one place that actually commits a parsed Solomon Coder file to the store — mirrors
 * loadCsv.ts's importCsv. */
export function importSolomon(fileName: string, csvText: string, subjectIndex: number, selectedColumns: string[], tags: FileTags): void {
  const parsed = parseSolomonAnnotationCsv(csvText, subjectIndex, selectedColumns)
  useTimelineStore.getState().loadAnnotations(fileName, parsed, tags)
}
