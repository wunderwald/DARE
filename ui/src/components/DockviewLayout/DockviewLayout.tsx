import { useCallback } from 'react'
import { DockviewReact } from 'dockview-react'
import type { DockviewReadyEvent, IDockviewPanelProps, IDockviewHeaderActionsProps, IDockviewPanelHeaderProps } from 'dockview-react'
import 'dockview/dist/styles/dockview.css'
import { TextPane, type TextPaneParams } from '../TextPane/TextPane'
import { VideoPane } from '../VideoPane/VideoPane'
import { TimelinePane } from '../TimelinePane/TimelinePane'
import { SpectrogramPane } from '../SpectrogramPane/SpectrogramPane'
import { OscillogramPane } from '../OscillogramPane/OscillogramPane'
import { PaneHeaderActions } from '../PaneHeaderActions/PaneHeaderActions'
import { PaneTab, type PaneParams } from '../PaneTab/PaneTab'
import { usePaneStore } from '../../store/paneStore'
import './DockviewLayout.css'

const components: Record<string, (props: IDockviewPanelProps<PaneParams>) => React.JSX.Element> = {
  textPane: TextPane,
  videoPlayer: VideoPane,
  timeline: TimelinePane,
  spectrogram: SpectrogramPane,
  oscillogram: OscillogramPane,
}

function rightHeaderActionsComponent(props: IDockviewHeaderActionsProps) {
  return <PaneHeaderActions {...props} />
}

// The tab is the pane's only title bar (icon + title); the pane content
// itself no longer repeats it. Panes cannot be closed, so no close button.
function tabComponent(props: IDockviewPanelHeaderProps<PaneParams>) {
  return <PaneTab {...props} />
}

interface InitialPane {
  id: string
  component: string
  params: TextPaneParams
  position?: { direction: 'right' | 'below'; referencePanel: string }
}

// Row-first layout: the top-level split divides the screen into a top and a
// bottom row. Each row is then split into its own two columns, independently
// of the other row, so dragging a column divider in one row never resizes
// the other row's columns.
const initialPanes: InitialPane[] = [
  {
    id: 'pane-video',
    component: 'videoPlayer',
    params: { title: 'Video Player', icon: 'video' },
  },
  {
    id: 'pane-timeline',
    component: 'timeline',
    params: { title: 'Timeline', icon: 'timeline' },
    position: { direction: 'below', referencePanel: 'pane-video' },
  },
  {
    id: 'pane-spectrogram',
    component: 'spectrogram',
    params: { title: 'Spectrogram', icon: 'spectrogram' },
    position: { direction: 'right', referencePanel: 'pane-video' },
  },
  {
    id: 'pane-oscillogram',
    component: 'oscillogram',
    params: { title: 'Oscillogram', icon: 'oscillogram' },
    position: { direction: 'below', referencePanel: 'pane-spectrogram' },
  },
]

export function DockviewLayout() {
  const setActivePaneId = usePaneStore((state) => state.setActivePaneId)

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      const { api } = event

      for (const pane of initialPanes) {
        api.addPanel<TextPaneParams>({
          id: pane.id,
          component: pane.component,
          title: pane.params.title,
          params: pane.params,
          position: pane.position,
        })
      }

      api.onDidActivePanelChange((changeEvent) => {
        setActivePaneId(changeEvent.panel?.id ?? null)
      })
    },
    [setActivePaneId],
  )

  return (
    <DockviewReact
      className="dockview-theme-dark"
      components={components}
      defaultTabComponent={tabComponent}
      rightHeaderActionsComponent={rightHeaderActionsComponent}
      getTabContextMenuItems={({ group }) =>
        // Undocking is only offered from the main page; a group already
        // popped out into its own window can only be dragged back in.
        // Panes cannot be closed, so no close-related items are offered.
        group.api.location.type === 'popout'
          ? ['float', 'separator', 'maximize']
          : ['popout', 'float', 'separator', 'maximize']
      }
      onReady={onReady}
    />
  )
}
