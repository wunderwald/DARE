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
 * Moves one edge of an event to `time` (in the same array, assumed sorted by
 * start). Direction decides what happens at a neighbor: dragging *into* the
 * neighbor pushes its matching edge along (clamped so the neighbor never
 * drops below `minDuration` itself), while dragging *away* from it leaves
 * the neighbor exactly where it was, opening or growing a gap. This is a
 * plain comparison against the neighbor's current boundary each call, not a
 * sticky "these two are linked" state — so a single continuous drag can
 * close a gap and then keep going, pushing the neighbor, without needing a
 * separate gesture, while the reverse drag can freely pull back away again.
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
    const upperBound = next ? next.end - minDuration : maxTime
    const newEnd = Math.min(Math.max(time, event.start + minDuration), upperBound)

    updated[index] = { ...event, end: newEnd, edited: true }
    if (next && newEnd > next.start) {
      updated[index + 1] = { ...next, start: newEnd, edited: true }
    }
  } else {
    const prev = events[index - 1]
    const lowerBound = prev ? prev.start + minDuration : minTime
    const newStart = Math.max(Math.min(time, event.end - minDuration), lowerBound)

    updated[index] = { ...event, start: newStart, edited: true }
    if (prev && newStart < prev.end) {
      updated[index - 1] = { ...prev, end: newStart, edited: true }
    }
  }

  return updated
}

interface ValidatableEvent {
  id: string
  valid: boolean | null
}

interface WithMembers {
  members?: object[]
}

/** Applies `patch` to an event — and, for a merged event (see utils/eventMerge.ts), to every
 * one of its members too: a group's validation, note and label belong to all its parts. */
function patchWithMembers<T extends WithMembers>(event: T, patch: Record<string, unknown>): T {
  const next = { ...event, ...patch } as T
  if (event.members) next.members = event.members.map((member) => ({ ...member, ...patch }))
  return next
}

/** Sets valid to the given verdict, or back to null (unreviewed) if that same verdict was already selected (toggle off). */
export function setEventValidation<T extends ValidatableEvent & WithMembers>(events: T[], eventId: string, valid: boolean): T[] {
  return events.map((event) => {
    if (event.id !== eventId) return event
    return patchWithMembers(event, { valid: event.valid === valid ? null : valid })
  })
}

interface NotableEvent {
  id: string
  validationNote: string
}

export function setEventNote<T extends NotableEvent & WithMembers>(events: T[], eventId: string, note: string): T[] {
  return events.map((event) => (event.id === eventId ? patchWithMembers(event, { validationNote: note }) : event))
}

interface RelabelableEvent {
  id: string
  key: string
  edited: boolean
}

/** Changes an event's label (`key`) and marks it as manually edited — a no-op (same array
 * back) if the event doesn't exist or already has that label, so re-selecting the current
 * label doesn't flag an untouched event as edited. */
export function setEventKey<T extends RelabelableEvent & WithMembers>(events: T[], eventId: string, key: string): T[] {
  const index = events.findIndex((event) => event.id === eventId)
  if (index === -1 || events[index].key === key) return events
  const next = events.slice()
  next[index] = patchWithMembers(events[index], { key, edited: true })
  return next
}
