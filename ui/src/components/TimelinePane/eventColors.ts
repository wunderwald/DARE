import type { BehaviourEvent } from '../../store/timelineStore'
import { PALETTE } from '../../store/timelineStore'

/** Fixed semantic colors for tracking quality, since single/high/conflict have an
 * intrinsic meaning (agreement between trajectories), unlike behaviour labels. */
export const TRACKING_CATEGORY_COLORS: Record<string, string> = {
  single: '#00b8d9',
  high: '#1aa260',
  conflict: '#d93025',
}
export const DEFAULT_TRACKING_COLOR = '#5a5a5a'

export function trackingColor(category: string): string {
  return TRACKING_CATEGORY_COLORS[category] ?? DEFAULT_TRACKING_COLOR
}

/** Assigns each distinct analysis class a palette color, in first-seen order. Behaviour
 * events are colored by their analysis class (a small, fixed set) rather than their raw
 * behaviour label (many more distinct values), so related behaviours group visually. */
export function buildAnalysisClassColorMap(events: BehaviourEvent[]): Map<string, string> {
  const colors = new Map<string, string>()
  for (const event of events) {
    if (event.analysisClass !== null && !colors.has(event.analysisClass)) {
      colors.set(event.analysisClass, PALETTE[colors.size % PALETTE.length])
    }
  }
  return colors
}

export function analysisClassColor(colors: Map<string, string>, analysisClass: string | null): string {
  return analysisClass !== null ? (colors.get(analysisClass) ?? DEFAULT_TRACKING_COLOR) : DEFAULT_TRACKING_COLOR
}
