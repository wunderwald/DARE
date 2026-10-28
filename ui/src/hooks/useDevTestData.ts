import { useEffect } from 'react'
import { usePlaybackStore } from '../store/playbackStore'
import { useTimelineStore } from '../store/timelineStore'
import { importCsvWithLegacyStandardMapping } from '../utils/csvImport/loadCsv'
import { importLoopy } from '../utils/csvImport/loadLoopy'
import { importSolomon } from '../utils/csvImport/loadSolomon'

const TEST_VIDEO_URL = '/test-data/1I7A2261.mov'
const TEST_CSV_URL = '/test-data/1I7A2261.csv'
// Two of the synthetic diff-test fixtures (see generate_behaviour_annotations.js),
// each loaded with only its "behaviour"/"Behavior" lane checked — mirrors the subset a
// user would actually pick in the real import dialog, rather than importing every
// category these multi-category fixtures contain.
const TEST_LOOPY_CSV_URL = '/test-data/generated/1I7A2261__loopy__pc0.0253_pt0.0253__7a1dfc.csv'
const TEST_SOLOMON_CSV_URL = '/test-data/generated/1I7A2261__solomon__pc0.0253_pt0.0253__ab8973.csv'

/**
 * TEMPORARY dev convenience: auto-loads the local test video and CSV on
 * startup so there's no need to click through both file pickers on every
 * reload while iterating. `test-data/` is gitignored and only reachable
 * through the Vite dev server, so this is a no-op in a production build.
 * Remove the `useDevTestData()` call in App.tsx to disable.
 */
// loadAnnotations ADDS a file rather than replacing one, so each loader below must guard
// itself individually against double-loading on a StrictMode double-invoke or fast-refresh
// remount — checked by this specific fileName, not just "something is loaded", since
// several distinct fixtures are loaded side by side here.
function alreadyLoaded(fileName: string): boolean {
  const { fileOrder, filesById } = useTimelineStore.getState()
  return fileOrder.some((id) => filesById[id].csvFileName === fileName)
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

    fetch(TEST_CSV_URL)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        if (!text) return
        const fileName = TEST_CSV_URL.split('/').pop()!
        if (alreadyLoaded(fileName)) return
        importCsvWithLegacyStandardMapping(fileName, text)
      })
      .catch(() => {})

    // Only the "behaviour" lane — same subset a user would check in the real Loopy import
    // dialog, not every category this multi-category fixture happens to contain.
    fetch(TEST_LOOPY_CSV_URL)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        if (!text) return
        const fileName = TEST_LOOPY_CSV_URL.split('/').pop()!
        if (alreadyLoaded(fileName)) return
        importLoopy(fileName, text, ['behaviour'], { format: 'loopy', provenance: 'ai-generated' })
      })
      .catch(() => {})

    // Only the "Behavior" column — the single-subject file's lone equivalent of the
    // Loopy fixture's "behaviour" category above.
    fetch(TEST_SOLOMON_CSV_URL)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        if (!text) return
        const fileName = TEST_SOLOMON_CSV_URL.split('/').pop()!
        if (alreadyLoaded(fileName)) return
        importSolomon(fileName, text, 0, ['Behavior'], { format: 'solomon', provenance: 'ai-generated' })
      })
      .catch(() => {})
  }, [])
}
