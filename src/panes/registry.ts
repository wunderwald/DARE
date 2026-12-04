import type { IDockviewPanelProps } from 'dockview-react'
import type { PaneIconKind } from '../components/icons/PaneIcons'
import type { PaneParams } from '../components/PaneTab/PaneTab'
import { VideoPane } from '../components/VideoPane/VideoPane'
import { TimelinePane } from '../components/TimelinePane/TimelinePane'
import { SpectrogramPane } from '../components/SpectrogramPane/SpectrogramPane'
import { OscillogramPane } from '../components/OscillogramPane/OscillogramPane'
import { TextPane } from '../components/TextPane/TextPane'
import { EventDetailsPane } from '../components/EventDetailsPane/EventDetailsPane'
import { DataSheetPane } from '../components/DataSheetPane/DataSheetPane'
import { IOPane } from '../components/IOPane/IOPane'
import { DiffSourcePane } from '../components/DiffSourcePane/DiffSourcePane'
import { DiffResolverPane } from '../components/DiffResolverPane/DiffResolverPane'
import { DiffMergePane } from '../components/DiffMergePane/DiffMergePane'
import { MergeEventsPane } from '../components/MergeEventsPane/MergeEventsPane'

/** MIME type used to identify an "add pane" drag started from the View menu. */
export const PANE_DRAG_MIME_TYPE = 'application/x-dare-pane'

export interface PaneDefinition {
  /** Matches the `component` id registered with dockview. */
  component: string
  /** Singleton panes: the fixed panel id. Non-singleton panes: a prefix, suffixed with a fresh id per instance. */
  paneId: string
  title: string
  icon: PaneIconKind
  /** Mandatory panes (just Video Player, for now): no remove button, so never re-addable since they're never removed. */
  removable: boolean
  /** At most one instance may be docked at a time. */
  singleton: boolean
  /** Read-write panes hold data that's only ever stored on the pane itself (e.g. typed text), so
   * closing one asks for confirmation first. Panes that only display/edit shared store state (e.g.
   * Timeline, Data Sheet) don't lose anything by closing, since the data lives on regardless. */
  readOnly: boolean
  /** Extra params merged in at creation, for pane types that need more than { title, icon, removable, readOnly }. */
  extraParams?: Record<string, unknown>
  render: (props: IDockviewPanelProps<PaneParams>) => React.JSX.Element
}

export const paneRegistry: PaneDefinition[] = [
  {
    component: 'videoPlayer',
    paneId: 'pane-video',
    title: 'Video Player',
    icon: 'video',
    removable: false,
    singleton: true,
    readOnly: true,
    render: VideoPane,
  },
  {
    component: 'ioPane',
    paneId: 'pane-io',
    title: 'I/O',
    icon: 'io',
    removable: true,
    singleton: true,
    readOnly: true,
    render: IOPane,
  },
  {
    component: 'timeline',
    paneId: 'pane-timeline',
    title: 'Timeline',
    icon: 'timeline',
    removable: true,
    singleton: false,
    readOnly: true,
    render: TimelinePane,
  },
  {
    component: 'dataSheet',
    paneId: 'pane-data-sheet',
    title: 'Data Sheet',
    icon: 'grid',
    removable: true,
    singleton: false,
    readOnly: true,
    render: DataSheetPane,
  },
  {
    component: 'eventDetails',
    paneId: 'pane-event-details',
    title: 'Event Details',
    icon: 'chart',
    removable: true,
    singleton: false,
    readOnly: false,
    render: EventDetailsPane,
  },
  {
    component: 'mergeEvents',
    paneId: 'pane-merge-events',
    title: 'Merge Events',
    icon: 'mergeEvents',
    removable: true,
    singleton: true,
    // Only transient UI state (threshold, selection) — the merges themselves live in the
    // shared store, so closing this pane loses nothing.
    readOnly: true,
    render: MergeEventsPane,
  },
  {
    component: 'diffSource',
    paneId: 'pane-diff-source',
    title: 'Diff Source',
    icon: 'diffSource',
    removable: true,
    singleton: false,
    readOnly: false,
    render: DiffSourcePane,
  },
  {
    component: 'diffResolver',
    paneId: 'pane-diff-resolver',
    title: 'Diff Resolver',
    icon: 'diffResolver',
    removable: true,
    singleton: false,
    readOnly: false,
    render: DiffResolverPane,
  },
  {
    component: 'diffMerge',
    paneId: 'pane-diff-merge',
    title: 'Diff Merge',
    icon: 'diffMerge',
    removable: true,
    singleton: false,
    readOnly: false,
    render: DiffMergePane,
  },
  {
    component: 'spectrogram',
    paneId: 'pane-spectrogram',
    title: 'Spectrogram',
    icon: 'spectrogram',
    removable: true,
    singleton: true,
    readOnly: true,
    render: SpectrogramPane,
  },
  {
    component: 'oscillogram',
    paneId: 'pane-oscillogram',
    title: 'Oscillogram',
    icon: 'oscillogram',
    removable: true,
    singleton: true,
    readOnly: true,
    render: OscillogramPane,
  },
  {
    component: 'textPane',
    paneId: 'pane-notes',
    title: 'Notes',
    icon: 'notes',
    removable: true,
    singleton: false,
    readOnly: false,
    extraParams: { placeholder: 'Take notes…' },
    render: TextPane,
  },
]

export function getPaneDefinition(component: string): PaneDefinition | undefined {
  return paneRegistry.find((definition) => definition.component === component)
}

/** A fixed id for singleton panes; a fresh id per call for non-singleton panes. */
export function createPanelId(definition: PaneDefinition): string {
  return definition.singleton ? definition.paneId : `${definition.paneId}-${crypto.randomUUID()}`
}
