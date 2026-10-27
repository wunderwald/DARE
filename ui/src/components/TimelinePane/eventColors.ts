export const DEFAULT_EVENT_COLOR = '#5a5a5a'

// The additive recurrence by the golden ratio conjugate spreads points as evenly as
// possible over an interval without knowing the total count up front (the same idea as the
// more commonly-seen "golden angle over 360°" trick) — reused below both to pick each
// lane's own hue (seeded by its id) and to space distinct keys within one lane.
const GOLDEN_RATIO_CONJUGATE = 0.6180339887498949
const MIN_SATURATION = 50
const MAX_SATURATION = 100
const LIGHTNESS = 55

/**
 * A deterministic, well-distributed hue for a lane id — "random-looking" but stable across
 * renders/reloads for the same id (a simple string hash seeds the golden-ratio sequence).
 * One lane can mean the fixed tracking lane, the one behaviour lane a plain CSV/Solomon
 * Coder file has, or — for Loopy, or a Solomon import with several categories checked — any
 * one of several independent behaviour lanes a single file declares. Spread across the full
 * hue wheel (not one narrow band shared by every lane) specifically so a file with many
 * lanes still reads as visually distinct categories rather than every lane blurring
 * together into the same handful of hues.
 */
export function laneHue(laneId: string): number {
  let hash = 0
  for (let i = 0; i < laneId.length; i += 1) hash = (hash * 31 + laneId.charCodeAt(i)) >>> 0
  const seed = (hash % 10000) / 10000
  return ((seed + GOLDEN_RATIO_CONJUGATE) % 1) * 360
}

function colorForSaturation(hue: number, saturation: number): string {
  return `hsl(${hue.toFixed(1)}, ${saturation.toFixed(1)}%, ${LIGHTNESS}%)`
}

/**
 * Assigns each distinct key value within one lane the lane's own hue at a different
 * saturation (half-saturated to full), in first-seen order, evenly spaced across however
 * many distinct values turn up — so within a lane, different event types are
 * distinguishable by saturation, while every lane's events share one recognizable hue. A
 * lane with only one distinct value gets full saturation (the most legible choice when
 * there's nothing else to tell it apart from).
 */
export function buildKeyColorMap(keys: Iterable<string | null>, hue: number): Map<string, string> {
  const distinctKeys: string[] = []
  const seen = new Set<string>()
  for (const key of keys) {
    if (key !== null && !seen.has(key)) {
      seen.add(key)
      distinctKeys.push(key)
    }
  }

  const colors = new Map<string, string>()
  distinctKeys.forEach((key, index) => {
    const saturation =
      distinctKeys.length <= 1
        ? MAX_SATURATION
        : MIN_SATURATION + ((MAX_SATURATION - MIN_SATURATION) * index) / (distinctKeys.length - 1)
    colors.set(key, colorForSaturation(hue, saturation))
  })
  return colors
}

export function keyColor(colors: Map<string, string>, key: string | null): string {
  return key !== null ? (colors.get(key) ?? DEFAULT_EVENT_COLOR) : DEFAULT_EVENT_COLOR
}
