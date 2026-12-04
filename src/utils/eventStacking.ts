interface StackableEvent {
  id: string
  start: number
  end: number
}

/**
 * Assigns each event a "stack row" within its own lane — 0 unless it overlaps an
 * earlier-starting, still-unfinished event already in that lane, in which case it gets the
 * first row not already occupied at its start time (a classic calendar-style greedy
 * interval layout). Same-category rows in a Loopy file can genuinely overlap in time; this
 * is what lets TimelinePane/DataSheetPane draw both as distinct, non-overlapping shapes
 * instead of stacking them visually on top of each other. Events are assumed sorted by
 * start ascending (every GenericEvent[] array in this app already is).
 */
export function assignEventStackRows(events: StackableEvent[]): Record<string, number> {
  const rowEndTimes: number[] = []
  const rows: Record<string, number> = {}
  for (const event of events) {
    let row = rowEndTimes.findIndex((end) => end <= event.start)
    if (row === -1) {
      row = rowEndTimes.length
      rowEndTimes.push(event.end)
    } else {
      rowEndTimes[row] = event.end
    }
    rows[event.id] = row
  }
  return rows
}

/** How many stacked rows a lane needs, from assignEventStackRows's result — 1 for a lane
 * with no overlap at all. */
export function stackDepthOf(rows: Record<string, number>): number {
  let max = 0
  for (const row of Object.values(rows)) max = Math.max(max, row + 1)
  return Math.max(max, 1)
}
