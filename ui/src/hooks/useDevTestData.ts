import { useEffect } from 'react'
import { usePlaybackStore } from '../store/playbackStore'
import { useTimelineStore } from '../store/timelineStore'
import { buildTimelineImport, parseTimelineCsv } from '../components/TimelinePane/csv'

const TEST_VIDEO_URL = '/test-data/1I7A2261.mov'
const TEST_CSV_URL = '/test-data/timeline-events.csv'

/**
 * TEMPORARY dev convenience: auto-loads the local test video and CSV on
 * startup so there's no need to click through both file pickers on every
 * reload while iterating. `test-data/` is gitignored and only reachable
 * through the Vite dev server, so this is a no-op in a production build.
 * Remove the `useDevTestData()` call in App.tsx to disable.
 */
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
        const { categories, events } = buildTimelineImport(parseTimelineCsv(text))
        useTimelineStore.getState().loadFromCsv(TEST_CSV_URL.split('/').pop()!, categories, events)
      })
      .catch(() => {})
  }, [])
}
