import { useId, useState } from 'react'
import { useDismissableMenu } from '../../hooks/useDismissableMenu'

interface TagListProps {
  label: string
  help: string
  tags: string[]
  /** Suggestions offered for autocomplete/the + button — already-added tags are excluded
   * by the caller (each tag list's own `tags`, filtered out of its own options). */
  options: string[]
  /** True for a tag (e.g. from a preset built for a different file) that isn't actually a
   * column in the currently loaded file — rendered as a red chip. */
  isMissing: (tag: string) => boolean
  onAdd: (tag: string) => void
  onRemove: (tag: string) => void
}

/** A text field populated with chips: type a column name (autocompleted against `options`
 * via a native datalist) and either press Enter or pick the suggestion to add it, or click
 * a chip's own × to remove it. Restricted to exact matches against `options` — this isn't
 * free-text, every tag has to be a real column in the file. */
export function TagList({ label, help, tags, options, isMissing, onAdd, onRemove }: TagListProps) {
  const [draft, setDraft] = useState('')
  const listId = useId()
  const [helpOpen, setHelpOpen, helpRef] = useDismissableMenu<HTMLSpanElement>()
  const availableOptions = options.filter((option) => !tags.includes(option))

  const commitDraft = () => {
    const value = draft.trim()
    if (value !== '' && availableOptions.includes(value)) {
      onAdd(value)
      setDraft('')
    }
  }

  // Picking a suggestion from the datalist fires a change event with the exact option
  // text — commit right away so there's no separate add step, while free typing that
  // hasn't (yet) landed on a full match just keeps updating the draft.
  const handleChange = (value: string) => {
    if (availableOptions.includes(value)) {
      onAdd(value)
      setDraft('')
    } else {
      setDraft(value)
    }
  }

  return (
    <div className="import-dialog__tag-list">
      <div className="import-dialog__tag-list-label">
        <span>{label}</span>
        <span className="import-dialog__help-wrap" ref={helpRef}>
          <button
            type="button"
            className="import-dialog__help"
            onClick={() => setHelpOpen((open) => !open)}
            aria-expanded={helpOpen}
            aria-label={`Help: ${label}`}
          >
            ?
          </button>
          {helpOpen && (
            <div className="import-dialog__help-popover" role="tooltip">
              {help}
            </div>
          )}
        </span>
      </div>
      <div className="import-dialog__tag-list-tags">
        {tags.map((tag) => (
          <span key={tag} className={isMissing(tag) ? 'import-dialog__tag import-dialog__tag--missing' : 'import-dialog__tag'}>
            {tag}
            <button type="button" onClick={() => onRemove(tag)} aria-label={`Remove ${tag}`}>
              ×
            </button>
          </span>
        ))}
        <input
          className="import-dialog__tag-input"
          list={listId}
          value={draft}
          placeholder={tags.length === 0 ? 'Add column…' : ''}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            commitDraft()
          }}
        />
        <datalist id={listId}>
          {availableOptions.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      </div>
    </div>
  )
}
