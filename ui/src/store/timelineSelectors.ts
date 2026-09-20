import type { AnnotationFrame } from './timelineStore'

/** Index of the last frame whose timeS is <= time (frames must be sorted by timeS ascending). */
export function findFrameIndexAtTime(frames: AnnotationFrame[], time: number): number {
  if (frames.length === 0) return -1
  if (time < frames[0].timeS) return 0

  let lo = 0
  let hi = frames.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (frames[mid].timeS <= time) lo = mid
    else hi = mid - 1
  }
  return lo
}

interface RangedEvent {
  start: number
  end: number
}

/** The event (if any) whose [start, end) span covers `time` (events must be sorted by start ascending). */
export function findActiveEvent<T extends RangedEvent>(events: T[], time: number): T | null {
  if (events.length === 0) return null

  let lo = 0
  let hi = events.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (events[mid].start <= time) lo = mid
    else hi = mid - 1
  }
  const candidate = events[lo]
  return candidate.start <= time && time < candidate.end ? candidate : null
}

/**
 * Up to `size` frames centered on `centerIndex`, clamped to the array bounds
 * (so a center near either end still returns as many frames as possible,
 * just off-center). Returns the slice plus the center frame's offset within it.
 */
export function frameWindow(
  frames: AnnotationFrame[],
  centerIndex: number,
  size: number,
): { frames: AnnotationFrame[]; centerOffset: number } {
  if (frames.length === 0 || centerIndex < 0) return { frames: [], centerOffset: -1 }

  const half = Math.floor(size / 2)
  let start = centerIndex - half
  let end = start + size

  if (start < 0) {
    end += -start
    start = 0
  }
  if (end > frames.length) {
    start -= end - frames.length
    end = frames.length
  }
  start = Math.max(0, start)

  return { frames: frames.slice(start, end), centerOffset: centerIndex - start }
}
