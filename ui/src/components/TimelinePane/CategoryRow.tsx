import type { ChangeEvent } from 'react'
import type { TimelineCategory, TimelineEventType } from '../../store/timelineStore'
import { useTimelineStore } from '../../store/timelineStore'

interface CategoryRowProps {
  category: TimelineCategory
}

export function CategoryRow({ category }: CategoryRowProps) {
  const updateCategory = useTimelineStore((state) => state.updateCategory)
  const removeCategory = useTimelineStore((state) => state.removeCategory)

  const handleNameChange = (event: ChangeEvent<HTMLInputElement>) =>
    updateCategory(category.id, { name: event.target.value })

  const handleColorChange = (event: ChangeEvent<HTMLInputElement>) =>
    updateCategory(category.id, { color: event.target.value })

  const handleTypeChange = (event: ChangeEvent<HTMLSelectElement>) =>
    updateCategory(category.id, { type: event.target.value as TimelineEventType })

  return (
    <div className="category-row">
      <input
        type="color"
        className="category-row__color"
        value={category.color}
        onChange={handleColorChange}
        aria-label={`${category.name} color`}
      />
      <input
        type="text"
        className="category-row__name"
        value={category.name}
        onChange={handleNameChange}
      />
      <select className="category-row__type" value={category.type} onChange={handleTypeChange}>
        <option value="durational">Durational</option>
        <option value="momentary">Momentary</option>
      </select>
      <button
        type="button"
        className="category-row__remove"
        aria-label={`Remove ${category.name}`}
        onClick={() => removeCategory(category.id)}
      >
        ×
      </button>
    </div>
  )
}
