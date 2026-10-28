import type { GenericEvent } from '../../store/timelineStore'

/** The binary metadata field Diff Merge stamps onto every event it writes — "1" for an
 * event that came from the resolve lane, "0" for a (possibly trimmed) survivor of the
 * original data lane. A plain string like every other categorical field (GenericEvent has
 * no boolean field type), following the same "0"/"1" convention the legacy per-frame schema
 * already uses for its own binary flags (is_test, unusable, unclear). */
export const IS_RESOLVED_DIFF_EVENT_FIELD = 'is_resolved_diff_event'

function withResolvedFlag(event: GenericEvent, isResolved: boolean): GenericEvent {
  return { ...event, categorical: { ...event.categorical, [IS_RESOLVED_DIFF_EVENT_FIELD]: isResolved ? '1' : '0' } }
}

/** Cuts `[cutStart, cutEnd)` out of every fragment, keeping whatever's left on either side —
 * an ordinary interval subtraction, the one piece of real logic behind "resolve events
 * overwrite original events": a fragment entirely inside the cut disappears, a fragment the
 * cut splits in two becomes two fresh fragments (own id each, `edited: true`, same as a
 * manual split — see timelineEdits.ts's splitEventAt), and anything that doesn't overlap at
 * all passes through completely untouched, including its own identity. */
function subtractInterval(fragments: GenericEvent[], cutStart: number, cutEnd: number): GenericEvent[] {
  const result: GenericEvent[] = []
  for (const fragment of fragments) {
    const overlapStart = Math.max(fragment.start, cutStart)
    const overlapEnd = Math.min(fragment.end, cutEnd)
    if (overlapStart >= overlapEnd) {
      result.push(fragment)
      continue
    }
    if (fragment.start < overlapStart) result.push({ ...fragment, id: crypto.randomUUID(), end: overlapStart, edited: true })
    if (fragment.end > overlapEnd) result.push({ ...fragment, id: crypto.randomUUID(), start: overlapEnd, edited: true })
  }
  return result
}

/**
 * Diff Merge's own merge strategy: resolve events overwrite the data lane outright —
 * anything in `dataEvents` that a resolve event overlaps is deleted or trimmed back to
 * whatever doesn't overlap, then every resolve event is added in on top, each one stamped
 * with {@link IS_RESOLVED_DIFF_EVENT_FIELD} so the merged lane still shows, event by event,
 * which ones came from where. Pure and order-independent in its result (resolve events are
 * applied earliest-start-first purely so the subtraction passes are deterministic, not
 * because later ones should "win" over earlier ones — overlapping resolve events are not a
 * case this is expected to see in practice, since each comes from a distinct base
 * occurrence).
 */
export function mergeResolvedEvents(dataEvents: GenericEvent[], resolveEvents: GenericEvent[]): GenericEvent[] {
  const sortedResolveEvents = [...resolveEvents].sort((a, b) => a.start - b.start)

  let survivors = dataEvents.map((event) => withResolvedFlag(event, false))
  for (const resolveEvent of sortedResolveEvents) {
    survivors = subtractInterval(survivors, resolveEvent.start, resolveEvent.end)
  }

  const resolvedTagged = sortedResolveEvents.map((event) => withResolvedFlag(event, true))
  return [...survivors, ...resolvedTagged].sort((a, b) => a.start - b.start)
}
