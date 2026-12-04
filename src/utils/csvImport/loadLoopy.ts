import { useTimelineStore } from '../../store/timelineStore'
import type { FileTags } from '../../types/annotation'
import { filterLoopyLanes, parseLoopyAnnotationCsv } from './loopyAnnotationParser'

/** The one place that actually commits a parsed Loopy file to the store — mirrors
 * loadCsv.ts's importCsv. */
export function importLoopy(fileName: string, csvText: string, selectedCategories: string[], tags: FileTags): void {
  const parsed = parseLoopyAnnotationCsv(csvText)
  const filtered = filterLoopyLanes(parsed, new Set(selectedCategories))
  useTimelineStore.getState().loadAnnotations(fileName, filtered, tags)
}
