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

/** Assigns each distinct behaviour label a palette color, in first-seen order. */
export function buildBehaviourColorMap(events: BehaviourEvent[]): Map<string, string> {
  const colors = new Map<string, string>()
  for (const event of events) {
    if (!colors.has(event.behaviour)) colors.set(event.behaviour, PALETTE[colors.size % PALETTE.length])
  }
  return colors
}

export function behaviourColor(colors: Map<string, string>, behaviour: string): string {
  return colors.get(behaviour) ?? DEFAULT_TRACKING_COLOR
}
