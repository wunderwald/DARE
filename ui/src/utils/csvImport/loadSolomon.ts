import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { ColumnMapping, FileTags } from '../../types/annotation'
import { parseSolomonAnnotationCsv } from './solomonAnnotationParser'

/** The one place that actually commits a parsed Solomon Coder file to the store — mirrors
 * loadCsv.ts's importCsv. */
export function importSolomon(fileName: string, csvText: string, subjectIndex: number, mapping: ColumnMapping, tags: FileTags): void {
  const parsed = parseSolomonAnnotationCsv(csvText, subjectIndex, mapping, usePlaybackStore.getState().fps)
  useTimelineStore.getState().loadAnnotations(fileName, parsed, tags)
}
