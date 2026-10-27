import type { ColumnMapping } from '../../types/annotation'
import { legacyStandardColumnMapping } from './columnMapping'

export interface ImportPreset {
  name: string
  mapping: ColumnMapping
}

/** Built-in presets offered in the import dialog's preset dropdown. */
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
