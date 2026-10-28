import type { DiffOpinion } from '../../types/annotation'

export interface ScoredOption {
  value: string
  score: number
  voters: DiffOpinion[]
}

/** Tallies each distinct value among one reason's opinions into a vote score — human-made
 * opinions count double — sorted highest-first. Drives a resolve dropdown's option order
 * and its default (the top entry). Null-valued opinions (the `missing` reason's absent
 * references) are skipped — there's no value there to vote with. */
export function scoreOptions(opinions: DiffOpinion[]): ScoredOption[] {
  const byValue = new Map<string, ScoredOption>()
  for (const opinion of opinions) {
    if (opinion.value === null) continue
    const weight = opinion.sourceProvenance === 'human-made' ? 2 : 1
    const existing = byValue.get(opinion.value)
    if (existing) {
      existing.score += weight
      existing.voters.push(opinion)
    } else {
      byValue.set(opinion.value, { value: opinion.value, score: weight, voters: [opinion] })
    }
  }
  return [...byValue.values()].sort((a, b) => b.score - a.score)
}
