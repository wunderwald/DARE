import type { BehaviourEvent } from '../../store/timelineStore'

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

/** Fixed semantic colors for the per-frame `state` field, which is what actually drives the
 * bounding-box overlay's color (bbox reliability at this exact frame), as distinct from the
 * per-event `category` used above (agreement between trajectories over the whole event). */
export const STATE_COLORS: Record<string, string> = {
  confident: '#1aa260',
  weak: '#f2c744',
  contested: '#d93025',
}

export function stateColor(state: string): string {
  return STATE_COLORS[state] ?? DEFAULT_TRACKING_COLOR
}

// Successive multiples of the golden angle spread hues as evenly as possible
// around the color wheel without knowing the total count up front, so
// distinct colors keep being generated no matter how many analysis classes
// show up — unlike indexing into a fixed-size palette, which would start
// repeating colors (and conflating unrelated classes) once the class count
// exceeded the palette's length.
const GOLDEN_ANGLE_DEGREES = 137.508

function colorForIndex(index: number): string {
  const hue = (index * GOLDEN_ANGLE_DEGREES) % 360
  return `hsl(${hue.toFixed(1)}, 65%, 55%)`
}

/** Assigns each distinct analysis class a color, in first-seen order. Behaviour events are
 * colored by their analysis class rather than their raw behaviour label (of which there are
 * many more distinct values), so related behaviours group visually. */
export function buildAnalysisClassColorMap(events: BehaviourEvent[]): Map<string, string> {
  const colors = new Map<string, string>()
  for (const event of events) {
    if (event.analysisClass !== null && !colors.has(event.analysisClass)) {
      colors.set(event.analysisClass, colorForIndex(colors.size))
    }
  }
  return colors
}

export function analysisClassColor(colors: Map<string, string>, analysisClass: string | null): string {
  return analysisClass !== null ? (colors.get(analysisClass) ?? DEFAULT_TRACKING_COLOR) : DEFAULT_TRACKING_COLOR
}
