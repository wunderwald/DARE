import type { DiffOpinion } from '../../types/annotation'

// Two disjoint hue bands so provenance is readable at a glance regardless of exactly which
// shade a given source lands on: green->blue for human-made, pink->purple for AI-generated.
const HUMAN_HUE_RANGE: [number, number] = [150, 220]
const AI_HUE_RANGE: [number, number] = [285, 335]
const SATURATION = 65
const LIGHTNESS = 58

/** Identifies one source regardless of which reason an opinion of theirs belongs to — the
 * same key a source's `name`/`duration`/field opinions all share, so one color map built
 * per diff event covers every reason's opinions together. */
export function sourceKey(opinion: Pick<DiffOpinion, 'role' | 'sourceFileId'>): string {
  return `${opinion.role}:${opinion.sourceFileId}`
}

function colorFor(index: number, total: number, [start, end]: [number, number]): string {
  // Evenly spaced (not golden-ratio-seeded, unlike eventColors.ts's laneHue) — a diff
  // event's source count is small and known upfront when this is built, so even spacing
  // within the group's own hue band maximizes separation rather than needing to cope with
  // an unbounded, incrementally-growing set.
  const hue = total <= 1 ? (start + end) / 2 : start + ((end - start) * index) / (total - 1)
  return `hsl(${hue.toFixed(1)}, ${SATURATION}%, ${LIGHTNESS}%)`
}

/** One color per unique source (role + file) among a diff event's opinions, human sources
 * drawn from HUMAN_HUE_RANGE and AI sources from AI_HUE_RANGE — reused by the marker
 * timeline, the source legend, and each dropdown option's voter dots, so a given source
 * reads as the same color everywhere in the pane. */
export function buildSourceColorMap(opinions: DiffOpinion[]): Map<string, string> {
  const firstSeenByKey = new Map<string, DiffOpinion>()
  for (const opinion of opinions) {
    const key = sourceKey(opinion)
    if (!firstSeenByKey.has(key)) firstSeenByKey.set(key, opinion)
  }

  const humanKeys = [...firstSeenByKey.entries()].filter(([, o]) => o.sourceProvenance === 'human-made').map(([key]) => key)
  const aiKeys = [...firstSeenByKey.entries()].filter(([, o]) => o.sourceProvenance === 'ai-generated').map(([key]) => key)

  const colors = new Map<string, string>()
  humanKeys.forEach((key, index) => colors.set(key, colorFor(index, humanKeys.length, HUMAN_HUE_RANGE)))
  aiKeys.forEach((key, index) => colors.set(key, colorFor(index, aiKeys.length, AI_HUE_RANGE)))
  return colors
}
