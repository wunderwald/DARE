import type { ColumnMapping, TrackingColumnMapping } from '../../types/annotation'
import {
  boxesTrackingColumnMapping,
  eventsStandardColumnMapping,
  legacyStandardColumnMapping,
  stepsStandardColumnMapping,
  legacyTrackingColumnMapping,
  missingMappingColumns,
  missingTrackingMappingColumns,
} from './columnMapping'

export interface ImportPreset {
  name: string
  mapping: ColumnMapping
}

export interface TrackingImportPreset {
  name: string
  mapping: TrackingColumnMapping
}

/** Built-in presets offered in the CSV import dialog's preset dropdown. */
export const FACTORY_PRESETS: ImportPreset[] = [
  { name: 'DARE AI Frames', mapping: legacyStandardColumnMapping() },
  { name: 'DARE AI Events', mapping: eventsStandardColumnMapping() },
  { name: 'DARE AI Steps', mapping: stepsStandardColumnMapping() },
]

/** Built-in presets offered in the tracking import dialog. Order matters for auto-matching
 * (see findMatchingTrackingPreset): the legacy preset references more columns than the boxes
 * one, so it has to be tried first — a legacy combined file also has every column the boxes
 * preset needs. */
export const TRACKING_FACTORY_PRESETS: TrackingImportPreset[] = [
  { name: 'DARE AI Frames (tracking)', mapping: legacyTrackingColumnMapping() },
  { name: 'DARE AI Boxes', mapping: boxesTrackingColumnMapping() },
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

/** Tracking counterpart of findMatchingPreset. */
export function findMatchingTrackingPreset(headers: string[]): TrackingImportPreset | null {
  return TRACKING_FACTORY_PRESETS.find((preset) => missingTrackingMappingColumns(preset.mapping, headers).length === 0) ?? null
}
