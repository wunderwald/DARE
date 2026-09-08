import type { ChangeEvent } from 'react'
import type { TimelineCategory } from '../../store/timelineStore'
import { useTimelineStore } from '../../store/timelineStore'

interface CategoryRowProps {
  category: TimelineCategory
}

export function CategoryRow({ category }: CategoryRowProps) {
  const updateCategory = useTimelineStore((state) => state.updateCategory)

  const handleNameChange = (event: ChangeEvent<HTMLInputElement>) =>
    updateCategory(category.id, { name: event.target.value })

  const handleColorChange = (event: ChangeEvent<HTMLInputElement>) =>
    updateCategory(category.id, { color: event.target.value })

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
      <span className="category-row__type">
        {category.type === 'durational' ? 'Durational' : 'Momentary'}
      </span>
    </div>
  )
}
