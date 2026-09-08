import { useCallback } from 'react'
import { DockviewReact } from 'dockview-react'
import type { DockviewReadyEvent, IDockviewPanelProps, IDockviewHeaderActionsProps } from 'dockview-react'
import 'dockview/dist/styles/dockview.css'
import { TextPane, type TextPaneParams } from '../TextPane/TextPane'
import { PaneHeaderActions } from '../PaneHeaderActions/PaneHeaderActions'
import { usePaneStore } from '../../store/paneStore'
import './DockviewLayout.css'

const components: Record<string, (props: IDockviewPanelProps<TextPaneParams>) => React.JSX.Element> = {
  textPane: TextPane,
}

function rightHeaderActionsComponent(props: IDockviewHeaderActionsProps) {
  return <PaneHeaderActions {...props} />
}

interface InitialPane {
  id: string
  params: TextPaneParams
  position?: { direction: 'right' | 'below'; referencePanel: string }
}

// Row-first layout: the top-level split divides the screen into a top and a
// bottom row. Each row is then split into its own two columns, independently
// of the other row, so dragging a column divider in one row never resizes
// the other row's columns.
const initialPanes: InitialPane[] = [
  { id: 'pane-notes', params: { title: 'Notes', icon: 'notes', placeholder: 'Jot down notes…' } },
  {
    id: 'pane-overview',
    params: { title: 'Overview', icon: 'grid', placeholder: 'Describe the overview…' },
    position: { direction: 'below', referencePanel: 'pane-notes' },
  },
  {
    id: 'pane-terminal',
    params: { title: 'Terminal', icon: 'terminal', placeholder: 'Type a command…' },
    position: { direction: 'right', referencePanel: 'pane-notes' },
  },
  {
    id: 'pane-metrics',
    params: { title: 'Metrics', icon: 'chart', placeholder: 'Track metrics…' },
    position: { direction: 'right', referencePanel: 'pane-overview' },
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
          component: 'textPane',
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
      rightHeaderActionsComponent={rightHeaderActionsComponent}
      getTabContextMenuItems={({ group }) =>
        // Undocking is only offered from the main page; a group already
        // popped out into its own window can only be dragged back in.
        group.api.location.type === 'popout'
          ? ['float', 'separator', 'maximize', 'close']
          : ['popout', 'float', 'separator', 'maximize', 'close']
      }
      onReady={onReady}
    />
  )
}
