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
      <path d="M3 6h3M9 6h8M3 10h8M15 10h2M3 14h4M11 14h6" />
      <circle cx="6" cy="6" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="8" cy="14" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}
