export const DEFAULT_EVENT_COLOR = '#5a5a5a'

// Successive multiples of the golden angle spread hues as evenly as possible
// around the color wheel without knowing the total count up front, so
// distinct colors keep being generated no matter how many distinct key values
// show up — unlike indexing into a fixed-size palette, which would start
// repeating colors (and conflating unrelated classes) once the count exceeded
// the palette's length. This is the only coloring scheme left now that a
// lane's key column is user-defined per file rather than a fixed, known set
// of legacy values (single/high/conflict, confident/weak/contested, …) —
// there's no longer a closed domain to hand-curate a palette for.
const GOLDEN_ANGLE_DEGREES = 137.508

function colorForIndex(index: number): string {
  const hue = (index * GOLDEN_ANGLE_DEGREES) % 360
  return `hsl(${hue.toFixed(1)}, 65%, 55%)`
}

/** Assigns each distinct key value a color, in first-seen order. */
export function buildKeyColorMap(keys: Iterable<string | null>): Map<string, string> {
  const colors = new Map<string, string>()
  for (const key of keys) {
    if (key !== null && !colors.has(key)) {
      colors.set(key, colorForIndex(colors.size))
    }
  }
  return colors
}

export function keyColor(colors: Map<string, string>, key: string | null): string {
  return key !== null ? (colors.get(key) ?? DEFAULT_EVENT_COLOR) : DEFAULT_EVENT_COLOR
}
