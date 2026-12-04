import { usePlaybackStore } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { FileTags, TrackingColumnMapping } from '../../types/annotation'
import { parseTrackingCsv } from './trackingAnnotationParser'

/** The one place that actually commits a parsed tracking CSV to the store — mirrors
 * loadCsv.ts's importCsv. Tracking files are always tagged format 'tracking'. */
export function importTracking(
  fileName: string,
  csvText: string,
  mapping: TrackingColumnMapping,
  provenance: FileTags['provenance'],
): string {
  const parsed = parseTrackingCsv(csvText, mapping, usePlaybackStore.getState().fps)
  return useTimelineStore.getState().loadAnnotations(fileName, parsed, { format: 'tracking', provenance })
}
