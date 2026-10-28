import type { DiffOpinion, GenericEvent } from '../../types/annotation'
import type { LoadedFile } from '../../store/timelineStore'

/** One (file, category) pair picked as a row in the Diff Source pane — `category` is a
 * behaviour lane id (see `LoadedFile.behaviourLanes`), never 'tracking'. */
export interface DiffSourceSelection {
  fileId: string
  category: string
}

/** The categorical fields common to every selected source's column mapping — what the Diff
 * Source pane's "compared fields" checklist offers beyond the always-compared name/duration. */
export function commonCategoricalFields(
  selections: DiffSourceSelection[],
  filesById: Record<string, LoadedFile>,
): string[] {
  if (selections.length === 0) return []
  const [first, ...rest] = selections.map((selection) => {
    const file = filesById[selection.fileId]
    return new Set(file?.columnMapping.behaviour.categoricalColumns ?? [])
  })
  return [...first].filter((field) => rest.every((fields) => fields.has(field)))
}

interface RangedEvent {
  start: number
  end: number
}

/** Positive/zero when the two spans overlap (touching endpoints count as a zero-width
 * overlap), negative when they don't overlap at all. */
function overlapAmount(a: RangedEvent, b: RangedEvent): number {
  return Math.min(a.end, b.end) - Math.max(a.start, b.start)
}

/** The candidate with the greatest overlap against `target`, ties broken by earliest start;
 * null if nothing overlaps at all. */
function findBestOverlap(target: RangedEvent, candidates: GenericEvent[]): GenericEvent | null {
  let best: GenericEvent | null = null
  let bestOverlap = -Infinity
  for (const candidate of candidates) {
    const overlap = overlapAmount(target, candidate)
    if (overlap < 0) continue
    if (best === null || overlap > bestOverlap || (overlap === bestOverlap && candidate.start < best.start)) {
      best = candidate
      bestOverlap = overlap
    }
  }
  return best
}

function toOpinion(
  role: DiffOpinion['role'],
  selection: DiffSourceSelection,
  value: string | null,
  event: GenericEvent | null,
  filesById: Record<string, LoadedFile>,
): DiffOpinion {
  const file = filesById[selection.fileId]
  return {
    value,
    sourceFileId: selection.fileId,
    sourceFileName: file.csvFileName,
    sourceProvenance: file.tags.provenance,
    role,
    sourceEvent: event ? { key: event.key, start: event.start, end: event.end, categorical: event.categorical } : null,
  }
}

function makeDiffEvent(reason: string, span: RangedEvent, opinions: DiffOpinion[]): GenericEvent {
  return {
    id: crypto.randomUUID(),
    start: span.start,
    end: span.end,
    // Unused — a diff file has no `frames` to index into (see loadDiffResult); Data Sheet
    // positions every event by time against the shared master frame grid, never frameStart/
    // frameEnd directly.
    frameStart: 0,
    frameEnd: 0,
    key: reason,
    // Unused — diffOpinions carries the real per-source payload instead.
    categorical: {},
    edited: false,
    valid: null,
    validationNote: '',
    diffOpinions: opinions,
  }
}

export interface BuildDiffOptions {
  base: DiffSourceSelection
  references: DiffSourceSelection[]
  /** Categorical fields to compare, beyond the always-compared name/duration — a subset of
   * commonCategoricalFields(options.base + options.references, filesById). */
  selectedFields: string[]
  toleranceS: number
  filesById: Record<string, LoadedFile>
}

interface Participant {
  role: DiffOpinion['role']
  selection: DiffSourceSelection
  event: GenericEvent
}

/**
 * For each base event, finds each reference's greatest-overlap counterpart (or none), then
 * emits one diff event per way the participants disagree:
 * - `missing`: any reference with no overlapping event at all, bundled into one diff event
 *   (opinions: the base as "present", each missing reference as `null`).
 * - `name` / `duration` / each selected field: evaluated only among the base + whichever
 *   references DID find a match — a missing reference contributes only to `missing`.
 *
 * Every emitted diff event's own span is the base event's own `[start, end]`, not a union
 * with its matched references — several base events that fragment one longer reference
 * event (e.g. a brief metadata blip splitting an otherwise-continuous bout) each stay at
 * their own distinct position instead of collapsing onto one shared, reference-dominated
 * span. Each opinion still carries its own source's full real event (see DiffOpinion.
 * sourceEvent), so nothing about the references' own actual spans is lost.
 *
 * Grouped into one lane per reason (`name`, `duration`, `missing`, or a field name) rather
 * than one flat list: a base event that disagrees in more than one way at once would
 * otherwise put two diff events at the exact same span in the same lane, and only one of
 * them is ever resolvable as "the" active event there at a given time — separate lanes
 * means both stay independently visible/selectable instead of silently shadowing each
 * other.
 */
export function buildDiffEvents(options: BuildDiffOptions): Record<string, GenericEvent[]> {
  const { base, references, selectedFields, toleranceS, filesById } = options
  const baseEvents = filesById[base.fileId]?.behaviourLanes[base.category] ?? []
  const lanes: Record<string, GenericEvent[]> = {}
  const emit = (reason: string, span: RangedEvent, opinions: DiffOpinion[]) => {
    ;(lanes[reason] ??= []).push(makeDiffEvent(reason, span, opinions))
  }

  for (const baseEvent of baseEvents) {
    const matchedParticipants: Participant[] = []
    const missingReferences: DiffSourceSelection[] = []

    for (const reference of references) {
      const candidates = filesById[reference.fileId]?.behaviourLanes[reference.category] ?? []
      const match = findBestOverlap(baseEvent, candidates)
      if (match) matchedParticipants.push({ role: 'reference', selection: reference, event: match })
      else missingReferences.push(reference)
    }

    const baseParticipant: Participant = { role: 'base', selection: base, event: baseEvent }
    const participants = [baseParticipant, ...matchedParticipants]

    if (missingReferences.length > 0) {
      const opinions: DiffOpinion[] = [
        toOpinion('base', base, 'present', baseEvent, filesById),
        ...missingReferences.map((selection) => toOpinion('reference', selection, null, null, filesById)),
      ]
      emit('missing', baseEvent, opinions)
    }

    // Nothing else to compare name/duration/fields against once every reference is missing.
    if (matchedParticipants.length === 0) continue

    // Anchored to the base event's own span, not a union with the matched references —
    // several base events that each happen to overlap the same (possibly much longer)
    // reference event stay visually distinct at their own real positions instead of all
    // collapsing onto one shared, reference-dominated span. Each reference's own actual
    // span is still fully available via its opinion's sourceEvent (see EventDetailsPane's
    // Source Events list) for resolving later.
    const span: RangedEvent = baseEvent

    const names = participants.map((p) => p.event.key.trim())
    if (new Set(names).size > 1) {
      emit('name', span, participants.map((p) => toOpinion(p.role, p.selection, p.event.key, p.event, filesById)))
    }

    const durations = participants.map((p) => p.event.end - p.event.start)
    if (Math.max(...durations) - Math.min(...durations) > toleranceS) {
      emit(
        'duration',
        span,
        participants.map((p) => toOpinion(p.role, p.selection, String(p.event.end - p.event.start), p.event, filesById)),
      )
    }

    for (const field of selectedFields) {
      const values = participants.map((p) => p.event.categorical[field] ?? '')
      if (new Set(values).size > 1) {
        emit(
          field,
          span,
          participants.map((p) => toOpinion(p.role, p.selection, p.event.categorical[field] ?? '', p.event, filesById)),
        )
      }
    }
  }

  return lanes
}
