import { useCallback, useEffect, useRef } from 'react'
import { DockviewReact } from 'dockview-react'
import type {
  DockviewReadyEvent,
  IDockviewPanelProps,
  IDockviewHeaderActionsProps,
  IDockviewPanelHeaderProps,
  DockviewGroupPanel,
  BuiltInContextMenuItem,
} from 'dockview-react'
import 'dockview/dist/styles/dockview.css'
import { PaneHeaderActions } from '../PaneHeaderActions/PaneHeaderActions'
import { PaneTab, type PaneParams } from '../PaneTab/PaneTab'
import {
  paneRegistry,
  getPaneDefinition,
  getPaneDefinitionByPaneId,
  PANE_DRAG_MIME_TYPE,
} from '../../panes/registry'
import { usePaneStore } from '../../store/paneStore'
import { useLayoutStore } from '../../store/layoutStore'
import './DockviewLayout.css'

const components: Record<string, (props: IDockviewPanelProps<PaneParams>) => React.JSX.Element> =
  Object.fromEntries(paneRegistry.map((definition) => [definition.component, definition.render]))

function rightHeaderActionsComponent(props: IDockviewHeaderActionsProps) {
  return <PaneHeaderActions {...props} />
}

// The tab is the pane's only title bar (icon + title); the pane content
// itself no longer repeats it.
function tabComponent(props: IDockviewPanelHeaderProps<PaneParams>) {
  return <PaneTab {...props} />
}

// Row-first layout: the top-level split divides the screen into a top and a
// bottom row. Each row is then split into its own two columns, independently
// of the other row, so dragging a column divider in one row never resizes
// the other row's columns. Keyed by paneId, not part of the pane registry
// itself since this is specific to the *initial* arrangement, not the pane
// type.
const initialPositions: Record<string, { direction: 'right' | 'below'; referencePanel: string } | undefined> = {
  'pane-video': undefined,
  'pane-timeline': { direction: 'below', referencePanel: 'pane-video' },
  'pane-spectrogram': { direction: 'right', referencePanel: 'pane-video' },
  'pane-oscillogram': { direction: 'below', referencePanel: 'pane-spectrogram' },
}

function paneParamsFor(definition: { title: string; icon: PaneParams['icon']; removable: boolean }): PaneParams {
  return { title: definition.title, icon: definition.icon, removable: definition.removable }
}

type Position = 'top' | 'bottom' | 'left' | 'right' | 'center'

function positionToDirection(position: Position): 'above' | 'below' | 'left' | 'right' | 'within' {
  switch (position) {
    case 'top':
      return 'above'
    case 'bottom':
      return 'below'
    case 'left':
      return 'left'
    case 'right':
      return 'right'
    case 'center':
      return 'within'
  }
}

interface PendingDrop {
  position: Position
  group: DockviewGroupPanel | undefined
}

export function DockviewLayout() {
  const setActivePaneId = usePaneStore((state) => state.setActivePaneId)
  const setApi = useLayoutStore((state) => state.setApi)
  const addDockedComponent = useLayoutStore((state) => state.addDockedComponent)
  const removeDockedComponent = useLayoutStore((state) => state.removeDockedComponent)

  // Last known drop location from onUnhandledDragOver, used once the native
  // 'drop' event actually fires (see the effect below) to know where to dock
  // the new pane.
  const pendingDropRef = useRef<PendingDrop | null>(null)

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      const { api } = event
      setApi(api)

      // Registered before the initial addPanel loop below so it also
      // catches the startup panes, not just ones added/removed afterwards.
      api.onDidAddPanel((panel) => {
        const definition = getPaneDefinitionByPaneId(panel.id)
        if (definition) addDockedComponent(definition.component)
      })

      api.onDidRemovePanel((panel) => {
        const definition = getPaneDefinitionByPaneId(panel.id)
        if (definition) removeDockedComponent(definition.component)
      })

      for (const definition of paneRegistry) {
        api.addPanel<PaneParams>({
          id: definition.paneId,
          component: definition.component,
          title: definition.title,
          params: paneParamsFor(definition),
          position: initialPositions[definition.paneId],
        })
      }

      api.onDidActivePanelChange((changeEvent) => {
        setActivePaneId(changeEvent.panel?.id ?? null)
      })

      // Dockview shows its own drop-position overlay for any drag it doesn't
      // recognise as one of its own internal panel drags, as long as we
      // `accept()` it here. This is what lights up the docking targets while
      // dragging an "Add Pane" menu item.
      api.onUnhandledDragOver((dragEvent) => {
        const nativeEvent = dragEvent.nativeEvent
        if (!(nativeEvent instanceof DragEvent)) return
        if (!nativeEvent.dataTransfer?.types.includes(PANE_DRAG_MIME_TYPE)) return
        pendingDropRef.current = { position: dragEvent.position, group: dragEvent.group }
        dragEvent.accept()
      })
    },
    [setApi, addDockedComponent, removeDockedComponent, setActivePaneId],
  )

  // Dockview only exposes a hook for the *hover* phase of an unrecognised
  // drag (above); the actual drop has to be caught ourselves. Capture phase
  // on window so this runs before dockview's own drop handling, regardless
  // of what it does with the event afterwards.
  useEffect(() => {
    const handleDrop = (nativeEvent: DragEvent) => {
      if (!nativeEvent.dataTransfer?.types.includes(PANE_DRAG_MIME_TYPE)) return

      const component = nativeEvent.dataTransfer.getData(PANE_DRAG_MIME_TYPE)
      const definition = getPaneDefinition(component)
      const api = useLayoutStore.getState().api
      const drop = pendingDropRef.current
      pendingDropRef.current = null
      if (!definition || !api) return

      nativeEvent.preventDefault()

      if (useLayoutStore.getState().dockedComponents.has(definition.component)) return

      const direction = drop ? positionToDirection(drop.position) : undefined
      const position = drop?.group
        ? { direction, referenceGroup: drop.group }
        : direction && direction !== 'within'
          ? { direction }
          : undefined

      api.addPanel<PaneParams>({
        id: definition.paneId,
        component: definition.component,
        title: definition.title,
        params: paneParamsFor(definition),
        position,
      })
    }

    window.addEventListener('drop', handleDrop, true)
    return () => window.removeEventListener('drop', handleDrop, true)
  }, [])

  return (
    <DockviewReact
      className="dockview-theme-dark"
      components={components}
      defaultTabComponent={tabComponent}
      rightHeaderActionsComponent={rightHeaderActionsComponent}
      getTabContextMenuItems={({ group, panel }) => {
        const removable = (panel.params as PaneParams | undefined)?.removable ?? false
        // Undocking is only offered from the main page; a group already
        // popped out into its own window can only be dragged back in.
        const base: BuiltInContextMenuItem[] =
          group.api.location.type === 'popout'
            ? ['float', 'separator', 'maximize']
            : ['popout', 'float', 'separator', 'maximize']
        return removable ? [...base, 'separator', 'close'] : base
      }}
      onReady={onReady}
    />
  )
}
