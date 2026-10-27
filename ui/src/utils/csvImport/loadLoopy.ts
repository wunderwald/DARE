import { useTimelineStore } from '../../store/timelineStore'
import type { FileTags } from '../../types/annotation'
import { parseLoopyAnnotationCsv } from './loopyAnnotationParser'

/** The one place that actually commits a parsed Loopy file to the store — mirrors
 * loadCsv.ts's importCsv. */
export function importLoopy(fileName: string, csvText: string, tags: FileTags): void {
  const parsed = parseLoopyAnnotationCsv(csvText)
  useTimelineStore.getState().loadAnnotations(fileName, parsed, tags)
}
