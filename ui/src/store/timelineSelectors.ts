interface TimedFrame {
  timeS: number
}

/** Index of the last frame whose timeS is <= time (frames must be sorted by timeS ascending). */
export function findFrameIndexAtTime<T extends TimedFrame>(frames: T[], time: number): number {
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
 * The inclusive row-index range of `frames` covered by an event's [start, end) time span —
 * found fresh from `frames` rather than trusting the event's own frameStart/frameEnd, which
 * only reflect where it stood at CSV-parse time and go stale the moment its boundary is cut
 * or dragged (an edited boundary can also land between two frames rather than exactly on
 * one, which the two "nudge forward" loops below account for). Returns null if the event's
 * span doesn't actually contain any frame (e.g. an edit shrank it past the point of being
 * meaningful) rather than drawing a degenerate block.
 */
export function findRowRangeForEvent<T extends TimedFrame>(
  frames: T[],
  event: RangedEvent,
): { startIndex: number; endIndex: number } | null {
  let startIndex = findFrameIndexAtTime(frames, event.start)
  if (startIndex < 0) return null
  while (startIndex < frames.length && frames[startIndex].timeS < event.start) startIndex += 1
  if (startIndex >= frames.length || frames[startIndex].timeS >= event.end) return null

  let endIndex = startIndex
  while (endIndex + 1 < frames.length && frames[endIndex + 1].timeS < event.end) endIndex += 1

  return { startIndex, endIndex }
}

/** The "typical" duration of one frame, for edit-snap granularity (splitEvent/
 * resizeEventEdge) and bbox-staleness checks. Prefers 1/fps — the real sampling rate,
 * known whenever a video is loaded, which CSV import is already gated behind — over the
 * gap between the first two frames, which is only a reasonable proxy for periodic
 * per-frame data (plain CSV, Solomon Coder) and meaningless for sparse/synthetic frames
 * (Loopy's frames are just event-boundary timestamps, not real samples). */
export function frameDurationOf<T extends TimedFrame>(frames: T[], fps: number): number {
  if (fps > 0) return 1 / fps
  return frames.length > 1 ? frames[1].timeS - frames[0].timeS : 0.04
}

/**
 * Up to `size` frames centered on `centerIndex`, clamped to the array bounds
 * (so a center near either end still returns as many frames as possible,
 * just off-center). Returns the slice plus the center frame's offset within it.
 */
export function frameWindow<T>(
  frames: T[],
  centerIndex: number,
  size: number,
): { frames: T[]; centerOffset: number } {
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
