import { useEffect } from 'react'
import { usePlaybackStore } from '../store/playbackStore'
import { useTimelineStore } from '../store/timelineStore'
import type { ImportFormatTag } from '../types/annotation'
import { boxesTrackingColumnMapping, stepsStandardColumnMapping } from '../utils/csvImport/columnMapping'
import { importCsv } from '../utils/csvImport/loadCsv'
import { importTracking } from '../utils/csvImport/loadTracking'

// One session from the AI pipeline: the video, its bounding boxes (tracking file) and its
// per-step behaviour labels (CSV, "DARE AI Steps" preset).
const TEST_SESSION = 'ce_20260923_Canon_MVI_0114'
const TEST_VIDEO_URL = `/test-data/${TEST_SESSION}.MP4`
const TEST_BOXES_URL = `/test-data/${TEST_SESSION}_boxes.csv`
const TEST_STEPS_URL = `/test-data/${TEST_SESSION}_steps.csv`

/**
 * TEMPORARY dev convenience: auto-loads the local test video and its annotation files on
 * startup so there's no need to click through every file picker on every reload while
 * iterating. `test-data/` is only reachable through the Vite dev server, so this is a
 * no-op in a production build. Enable/disable via the `useDevTestData()` call in App.tsx.
 *
 * The video is fetched whole into memory (~1.2 GB for this session), so the first load
 * takes a moment.
 */
// loadAnnotations ADDS a file rather than replacing one, so each loader below must guard
// itself individually against double-loading on a StrictMode double-invoke or fast-refresh
// remount — checked by this specific fileName + format, not just "something is loaded".
function alreadyLoaded(fileName: string, format: ImportFormatTag): boolean {
  const { fileOrder, filesById } = useTimelineStore.getState()
  return fileOrder.some((id) => filesById[id].csvFileName === fileName && filesById[id].tags.format === format)
}

async function fetchText(url: string): Promise<string | null> {
  const response = await fetch(url)
  return response.ok ? response.text() : null
}

const fileNameOf = (url: string) => url.split('/').pop()!

export function useDevTestData() {
  useEffect(() => {
    if (!import.meta.env.DEV) return

    // The fetch itself takes a while for a large video — show "Loading…" from the start, not
    // just once setVideoFile hands the file to the <video> element.
    const { setVideoLoading } = usePlaybackStore.getState()
    setVideoLoading(true)
    fetch(TEST_VIDEO_URL)
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!blob) {
          setVideoLoading(false)
          return
        }
        usePlaybackStore.getState().setVideoFile(new File([blob], fileNameOf(TEST_VIDEO_URL), { type: blob.type }))
      })
      .catch(() => setVideoLoading(false))

    // Loaded sequentially (not fired off in parallel) so insertion order — and so the
    // Files list / Timeline group order, which follows it — is deterministic: behaviour
    // steps first, then the tracking file.
    ;(async () => {
      const stepsText = await fetchText(TEST_STEPS_URL).catch(() => null)
      if (stepsText) {
        const fileName = fileNameOf(TEST_STEPS_URL)
        if (!alreadyLoaded(fileName, 'csv')) {
          importCsv(fileName, stepsText, stepsStandardColumnMapping(), { format: 'csv', provenance: 'ai-generated' })
        }
      }

      const boxesText = await fetchText(TEST_BOXES_URL).catch(() => null)
      if (boxesText) {
        const fileName = fileNameOf(TEST_BOXES_URL)
        if (!alreadyLoaded(fileName, 'tracking')) importTracking(fileName, boxesText, boxesTrackingColumnMapping(), 'ai-generated')
      }
    })()
  }, [])
}
