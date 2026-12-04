import type { SVGProps } from 'react'

export type PaneIconKind =
  | 'grid'
  | 'notes'
  | 'terminal'
  | 'chart'
  | 'video'
  | 'timeline'
  | 'spectrogram'
  | 'oscillogram'
  | 'io'
  | 'diffSource'
  | 'diffResolver'
  | 'diffMerge'
  | 'mergeEvents'

type IconProps = SVGProps<SVGSVGElement>

const base: IconProps = {
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

function GridIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="11" y="3" width="6" height="6" rx="1" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </svg>
  )
}

function NotesIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 3h7l3 3v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M12 3v3h3" />
      <path d="M6.5 10.5h7M6.5 13.5h7M6.5 16h4" />
    </svg>
  )
}

function TerminalIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
      <path d="M5.5 8l2.5 2.5-2.5 2.5M10.5 13h4" />
    </svg>
  )
}

function ChartIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M3.5 16.5h13" />
      <rect x="5" y="10" width="2.6" height="6" rx="0.5" />
      <rect x="8.7" y="6.5" width="2.6" height="9.5" rx="0.5" />
      <rect x="12.4" y="3.5" width="2.6" height="12.5" rx="0.5" />
    </svg>
  )
}

function VideoIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
      <path d="M8.2 7.3v5.4l4.6-2.7Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function TimelineIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M2.5 15.5h15" />
      <path d="M6 15.5v-3M10 15.5v-3M14 15.5v-3" />
      <path d="M10 5.5v7" />
      <path d="M8.4 3.5h3.2l-1.6 2.4Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function SpectrogramIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="2.5" y="3" width="15" height="14" rx="1.5" />
      <path d="M4 6.5c1.2 0 1.2 1.5 2.4 1.5s1.2-2 2.4-2 1.2 2.6 2.4 2.6 1.2-3 2.4-3 1.2 1.4 2.4 1.4" />
      <path d="M4 10.5c1.2 0 1.2 1 2.4 1s1.2-1.6 2.4-1.6 1.2 2 2.4 2 1.2-2.3 2.4-2.3 1.2 1 2.4 1" />
      <path d="M4 14.2c1.2 0 1.2 .8 2.4 .8s1.2-1.3 2.4-1.3 1.2 1.6 2.4 1.6 1.2-1.8 2.4-1.8 1.2 .8 2.4 .8" />
    </svg>
  )
}

function OscillogramIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M2.5 10h2.5l1.5-5 3 10 2-7.5 1.5 4.5 1.3-2h2.7" />
    </svg>
  )
}

function IOIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M10 3v9" />
      <path d="M6.5 8.5 10 12l3.5-3.5" />
      <path d="M4 14v1.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V14" />
    </svg>
  )
}

// Two overlapping sources — what Diff Source picks between (two files, one category).
function DiffSourceIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="3" y="4" width="10" height="12" rx="1" />
      <rect x="7" y="2" width="10" height="12" rx="1" />
    </svg>
  )
}

// Two diverging paths converging back to a single resolved checkmark.
function DiffResolverIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4 4l6 6M16 4l-6 6" />
      <path d="M7.5 13.5 9.5 15.5 14 10.5" />
    </svg>
  )
}

// Two separate tracks (data lane, resolve lane) converging into one — a plain funnel/merge
// glyph, same spirit as a git-merge icon.
function DiffMergeIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="6" cy="5" r="1.8" />
      <circle cx="6" cy="15" r="1.8" />
      <circle cx="14" cy="10" r="1.8" />
      <path d="M6 6.8v2.2a4 4 0 0 0 4 4h2.3" />
      <path d="M6 13.2v-2.2" />
    </svg>
  )
}

// Three short segments joining into one long one — short events merged into a single event.
function MergeEventsIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M3 6h3M8.5 6h3M14 6h3" />
      <path d="M10 8.5v3" />
      <path d="M3 14h14" />
    </svg>
  )
}

export const paneIcons: Record<PaneIconKind, (props: IconProps) => React.JSX.Element> = {
  grid: GridIcon,
  notes: NotesIcon,
  terminal: TerminalIcon,
  chart: ChartIcon,
  video: VideoIcon,
  timeline: TimelineIcon,
  spectrogram: SpectrogramIcon,
  oscillogram: OscillogramIcon,
  io: IOIcon,
  diffSource: DiffSourceIcon,
  diffResolver: DiffResolverIcon,
  diffMerge: DiffMergeIcon,
  mergeEvents: MergeEventsIcon,
}
