import type { CategoricalValue, LaneColumnMapping } from '../types/annotation'

/** How a list column's items are separated within one CSV cell. */
export const LIST_SEPARATOR = ';'

/** Splits one list-column cell into its items — trimmed, blanks dropped, file order kept. */
export function parseListCell(raw: string): string[] {
  return raw
    .split(LIST_SEPARATOR)
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

/** A single comparable string for one value — lists joined with the separator, so two
 * lists compare equal exactly when they hold the same items in the same order. Used for
 * event grouping and diff comparison. */
export function categoricalValueKey(value: CategoricalValue | undefined): string {
  if (value === undefined) return ''
  return Array.isArray(value) ? value.join(LIST_SEPARATOR) : value
}

/** Human-readable text for one value — lists as comma-separated items. */
export function formatCategoricalValue(value: CategoricalValue): string {
  return Array.isArray(value) ? value.join(', ') : value
}

export function isEmptyCategoricalValue(value: CategoricalValue): boolean {
  return Array.isArray(value) ? value.length === 0 : value === ''
}

/** Every column that splits events in this lane: plain categorical and list columns. */
export function splittingColumns(mapping: LaneColumnMapping): string[] {
  return [...mapping.categoricalColumns, ...(mapping.listColumns ?? [])]
}
