import type { CategoricalValue, GenericEvent } from '../types/annotation'
import { findActiveEvent } from '../store/timelineSelectors'
import { categoricalValueKey } from './categoricalValue'

export const DEFAULT_MERGE_THRESHOLD_S = 1

export interface MergeResult {
  events: GenericEvent[]
  /** Merged (meta) events created. */
  groupCount: number
  /** Original events that ended up inside a merged event. */
  mergedEventCount: number
  /** Flickers absorbed into a merged event of another label (and relabeled). */
  absorbedCount: number
}

function isShort(event: GenericEvent, threshold: number): boolean {
  return event.end - event.start <= threshold
}

/** A flicker taken into a merged event of another label: relabeled, remembering the old one. */
function absorb(event: GenericEvent, key: string): GenericEvent {
  return { ...event, key, originalKey: event.originalKey ?? event.key, edited: true }
}

/** Categorical fields with the same value on every member — what the meta event itself
 * carries (tooltips, diff, export). Event Details shows the member at the playhead instead. */
function commonCategorical(members: GenericEvent[]): Record<string, CategoricalValue> {
  const [first, ...rest] = members
  const common: Record<string, CategoricalValue> = {}
  for (const [field, value] of Object.entries(first.categorical)) {
    const key = categoricalValueKey(value)
    if (rest.every((member) => field in member.categorical && categoricalValueKey(member.categorical[field]) === key)) {
      common[field] = value
    }
  }
  return common
}

/** Builds one meta event from its members (already relabeled to `key`). Validation: a shared
 * verdict survives, disagreeing verdicts reset to unreviewed; notes are combined. Either
 * way, the group's verdict and note are then copied onto every member. */
function buildMetaEvent(members: GenericEvent[], key: string): GenericEvent {
  const verdicts = new Set(members.map((member) => member.valid))
  const valid = verdicts.size === 1 ? members[0].valid : null
  const validationNote = [...new Set(members.map((member) => member.validationNote.trim()).filter((note) => note !== ''))].join('\n')
  const confidences = members.map((member) => member.confidence).filter((value): value is number => typeof value === 'number')
  const hasConfidence = members.some((member) => member.confidence !== undefined)

  return {
    id: crypto.randomUUID(),
    start: Math.min(...members.map((member) => member.start)),
    end: Math.max(...members.map((member) => member.end)),
    frameStart: Math.min(...members.map((member) => member.frameStart)),
    frameEnd: Math.max(...members.map((member) => member.frameEnd)),
    key,
    categorical: commonCategorical(members),
    edited: true,
    valid,
    validationNote,
    ...(hasConfidence ? { confidence: confidences.length > 0 ? Math.min(...confidences) : null } : {}),
    members: members.map((member) => ({ ...member, valid, validationNote })),
  }
}

/**
 * Auto-merge for one behaviour lane: combines events of the same label where at least one
 * of them is no longer than `threshold` seconds, walking the lane left to right.
 *
 * - An event links to the next event with the SAME label if the time between them is less
 *   than `threshold` (touching counts), and at least one of the two — or anything between
 *   them — is short (≤ threshold). Longer same-label neighbours are included this way; two
 *   long events with nothing short involved are left alone.
 * - Everything between two linked events is necessarily short (it fits in a gap shorter
 *   than the threshold). Those "flickers" (e.g. a 0.2 s Walking between two Standings) are
 *   absorbed into the group and relabeled.
 * - Left to right means an earlier group claims a flicker first when two labels alternate.
 *
 * Expects plain events (run unmergeEvents first to re-merge with a new threshold).
 */
export function mergeShortEvents(input: GenericEvent[], threshold: number): MergeResult {
  const events = [...input].sort((a, b) => a.start - b.start || a.end - b.end)
  const output: GenericEvent[] = []
  let groupCount = 0
  let mergedEventCount = 0
  let absorbedCount = 0

  let i = 0
  while (i < events.length) {
    const first = events[i]
    const members: GenericEvent[] = [first]
    let groupEnd = first.end
    let hasShort = isShort(first, threshold)
    let pending: GenericEvent[] = []
    let lastMemberIndex = i

    for (let j = i + 1; j < events.length; j += 1) {
      const candidate = events[j]
      if (candidate.start - groupEnd >= threshold) break

      if (candidate.key === first.key) {
        if (!hasShort && !isShort(candidate, threshold) && pending.length === 0) break
        members.push(...pending.map((flicker) => absorb(flicker, first.key)), candidate)
        absorbedCount += pending.length
        pending = []
        groupEnd = Math.max(groupEnd, candidate.end)
        hasShort = hasShort || isShort(candidate, threshold)
        lastMemberIndex = j
        continue
      }

      // Another label: only a short one can turn out to be a flicker, once a same-label
      // event follows close enough; a long one ends the group.
      if (!isShort(candidate, threshold)) break
      pending.push(candidate)
    }

    if (members.length > 1) {
      output.push(buildMetaEvent(members, first.key))
      groupCount += 1
      mergedEventCount += members.length
    } else {
      output.push(first)
    }
    // Pending flickers that never got absorbed are processed again on their own.
    i = lastMemberIndex + 1
  }

  return { events: output, groupCount, mergedEventCount, absorbedCount }
}

/** Splits every merged event back into its members — absorbed flickers get their original
 * label back; their validation and note (the group's, copied onto them) stay. */
export function unmergeEvents(events: GenericEvent[]): GenericEvent[] {
  const plain = events.flatMap((event) =>
    event.members
      ? event.members.map(({ originalKey, ...member }) => (originalKey !== undefined ? { ...member, key: originalKey } : member))
      : [event],
  )
  return plain.sort((a, b) => a.start - b.start || a.end - b.end)
}

/** Brings a merged event's members back in line with its own span after an edit (resize,
 * split): members are trimmed to the span (the outermost ones stretched if the span grew),
 * members left with no length are discarded, and a merged event down to a single member
 * becomes a plain event again. Returns the same object when nothing changed. */
export function normalizeMergedEvent(event: GenericEvent): GenericEvent {
  if (!event.members) return event

  let changed = false
  const kept: GenericEvent[] = []
  for (const member of event.members) {
    const isPoint = member.start === member.end
    if (isPoint) {
      if (member.start >= event.start && member.start <= event.end) kept.push(member)
      else changed = true
      continue
    }
    const start = Math.max(member.start, event.start)
    const end = Math.min(member.end, event.end)
    if (end <= start) {
      changed = true
      continue
    }
    if (start !== member.start || end !== member.end) {
      changed = true
      // A fresh id: a split hands the same member to both halves.
      kept.push({ ...member, id: crypto.randomUUID(), start, end, edited: true })
    } else {
      kept.push(member)
    }
  }

  if (kept.length > 0) {
    const first = kept[0]
    const last = kept[kept.length - 1]
    if (first.start > event.start) {
      kept[0] = { ...first, start: event.start, edited: true }
      changed = true
    }
    if (last.end < event.end) {
      kept[kept.length - 1] = { ...kept[kept.length - 1], end: event.end, edited: true }
      changed = true
    }
  }

  if (!changed) return event
  if (kept.length === 0) return { ...event, members: undefined }
  if (kept.length === 1) {
    // Down to one member: a plain event again, keeping the group's id (so selections stay)
    // and its label, verdict and note.
    const { originalKey: _originalKey, ...only } = kept[0]
    return { ...only, id: event.id, key: event.key, start: event.start, end: event.end, edited: true, valid: event.valid, validationNote: event.validationNote }
  }
  return { ...event, members: kept }
}

/** The member under `time` of a merged event (null for a plain event, or between members). */
export function memberAtTime(event: GenericEvent, time: number): GenericEvent | null {
  return event.members ? findActiveEvent(event.members, time) : null
}

/** Counts for the Merge Events pane's preview: how a re-merge with `threshold` would change
 * the lane, starting from its plain (unmerged) events. */
export function previewMerge(events: GenericEvent[], threshold: number): MergeResult & { before: number } {
  const result = mergeShortEvents(unmergeEvents(events), threshold)
  return { ...result, before: events.length }
}
