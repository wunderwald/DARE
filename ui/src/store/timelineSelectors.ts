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

/**
 * The event (if any) whose span covers `time` (events must be sorted by start ascending).
 * Events in one lane aren't guaranteed non-overlapping (same-category rows in a Loopy file
 * can genuinely overlap) — a plain binary search can land on a candidate whose span has
 * already ended if its start happens to be the latest one <= time, so this walks backward
 * from that landing point through anything else starting at or before `time` until it finds
 * one that's actually still active, favoring the latest-starting ("most specific") match.
 * For non-overlapping data (the common case) this is still O(log n): the binary search's
 * own candidate is always the right one, with no backward walk needed.
 *
 * `pointTolerance` (seconds, default 0) governs zero-duration ("point") events — e.g. a
 * Loopy row with a blank Stop. Such an event has no real span to land inside via the walk
 * above, so with tolerance 0 it can only ever match `time` by exact floating-point
 * equality — which real playback time essentially never does, even right after seeking
 * straight to it (seek/frame rounding). Pass the caller's frame duration (see
 * frameDurationOf below) so a point event registers as active within one frame of its own
 * instant instead. Checked only among the couple of candidates adjacent to the binary
 * search's landing point, sufficient since point events are sparse relative to any sane
 * tolerance window.
 */
export function findActiveEvent<T extends RangedEvent>(events: T[], time: number, pointTolerance = 0): T | null {
  if (events.length === 0) return null

  let lo = 0
  let hi = events.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (events[mid].start <= time) lo = mid
    else hi = mid - 1
  }

  for (let i = lo; i >= 0; i -= 1) {
    const candidate = events[i]
    if (candidate.start > time) break
    if (candidate.start !== candidate.end && time < candidate.end) return candidate
  }

  if (pointTolerance <= 0) return null

  let best: T | null = null
  let bestDistance = pointTolerance
  for (const candidate of [events[lo - 1], events[lo], events[lo + 1]]) {
    if (!candidate || candidate.start !== candidate.end) continue
    const distance = Math.abs(candidate.start - time)
    if (distance <= bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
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
  if (startIndex >= frames.length) return null

  // A genuine zero-duration ("point") event has no real span for the usual `< event.end`
  // check to ever pass (start === end makes it unsatisfiable by any frame) — it renders as
  // a single-row marker at the nearest frame on or after its instant instead of being
  // silently dropped.
  if (event.start === event.end) return { startIndex, endIndex: startIndex }

  if (frames[startIndex].timeS >= event.end) return null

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

export interface MasterFrame {
  frameIdx: number
  timeS: number
}

/**
 * One entry per real video frame, built purely from the video's own duration/fps —
 * independent of which annotation files are loaded. This (not any one file's own `frames`)
 * is the Data Sheet's shared row axis once more than one file can be loaded at once: every
 * file's events are positioned into row ranges against THIS array via findRowRangeForEvent,
 * which only needs a `{timeS}[]` to do that — it was never actually tied to any particular
 * file's own frames to begin with. Returns an empty array if the video's fps/duration isn't
 * known yet (gates the Data Sheet's placeholder).
 */
export function buildMasterFrames(duration: number, fps: number): MasterFrame[] {
  if (duration <= 0 || fps <= 0) return []
  const step = 1 / fps
  const count = Math.ceil(duration / step)
  const frames: MasterFrame[] = new Array(count)
  for (let i = 0; i < count; i += 1) frames[i] = { frameIdx: i, timeS: i * step }
  return frames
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
