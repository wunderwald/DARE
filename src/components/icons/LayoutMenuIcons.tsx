import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

const base: IconProps = {
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

/** Plain saved-layout glyph (top bar + two panes below) — "Default Layout" only. */
export function LayoutPresetIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="3" y="3" width="14" height="14" rx="1.5" />
      <path d="M3 8.5h14" />
      <path d="M9.5 8.5v8.5" />
    </svg>
  )
}

/** Waveform bars — "Audio Analysis" preset. */
export function LayoutAudioIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4 11.5V9" />
      <path d="M7.3 14V6.5" />
      <path d="M10.6 16V4.5" />
      <path d="M13.9 13V7.5" />
      <path d="M17 10.8V9.5" />
    </svg>
  )
}

/** Shield with a checkmark — "Validation" preset. */
export function LayoutValidationIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M10 3 16 5.2v4.3c0 4-2.6 6.8-6 7.5-3.4-.7-6-3.5-6-7.5V5.2L10 3Z" />
      <path d="M7.2 10l2 2 3.6-4" />
    </svg>
  )
}

/** Two panels joined by a two-way arrow — "Diff Resolving" preset. */
export function LayoutDiffIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="2.5" y="5" width="6" height="10" rx="1" />
      <rect x="11.5" y="5" width="6" height="10" rx="1" />
      <path d="M8.7 10h2.6" />
      <path d="M10.3 8.4 11.9 10l-1.6 1.6" />
      <path d="M9.7 8.4 8.1 10l1.6 1.6" />
    </svg>
  )
}

/** Arrow up into a tray — "Load Layout from JSON…". */
export function LayoutImportIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M10 13V4" />
      <path d="M6.5 7.5 10 4l3.5 3.5" />
      <path d="M4 14v1.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V14" />
    </svg>
  )
}

/** Arrow down out of a tray — "Export Layout to JSON…". */
export function LayoutExportIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M10 3v9" />
      <path d="M6.5 8.5 10 12l3.5-3.5" />
      <path d="M4 14v1.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V14" />
    </svg>
  )
}
