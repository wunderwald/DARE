import type { ColumnMapping } from '../../types/annotation'
import { legacyStandardColumnMapping, missingMappingColumns } from './columnMapping'

export interface ImportPreset {
  name: string
  mapping: ColumnMapping
}

/** Built-in presets offered in the import dialog's preset dropdown. */
export const FACTORY_PRESETS: ImportPreset[] = [{ name: 'DARE AI Annotations', mapping: legacyStandardColumnMapping() }]

/** True if every column a preset's mapping references by name is actually present in this
 * file's header row (case-insensitive) — the bar for auto-applying a preset on open without
 * the user having to pick it themselves. */
export function presetMatchesHeaders(preset: ImportPreset, headers: string[]): boolean {
  return missingMappingColumns(preset.mapping, headers).length === 0
}
