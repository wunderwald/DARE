interface ColumnSelectProps {
  headers: string[]
  value: string
  onChange: (value: string) => void
  isMissing: (value: string) => boolean
  placeholder?: string
  ariaLabel?: string
  /** Makes the placeholder option selectable, so the choice can be cleared back to ''. */
  clearable?: boolean
}

/** A column-picking <select> that, when its current value isn't one of `headers` (e.g. a
 * preset built for a different file), adds that value as its own option so it still shows
 * up rather than rendering blank, and highlights the control red via `isMissing`. */
export function ColumnSelect({ headers, value, onChange, isMissing, placeholder = 'Choose…', ariaLabel, clearable = false }: ColumnSelectProps) {
  const missing = isMissing(value)
  return (
    <select
      aria-label={ariaLabel}
      className={missing ? 'import-dialog__column-select import-dialog__column-select--missing' : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="" disabled={!clearable}>
        {placeholder}
      </option>
      {missing && (
        <option value={value}>
          {value} — not in file
        </option>
      )}
      {headers.map((header) => (
        <option key={header} value={header}>
          {header}
        </option>
      ))}
    </select>
  )
}
