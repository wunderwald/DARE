import { PALETTE } from '../../store/timelineStore'
import type { TimelineCategory, TimelineEvent, TimelineEventType } from '../../store/timelineStore'

export interface ParsedCsvRow {
  category: string
  type: TimelineEventType
  start: number
  /** null for momentary (point-in-time) events. */
  end: number | null
}

/** Accepts plain seconds ("12.5") or a "[HH:]MM:SS[.ms]" timecode. */
function parseTimecode(raw: string): number {
  const value = raw.trim()
  if (!value.includes(':')) return Number(value)
  return value.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0)
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

/** Expects a header row with "category", "type" and "start" columns; "end" is required for durational rows. */
export function parseTimelineCsv(text: string): ParsedCsvRow[] {
  const lines = parseCsvLines(text)
  if (lines.length === 0) return []

  const [header, ...body] = lines
  const columnIndex = (name: string) =>
    header.findIndex((column) => column.trim().toLowerCase() === name)

  const categoryIdx = columnIndex('category')
  const typeIdx = columnIndex('type')
  const startIdx = columnIndex('start')
  const endIdx = columnIndex('end')

  if (categoryIdx === -1 || typeIdx === -1 || startIdx === -1) {
    throw new Error('CSV must have "category", "type" and "start" columns')
  }

  return body
    .map((cells) => {
      const type: TimelineEventType =
        cells[typeIdx]?.trim().toLowerCase() === 'momentary' ? 'momentary' : 'durational'
      const endRaw = endIdx !== -1 ? (cells[endIdx]?.trim() ?? '') : ''
      return {
        category: cells[categoryIdx]?.trim() ?? '',
        type,
        start: parseTimecode(cells[startIdx] ?? ''),
        end: type === 'durational' ? parseTimecode(endRaw) : null,
      }
    })
    .filter(
      (row) =>
        row.category !== '' &&
        Number.isFinite(row.start) &&
        (row.type === 'momentary' || Number.isFinite(row.end)),
    )
}

/** Turns parsed rows into categories (in first-seen order, palette-colored) and events. */
export function buildTimelineImport(rows: ParsedCsvRow[]): {
  categories: TimelineCategory[]
  events: TimelineEvent[]
} {
  const categoryOrder: string[] = []
  const categoryTypeByName = new Map<string, TimelineEventType>()
  for (const row of rows) {
    if (!categoryTypeByName.has(row.category)) {
      categoryOrder.push(row.category)
      categoryTypeByName.set(row.category, row.type)
    }
  }

  const idByName = new Map<string, string>()
  const categories: TimelineCategory[] = categoryOrder.map((name, index) => {
    const id = crypto.randomUUID()
    idByName.set(name, id)
    return {
      id,
      name,
      color: PALETTE[index % PALETTE.length],
      type: categoryTypeByName.get(name)!,
    }
  })

  const events: TimelineEvent[] = rows.map((row) => ({
    id: crypto.randomUUID(),
    categoryId: idByName.get(row.category)!,
    start: row.start,
    end: row.end,
  }))

  return { categories, events }
}
