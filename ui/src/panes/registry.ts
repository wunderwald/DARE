import type { IDockviewPanelProps } from 'dockview-react'
import type { PaneIconKind } from '../components/icons/PaneIcons'
import type { PaneParams } from '../components/PaneTab/PaneTab'
import { VideoPane } from '../components/VideoPane/VideoPane'
import { TimelinePane } from '../components/TimelinePane/TimelinePane'
import { SpectrogramPane } from '../components/SpectrogramPane/SpectrogramPane'
import { OscillogramPane } from '../components/OscillogramPane/OscillogramPane'

/** MIME type used to identify an "add pane" drag started from the View menu. */
export const PANE_DRAG_MIME_TYPE = 'application/x-dare-pane'

export interface PaneDefinition {
  /** Matches the `component` id registered with dockview. */
  component: string
  /** Stable panel id — every pane type is a singleton for now (at most one instance). */
  paneId: string
  title: string
  icon: PaneIconKind
  /** Mandatory panes (Video Player, Timeline): no remove button, and so never re-addable since they're never removed. */
  removable: boolean
  render: (props: IDockviewPanelProps<PaneParams>) => React.JSX.Element
}

export const paneRegistry: PaneDefinition[] = [
  {
    component: 'videoPlayer',
    paneId: 'pane-video',
    title: 'Video Player',
    icon: 'video',
    removable: false,
    render: VideoPane,
  },
  {
    component: 'timeline',
    paneId: 'pane-timeline',
    title: 'Timeline',
    icon: 'timeline',
    removable: false,
    render: TimelinePane,
  },
  {
    component: 'spectrogram',
    paneId: 'pane-spectrogram',
    title: 'Spectrogram',
    icon: 'spectrogram',
    removable: true,
    render: SpectrogramPane,
  },
  {
    component: 'oscillogram',
    paneId: 'pane-oscillogram',
    title: 'Oscillogram',
    icon: 'oscillogram',
    removable: true,
    render: OscillogramPane,
  },
]

export function getPaneDefinition(component: string): PaneDefinition | undefined {
  return paneRegistry.find((definition) => definition.component === component)
}

export function getPaneDefinitionByPaneId(paneId: string): PaneDefinition | undefined {
  return paneRegistry.find((definition) => definition.paneId === paneId)
}
