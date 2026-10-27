import type { ColumnMapping } from '../../types/annotation'
import { legacyStandardColumnMapping } from './columnMapping'

export interface ImportPreset {
  name: string
  mapping: ColumnMapping
}

/** Built-in presets offered in the import dialog's preset dropdown, alongside whatever the
 * user loads from a JSON file in the same session. */
export const FACTORY_PRESETS: ImportPreset[] = [{ name: 'DARE AI Annotations', mapping: legacyStandardColumnMapping() }]

function referencedColumns(mapping: ColumnMapping): string[] {
  const columns = [
    mapping.timeColumn,
    mapping.behaviour.keyColumn,
    ...mapping.behaviour.categoricalColumns,
    ...mapping.behaviour.numericalColumns,
  ]
  if (mapping.tracking) {
    columns.push(
      mapping.tracking.keyColumn,
      ...mapping.tracking.bboxColumns,
      ...mapping.tracking.categoricalColumns,
      ...mapping.tracking.numericalColumns,
    )
  }
  return columns.filter((column) => column !== '')
}

/** True if every column a preset's mapping references by name is actually present in this
 * file's header row (case-insensitive) — the bar for auto-applying a preset on open without
 * the user having to pick it themselves. */
export function presetMatchesHeaders(preset: ImportPreset, headers: string[]): boolean {
  const normalized = new Set(headers.map((header) => header.trim().toLowerCase()))
  return referencedColumns(preset.mapping).every((column) => normalized.has(column.trim().toLowerCase()))
}

export function exportPresetJson(name: string, mapping: ColumnMapping): string {
  const preset: ImportPreset = { name, mapping }
  return JSON.stringify(preset, null, 2)
}

/** Parses a preset previously written by exportPresetJson. Only checks the shape is
 * plausible (object with a name and the mapping's required string/array fields) — not a
 * full schema validation, since an actually-wrong column reference inside a structurally
 * valid mapping surfaces instead as a parse failure once the preset is applied to a file. */
export function parsePresetJson(text: string): ImportPreset {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Not a valid preset file: not JSON.')
  }
  if (typeof data !== 'object' || data === null) throw new Error('Not a valid preset file.')
  const { name, mapping } = data as Record<string, unknown>
  if (typeof name !== 'string' || name.trim() === '') throw new Error('Not a valid preset file: missing a name.')
  if (typeof mapping !== 'object' || mapping === null) throw new Error('Not a valid preset file: missing a column mapping.')
  const m = mapping as Partial<ColumnMapping>
  if (typeof m.timeColumn !== 'string' || typeof m.behaviour !== 'object' || m.behaviour === null) {
    throw new Error('Not a valid preset file: incomplete column mapping.')
  }
  return { name, mapping: { timeUnit: 'seconds', ...m } as ColumnMapping }
}
