import { useEffect } from 'react'
import { usePlaybackStore } from '../store/playbackStore'

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
}

/**
 * App-wide transport shortcuts, shared by the video player and the
 * timeline: space toggles play/pause, left/right arrows step one frame
 * at a time while paused, shift+left/right jumps 10 seconds. Ignored
 * while the user is typing into a field so pane text content stays
 * editable as normal.
 */
export function useTransportShortcuts() {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return

      const { controller, isPlaying } = usePlaybackStore.getState()
      if (!controller) return

      if (event.code === 'Space') {
        event.preventDefault()
        controller.togglePlay()
      } else if (event.code === 'ArrowLeft' && event.shiftKey) {
        event.preventDefault()
        controller.skip(-10)
      } else if (event.code === 'ArrowRight' && event.shiftKey) {
        event.preventDefault()
        controller.skip(10)
      } else if (event.code === 'ArrowLeft' && !isPlaying) {
        event.preventDefault()
        controller.stepFrame(-1)
      } else if (event.code === 'ArrowRight' && !isPlaying) {
        event.preventDefault()
        controller.stepFrame(1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
}
