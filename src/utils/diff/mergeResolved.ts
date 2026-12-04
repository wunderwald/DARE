import type { GenericEvent } from '../../store/timelineStore'

/** The binary metadata field Diff Merge stamps onto every event it writes — "1" for an
 * event that came from the resolve lane, "0" for a (possibly trimmed) survivor of the
 * original data lane. A plain string like every other categorical field (GenericEvent has
 * no boolean field type), following the same "0"/"1" convention the legacy per-frame schema
 * already uses for its own binary flags (is_test, unusable, unclear). */
export const IS_RESOLVED_DIFF_EVENT_FIELD = 'is_resolved_diff_event'

/** The second binary metadata field Diff Merge stamps onto every event it writes — "1" only
 * for an original data-lane event that got trimmed/split by an overlapping resolve event
 * (see subtractInterval below); "0" for a resolve-sourced event and for an original event
 * that survived completely untouched. Deliberately its own explicit field rather than
 * inferred from `edited` at read time — an original event can already be `edited: true` for
 * reasons that have nothing to do with this merge (a prior manual cut/resize in Timeline),
 * so only `subtractInterval`, which actually knows which output fragments it just trimmed,
 * is in a position to say so correctly. */
export const IS_MODIFIED_THROUGH_MERGE_FIELD = 'is_modified_through_merge'

/** Baseline stamp applied to every event before any trimming happens — `isResolved` is
 * fixed for an event's whole lifetime in the merged lane, while
 * {@link IS_MODIFIED_THROUGH_MERGE_FIELD} starts "0" and is only ever flipped to "1" by
 * subtractInterval's own trim branches below. */
function withMergeFlags(event: GenericEvent, isResolved: boolean): GenericEvent {
  return {
    ...event,
    categorical: {
      ...event.categorical,
      [IS_RESOLVED_DIFF_EVENT_FIELD]: isResolved ? '1' : '0',
      [IS_MODIFIED_THROUGH_MERGE_FIELD]: '0',
    },
  }
}

/** One trimmed remainder of a fragment the cut overlapped — own fresh id (same as a manual
 * split; see timelineEdits.ts's splitEventAt), `edited: true`, and
 * {@link IS_MODIFIED_THROUGH_MERGE_FIELD} flipped on. */
function trimFragment(fragment: GenericEvent, patch: Pick<GenericEvent, 'start' | 'end'>): GenericEvent {
  return {
    ...fragment,
    ...patch,
    id: crypto.randomUUID(),
    edited: true,
    categorical: { ...fragment.categorical, [IS_MODIFIED_THROUGH_MERGE_FIELD]: '1' },
  }
}

/** Cuts `[cutStart, cutEnd)` out of every fragment, keeping whatever's left on either side —
 * an ordinary interval subtraction, the one piece of real logic behind "resolve events
 * overwrite original events": a fragment entirely inside the cut disappears, a fragment the
 * cut splits in two becomes two fresh trimmed fragments (see trimFragment), and anything
 * that doesn't overlap at all passes through completely untouched, including its own
 * identity and its `is_modified_through_merge` flag staying "0". */
function subtractInterval(fragments: GenericEvent[], cutStart: number, cutEnd: number): GenericEvent[] {
  const result: GenericEvent[] = []
  for (const fragment of fragments) {
    const overlapStart = Math.max(fragment.start, cutStart)
    const overlapEnd = Math.min(fragment.end, cutEnd)
    if (overlapStart >= overlapEnd) {
      result.push(fragment)
      continue
    }
    if (fragment.start < overlapStart) result.push(trimFragment(fragment, { start: fragment.start, end: overlapStart }))
    if (fragment.end > overlapEnd) result.push(trimFragment(fragment, { start: overlapEnd, end: fragment.end }))
  }
  return result
}

/**
 * Diff Merge's own merge strategy: resolve events overwrite the data lane outright —
 * anything in `dataEvents` that a resolve event overlaps is deleted or trimmed back to
 * whatever doesn't overlap, then every resolve event is added in on top. Every resulting
 * event carries both {@link IS_RESOLVED_DIFF_EVENT_FIELD} (where it came from) and
 * {@link IS_MODIFIED_THROUGH_MERGE_FIELD} (whether the merge itself trimmed it), so the
 * merged lane still shows, event by event, exactly what happened to it. Pure and
 * order-independent in its result (resolve events are applied earliest-start-first purely
 * so the subtraction passes are deterministic, not because later ones should "win" over
 * earlier ones — overlapping resolve events are not a case this is expected to see in
 * practice, since each comes from a distinct base occurrence).
 */
export function mergeResolvedEvents(dataEvents: GenericEvent[], resolveEvents: GenericEvent[]): GenericEvent[] {
  const sortedResolveEvents = [...resolveEvents].sort((a, b) => a.start - b.start)

  let survivors = dataEvents.map((event) => withMergeFlags(event, false))
  for (const resolveEvent of sortedResolveEvents) {
    survivors = subtractInterval(survivors, resolveEvent.start, resolveEvent.end)
  }

  const resolvedTagged = sortedResolveEvents.map((event) => withMergeFlags(event, true))
  return [...survivors, ...resolvedTagged].sort((a, b) => a.start - b.start)
}
