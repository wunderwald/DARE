import type { DiffOpinion, GenericEvent } from '../../types/annotation'
import type { LoadedFile } from '../../store/timelineStore'
import { categoricalValueKey, splittingColumns } from '../categoricalValue'

/** One (file, category) pair picked as a row in the Diff Source pane — `category` is a
 * behaviour lane id (see `LoadedFile.behaviourLanes`), never 'tracking'. */
export interface DiffSourceSelection {
  fileId: string
  category: string
}

/** The categorical fields (plain and list) common to every selected source's column
 * mapping — what the Diff Source pane's "compared fields" checklist offers beyond the
 * always-compared name/duration. */
export function commonCategoricalFields(
  selections: DiffSourceSelection[],
  filesById: Record<string, LoadedFile>,
): string[] {
  if (selections.length === 0) return []
  const [first, ...rest] = selections.map((selection) => {
    const file = filesById[selection.fileId]
    return new Set(file ? splittingColumns(file.columnMapping.behaviour) : [])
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
  reason: string,
  role: DiffOpinion['role'],
  selection: DiffSourceSelection,
  value: string | null,
  event: GenericEvent | null,
  filesById: Record<string, LoadedFile>,
): DiffOpinion {
  const file = filesById[selection.fileId]
  return {
    reason,
    value,
    sourceFileId: selection.fileId,
    sourceFileName: file.csvFileName,
    sourceProvenance: file.tags.provenance,
    role,
    sourceEvent: event ? { key: event.key, start: event.start, end: event.end, categorical: event.categorical } : null,
  }
}

function makeDiffEvent(label: string, span: RangedEvent, opinions: DiffOpinion[]): GenericEvent {
  return {
    id: crypto.randomUUID(),
    start: span.start,
    end: span.end,
    // Unused — a diff file has no `frames` to index into (see loadDiffResult); Data Sheet
    // positions every event by time against the shared master frame grid, never frameStart/
    // frameEnd directly.
    frameStart: 0,
    frameEnd: 0,
    key: label,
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
 * bundles every way the participants disagree into a single diff event (one event per base
 * occurrence, not one per reason) — its `diffOpinions` spans every differing reason's
 * participants at once, filterable by `.reason`:
 * - `missing`: any reference with no overlapping event at all (opinions: the base as
 *   "present", each missing reference as `null`).
 * - `name` / `duration` / each selected field: evaluated only among the base + whichever
 *   references DID find a match — a missing reference contributes only to `missing`.
 * No event is emitted at all if every reason agrees. The event's own `key` is a joined
 * summary of its reasons (e.g. "name + duration") — enough for the existing generic
 * key-based coloring/labels (Timeline, Data Sheet) to keep working unchanged.
 *
 * Its span is the base event's own `[start, end]`, not a union with its matched references
 * — several base events that fragment one longer reference event (e.g. a brief metadata
 * blip splitting an otherwise-continuous bout) each stay at their own distinct position
 * instead of collapsing onto one shared, reference-dominated span. Each opinion still
 * carries its own source's full real event (see DiffOpinion.sourceEvent), so nothing about
 * the references' own actual spans is lost.
 */
export function buildDiffEvents(options: BuildDiffOptions): GenericEvent[] {
  const { base, references, selectedFields, toleranceS, filesById } = options
  const baseEvents = filesById[base.fileId]?.behaviourLanes[base.category] ?? []
  const result: GenericEvent[] = []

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

    const reasons: string[] = []
    const opinions: DiffOpinion[] = []

    if (missingReferences.length > 0) {
      reasons.push('missing')
      opinions.push(toOpinion('missing', 'base', base, 'present', baseEvent, filesById))
      for (const selection of missingReferences) opinions.push(toOpinion('missing', 'reference', selection, null, null, filesById))
    }

    // Nothing else to compare name/duration/fields against once every reference is missing.
    if (matchedParticipants.length > 0) {
      const names = participants.map((p) => p.event.key.trim())
      if (new Set(names).size > 1) {
        reasons.push('name')
        for (const p of participants) opinions.push(toOpinion('name', p.role, p.selection, p.event.key, p.event, filesById))
      }

      const durations = participants.map((p) => p.event.end - p.event.start)
      if (Math.max(...durations) - Math.min(...durations) > toleranceS) {
        reasons.push('duration')
        for (const p of participants) {
          // Rounded, not the raw float subtraction — two sources whose durations are
          // "the same" down to floating-point noise (e.g. 8.399999999999999 vs 8.4) would
          // otherwise land in different scoreOptions buckets and never actually agree, on
          // top of rendering unreadably in the histogram.
          opinions.push(toOpinion('duration', p.role, p.selection, (p.event.end - p.event.start).toFixed(2), p.event, filesById))
        }
      }

      for (const field of selectedFields) {
        // List values compare (and become opinions) as their joined text, e.g.
        // "feral;kin;yolo" — see DiffResolverPane's commit, which splits a resolved list
        // value back into items.
        const values = participants.map((p) => categoricalValueKey(p.event.categorical[field]))
        if (new Set(values).size > 1) {
          reasons.push(field)
          for (const [i, p] of participants.entries()) {
            opinions.push(toOpinion(field, p.role, p.selection, values[i], p.event, filesById))
          }
        }
      }
    }

    if (reasons.length === 0) continue
    result.push(makeDiffEvent(reasons.join(' + '), baseEvent, opinions))
  }

  return result
}
