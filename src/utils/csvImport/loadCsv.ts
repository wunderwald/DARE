import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { ColumnMapping, FileTags } from '../../types/annotation'
import { parseGenericAnnotationCsv } from './genericAnnotationParser'

/** The one place that actually commits a parsed CSV to the store — used both by the
 * import dialog's confirm step and, headless, by useDevTestData. */
export function importCsv(fileName: string, csvText: string, mapping: ColumnMapping, tags: FileTags): void {
  const parsed = parseGenericAnnotationCsv(csvText, mapping, usePlaybackStore.getState().fps)
  useTimelineStore.getState().loadAnnotations(fileName, parsed, tags)
}
