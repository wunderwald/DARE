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

/** Parses a CSV's full text into a header row + body rows. */
export function parseCsvTable(text: string): CsvTable {
  const lines = parseCsvLines(text)
  if (lines.length === 0) return { headers: [], rows: [] }
  const [headers, ...rows] = lines
  return { headers, rows }
}

/** Just the header row — used by the import dialog to show column-mapping choices
 * without parsing (and validating) the whole file up front. */
export function peekCsvHeaders(text: string): string[] {
  return parseCsvTable(text).headers
}
