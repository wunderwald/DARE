import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { ColumnMapping, FileTags } from '../../types/annotation'
import { legacyStandardColumnMapping } from './columnMapping'
import { parseGenericAnnotationCsv } from './genericAnnotationParser'

/** The one place that actually commits a parsed CSV to the store — used both by the
 * import dialog's confirm step and by importCsvWithLegacyStandardMapping below. */
export function importCsv(fileName: string, csvText: string, mapping: ColumnMapping, tags: FileTags): void {
  const parsed = parseGenericAnnotationCsv(csvText, mapping, usePlaybackStore.getState().fps)
  useTimelineStore.getState().loadAnnotations(fileName, parsed, tags)
}

/** The direct, dialog-free load path for a file already known to match the legacy
 * standard schema — used by useDevTestData, which must stay fully headless. */
export function importCsvWithLegacyStandardMapping(fileName: string, csvText: string): void {
  importCsv(fileName, csvText, legacyStandardColumnMapping(), { format: 'csv', provenance: 'ai-generated' })
}
