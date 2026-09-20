/**
 * Pure array-editing helpers behind the Timeline's cut/slide-edge tools.
 * Events of both lanes share the same shape for editing purposes (an id, a
 * [start, end) range, and an `edited` flag), so one generic implementation
 * covers tracking and behaviour events alike — the store just calls these
 * with whichever typed array is relevant and gets the same type back.
 */

interface EditableRangedEvent {
  id: string
  start: number
  end: number
  edited: boolean
}

/**
 * Splits the event at `atTime` into two events sharing that boundary, unless
 * the cut would leave either side shorter than `minDuration` (too close to
 * an edge), in which case the array is returned unchanged.
 */
export function splitEventAt<T extends EditableRangedEvent>(
  events: T[],
  eventId: string,
  atTime: number,
  minDuration: number,
): T[] {
  const index = events.findIndex((event) => event.id === eventId)
  if (index === -1) return events

  const event = events[index]
  if (atTime - event.start < minDuration || event.end - atTime < minDuration) return events

  const first: T = { ...event, id: crypto.randomUUID(), end: atTime, edited: true }
  const second: T = { ...event, id: crypto.randomUUID(), start: atTime, edited: true }
  return [...events.slice(0, index), first, second, ...events.slice(index + 1)]
}

/**
 * Moves one edge of an event to `time`, clamped so the event never drops
 * below `minDuration` and never crosses past its neighbor's own opposite
 * edge (in the same array, assumed sorted by start). If the dragged edge is
 * currently touching that neighbor, the neighbor's matching edge moves along
 * with it, keeping them contiguous — but a drag starting from a genuine gap
 * only closes that gap up to the neighbor's boundary, without also dragging
 * the neighbor along on the same gesture (that only starts once they touch).
 * `minTime`/`maxTime` bound the very first/last event, which have no
 * neighbor on that side to clamp against.
 */
export function resizeEventEdge<T extends EditableRangedEvent>(
  events: T[],
  eventId: string,
  edge: 'start' | 'end',
  time: number,
  minDuration: number,
  minTime: number,
  maxTime: number,
): T[] {
  const index = events.findIndex((event) => event.id === eventId)
  if (index === -1) return events

  const event = events[index]
  const updated = [...events]

  if (edge === 'end') {
    const next = events[index + 1]
    const wasTouchingNext = next !== undefined && event.end === next.start
    const upperBound = next ? (wasTouchingNext ? next.end - minDuration : next.start) : maxTime
    const newEnd = Math.min(Math.max(time, event.start + minDuration), upperBound)

    updated[index] = { ...event, end: newEnd, edited: true }
    if (next && wasTouchingNext) {
      updated[index + 1] = { ...next, start: newEnd, edited: true }
    }
  } else {
    const prev = events[index - 1]
    const wasTouchingPrev = prev !== undefined && event.start === prev.end
    const lowerBound = prev ? (wasTouchingPrev ? prev.start + minDuration : prev.end) : minTime
    const newStart = Math.max(Math.min(time, event.end - minDuration), lowerBound)

    updated[index] = { ...event, start: newStart, edited: true }
    if (prev && wasTouchingPrev) {
      updated[index - 1] = { ...prev, end: newStart, edited: true }
    }
  }

  return updated
}
