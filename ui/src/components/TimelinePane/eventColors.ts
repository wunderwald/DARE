export const DEFAULT_EVENT_COLOR = '#5a5a5a'

// Behaviour and tracking each get their own narrow hue band (rather than sharing the full
// color wheel) specifically so neither lane's palette drifts into red — a color that reads
// as "something's wrong" rather than just "a distinct category" — and so the two lanes
// stay visually distinguishable from each other at a glance even before reading labels.
export const BEHAVIOUR_HUE_RANGE: readonly [number, number] = [120, 175] // green → turquoise
export const TRACKING_HUE_RANGE: readonly [number, number] = [270, 330] // purple → pink

// The golden ratio conjugate's additive recurrence spreads points as evenly as possible
// over ANY interval without knowing the total count up front (the same idea as the more
// commonly-seen "golden angle over 360°" trick, just generalized to a narrower hue band)
// — distinct colors keep being generated no matter how many distinct key values show up,
// unlike indexing into a fixed-size palette, which would start repeating colors (and
// conflating unrelated classes) once the count exceeded the palette's length.
const GOLDEN_RATIO_CONJUGATE = 0.6180339887498949

function colorForIndex(index: number, hueRange: readonly [number, number]): string {
  const [hueStart, hueEnd] = hueRange
  const hueSpan = hueEnd - hueStart
  const hue = hueStart + ((index * GOLDEN_RATIO_CONJUGATE * hueSpan) % hueSpan)
  return `hsl(${hue.toFixed(1)}, 65%, 55%)`
}

/** Assigns each distinct key value a color within `hueRange`, in first-seen order. */
export function buildKeyColorMap(keys: Iterable<string | null>, hueRange: readonly [number, number]): Map<string, string> {
  const colors = new Map<string, string>()
  for (const key of keys) {
    if (key !== null && !colors.has(key)) {
      colors.set(key, colorForIndex(colors.size, hueRange))
    }
  }
  return colors
}

export function keyColor(colors: Map<string, string>, key: string | null): string {
  return key !== null ? (colors.get(key) ?? DEFAULT_EVENT_COLOR) : DEFAULT_EVENT_COLOR
}
