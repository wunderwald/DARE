export interface CsvTable {
  headers: string[]
  rows: string[][]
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

/** Disambiguates repeated header names ("Time", "Time" -> "Time", "Time (2)") so every
 * header has a unique case-insensitive key — the column-mapping system (buildColumnIndex)
 * looks columns up by name, and a genuine duplicate (seen in real Solomon Coder exports)
 * would otherwise make the second occurrence permanently unaddressable. A no-op for any
 * file without duplicate headers. */
function dedupeHeaders(headers: string[]): string[] {
  const seenCounts = new Map<string, number>()
  return headers.map((header) => {
    const key = header.trim().toLowerCase()
    const count = (seenCounts.get(key) ?? 0) + 1
    seenCounts.set(key, count)
    return count === 1 ? header : `${header} (${count})`
  })
}

/** Parses a CSV's full text into a header row + body rows. */
export function parseCsvTable(text: string): CsvTable {
  const lines = parseCsvLines(text)
  if (lines.length === 0) return { headers: [], rows: [] }
  const [rawHeaders, ...rows] = lines
  return { headers: dedupeHeaders(rawHeaders), rows }
}

/** Just the header row — used by the import dialog to show column-mapping choices
 * without parsing (and validating) the whole file up front. */
export function peekCsvHeaders(text: string): string[] {
  return parseCsvTable(text).headers
}
