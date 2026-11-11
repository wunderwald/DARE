import type { ColumnMapping } from '../../types/annotation'
import { eventsStandardColumnMapping, legacyStandardColumnMapping, missingMappingColumns } from './columnMapping'

export interface ImportPreset {
  name: string
  mapping: ColumnMapping
}

/** Built-in presets offered in the import dialog's preset dropdown. */
export const FACTORY_PRESETS: ImportPreset[] = [
  { name: 'DARE AI Frames', mapping: legacyStandardColumnMapping() },
  { name: 'DARE AI Events', mapping: eventsStandardColumnMapping() },
]

/** True if every column a preset's mapping references by name is actually present in this
 * file's header row (case-insensitive) — the bar for auto-applying a preset on open without
 * the user having to pick it themselves. */
export function presetMatchesHeaders(preset: ImportPreset, headers: string[]): boolean {
  return missingMappingColumns(preset.mapping, headers).length === 0
}

/** The first factory preset whose columns are all present in this file's header row, or
 * null if none match — what the import dialog opens with, since with more than one preset
 * there's no single "the" default anymore. */
export function findMatchingPreset(headers: string[]): ImportPreset | null {
  return FACTORY_PRESETS.find((preset) => presetMatchesHeaders(preset, headers)) ?? null
}
