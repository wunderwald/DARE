import { useEffect } from 'react'
import { usePlaybackStore } from '../store/playbackStore'
import { useTimelineStore } from '../store/timelineStore'
import type { ImportFormatTag } from '../types/annotation'
import { legacyTrackingColumnMapping } from '../utils/csvImport/columnMapping'
import { importCsvWithLegacyStandardMapping } from '../utils/csvImport/loadCsv'
import { importTracking } from '../utils/csvImport/loadTracking'
import { importLoopy } from '../utils/csvImport/loadLoopy'
import { importSolomon } from '../utils/csvImport/loadSolomon'

const TEST_VIDEO_URL = '/test-data/v1/1I7A2261.mov'
// The legacy combined file: loaded once for its behaviour columns (as a CSV import) and
// once more for its tracking columns (as a separate tracking file).
const TEST_CSV_URL = '/test-data/v1/1I7A2261.csv'
// Two of the synthetic diff-test fixtures (see generate_behaviour_annotations.js),
// each loaded with only its "behaviour"/"Behavior" lane checked — mirrors the subset a
// user would actually pick in the real import dialog, rather than importing every
// category these multi-category fixtures contain.
const TEST_LOOPY_CSV_URL = '/test-data/generated/1I7A2261__loopy__pc0.0253_pt0.0253__afc7b6.csv'
const TEST_SOLOMON_CSV_URL = '/test-data/generated/1I7A2261__solomon__pc0.0253_pt0.0253__95cdd2.csv'

/**
 * TEMPORARY dev convenience: auto-loads the local test video and CSV on
 * startup so there's no need to click through both file pickers on every
 * reload while iterating. `test-data/` is only reachable through the Vite
 * dev server, so this is a no-op in a production build.
 * Remove the `useDevTestData()` call in App.tsx to disable.
 */
// loadAnnotations ADDS a file rather than replacing one, so each loader below must guard
// itself individually against double-loading on a StrictMode double-invoke or fast-refresh
// remount — checked by this specific fileName + format, not just "something is loaded",
// since several distinct fixtures (and one file under two formats) are loaded side by side.
function alreadyLoaded(fileName: string, format: ImportFormatTag): boolean {
  const { fileOrder, filesById } = useTimelineStore.getState()
  return fileOrder.some((id) => filesById[id].csvFileName === fileName && filesById[id].tags.format === format)
}

async function fetchText(url: string): Promise<string | null> {
  const response = await fetch(url)
  return response.ok ? response.text() : null
}

export function useDevTestData() {
  useEffect(() => {
    if (!import.meta.env.DEV) return

    fetch(TEST_VIDEO_URL)
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!blob) return
        const fileName = TEST_VIDEO_URL.split('/').pop()!
        usePlaybackStore.getState().setVideoFile(new File([blob], fileName, { type: blob.type }))
      })
      .catch(() => {})

    // Loaded sequentially (not fired off in parallel) so insertion order — and so the
    // Files list / Timeline group order, which follows it — is deterministic: the legacy
    // CSV always lands first, then the two Loopy/Solomon diff fixtures after it, rather
    // than whichever fetch happens to resolve first.
    ;(async () => {
      const csvText = await fetchText(TEST_CSV_URL).catch(() => null)
      if (csvText) {
        const fileName = TEST_CSV_URL.split('/').pop()!
        if (!alreadyLoaded(fileName, 'csv')) importCsvWithLegacyStandardMapping(fileName, csvText)
        if (!alreadyLoaded(fileName, 'tracking')) importTracking(fileName, csvText, legacyTrackingColumnMapping(), 'ai-generated')
      }

      // Only the "behaviour" lane — same subset a user would check in the real Loopy
      // import dialog, not every category this multi-category fixture happens to contain.
      // Tagged human-made: these fixtures stand in for a second rater's annotations (the
      // diff workflow's actual use case) even though they were synthetically generated —
      // 'ai-generated' would misrepresent them in the diff's AI-vs-human opinion split.
      const loopyText = await fetchText(TEST_LOOPY_CSV_URL).catch(() => null)
      if (loopyText) {
        const fileName = TEST_LOOPY_CSV_URL.split('/').pop()!
        if (!alreadyLoaded(fileName, 'loopy')) importLoopy(fileName, loopyText, ['behaviour'], { format: 'loopy', provenance: 'human-made' })
      }

      // Only the "Behavior" column — the single-subject file's lone equivalent of the
      // Loopy fixture's "behaviour" category above. Also tagged human-made — see above.
      const solomonText = await fetchText(TEST_SOLOMON_CSV_URL).catch(() => null)
      if (solomonText) {
        const fileName = TEST_SOLOMON_CSV_URL.split('/').pop()!
        if (!alreadyLoaded(fileName, 'solomon')) {
          importSolomon(fileName, solomonText, 0, ['Behavior'], { format: 'solomon', provenance: 'human-made' })
        }
      }
    })()
  }, [])
}
