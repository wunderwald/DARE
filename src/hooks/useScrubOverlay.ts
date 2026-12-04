import { useCallback, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { usePlaybackStore } from '../store/playbackStore'

/**
 * Click/drag-to-seek over a container, driving the same shared playback
 * controller the timeline's ruler uses, so every playhead surface in the
 * app scrubs identically.
 */
export function useScrubOverlay(containerRef: RefObject<HTMLElement | null>, duration: number) {
  const isScrubbing = useRef(false)
  const controller = usePlaybackStore((state) => state.controller)

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const element = containerRef.current
      if (!element || duration <= 0) return 0
      const rect = element.getBoundingClientRect()
      const ratio = (clientX - rect.left) / rect.width
      return Math.min(Math.max(ratio, 0), 1) * duration
    },
    [containerRef, duration],
  )

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!controller || duration <= 0) return
    isScrubbing.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    controller.seek(timeFromClientX(event.clientX))
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!isScrubbing.current || !controller) return
    controller.seek(timeFromClientX(event.clientX))
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    isScrubbing.current = false
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return { onPointerDown, onPointerMove, onPointerUp }
}
