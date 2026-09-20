import type { IDockviewPanelProps } from 'dockview-react'
import type { PaneIconKind } from '../components/icons/PaneIcons'
import type { PaneParams } from '../components/PaneTab/PaneTab'
import { VideoPane } from '../components/VideoPane/VideoPane'
import { TimelinePane } from '../components/TimelinePane/TimelinePane'
import { SpectrogramPane } from '../components/SpectrogramPane/SpectrogramPane'
import { OscillogramPane } from '../components/OscillogramPane/OscillogramPane'
import { TextPane } from '../components/TextPane/TextPane'
import { EventDetailsPane } from '../components/EventDetailsPane/EventDetailsPane'

/** MIME type used to identify an "add pane" drag started from the View menu. */
export const PANE_DRAG_MIME_TYPE = 'application/x-dare-pane'

export interface PaneDefinition {
  /** Matches the `component` id registered with dockview. */
  component: string
  /** Singleton panes: the fixed panel id. Non-singleton panes: a prefix, suffixed with a fresh id per instance. */
  paneId: string
  title: string
  icon: PaneIconKind
  /** Mandatory panes (Video Player, Timeline): no remove button, so never re-addable since they're never removed. */
  removable: boolean
  /** At most one instance may be docked at a time. */
  singleton: boolean
  /** Read-write panes hold user-entered data (typed text, loaded/edited CSV data), so closing one asks for confirmation first. */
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
    component: 'timeline',
    paneId: 'pane-timeline',
    title: 'Timeline',
    icon: 'timeline',
    removable: true,
    singleton: true,
    readOnly: false,
    render: TimelinePane,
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
]

export function getPaneDefinition(component: string): PaneDefinition | undefined {
  return paneRegistry.find((definition) => definition.component === component)
}

/** A fixed id for singleton panes; a fresh id per call for non-singleton panes. */
export function createPanelId(definition: PaneDefinition): string {
  return definition.singleton ? definition.paneId : `${definition.paneId}-${crypto.randomUUID()}`
}
