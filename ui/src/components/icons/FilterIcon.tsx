import type { SVGProps } from 'react'

// Shared by the filter-popup buttons in DataSheetPane and TimelinePane — styled to match
// the stroke-based icon set in PaneIcons.tsx (20x20 viewBox, currentColor stroke).
export function FilterIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M3 4h14l-5.5 7v5l-3 1.3v-6.3Z" />
    </svg>
  )
}
