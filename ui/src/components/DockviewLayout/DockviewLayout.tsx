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
import { paneRegistry, getPaneDefinition, createPanelId, PANE_DRAG_MIME_TYPE } from '../../panes/registry'
import type { PaneDefinition } from '../../panes/registry'
import { usePaneStore } from '../../store/paneStore'
import { useLayoutStore } from '../../store/layoutStore'
import { fetchDefaultLayout, loadSavedLayout, saveLayout } from '../../panes/layoutPersistence'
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

/** Debounced so a drag or resize doesn't write on every intermediate frame, just once it settles. */
const SAVE_DEBOUNCE_MS = 400

function paneParamsFor(definition: PaneDefinition): PaneParams {
  return {
    ...definition.extraParams,
    title: definition.title,
    icon: definition.icon,
    removable: definition.removable,
    readOnly: definition.readOnly,
  }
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

/** How long a burst of DOM mutations must go quiet before the effect below actually calls
 * api.layout() — long enough that continuous mutation (e.g. Data Sheet's virtualized rows
 * swapping during playback) never fires it at all (the timer keeps resetting), short
 * enough that it's unnoticeable after a one-off interaction (expanding a group, a file
 * list growing) actually settles. */
const RELAYOUT_SETTLE_MS = 120

export function DockviewLayout() {
  const setActivePaneId = usePaneStore((state) => state.setActivePaneId)
  const setApi = useLayoutStore((state) => state.setApi)
  const incrementDocked = useLayoutStore((state) => state.incrementDocked)
  const decrementDocked = useLayoutStore((state) => state.decrementDocked)

  // Last known drop location from onUnhandledDragOver, used once the native
  // 'drop' event actually fires (see the effect below) to know where to dock
  // the new pane.
  const pendingDropRef = useRef<PendingDrop | null>(null)
  // dockview-core positions each panel's rendered content via its own internal overlay
  // mechanism (`.dv-render-overlay`, see RenderContainer in dockview-core), whose geometry
  // is only re-measured against its actual panel slot on dockview-recognised resize events
  // — never just because a pane's OWN content grew taller (expanding a Timeline group,
  // a file list gaining rows, …). That leaves the overlay — and so every pane's effective
  // clip/scroll boundary — pinned to a stale box until something explicitly forces
  // dockview to re-run its layout pass; a dockview-level resize (dragging a splitter) is
  // exactly such an event, which is why that's always observed to "fix" it. This watches
  // the whole dockview tree for DOM mutations and, once they settle, forces that same
  // re-layout pass ourselves via the public `api.layout(width, height, true)` escape hatch
  // (the `force` flag — dockview's own internal `forceRelayout()` does the same, at the
  // same current size, but isn't exposed on the public API).
  const dockviewRootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = dockviewRootRef.current
    if (!root) return

    let settleTimeoutId: number | undefined
    const observer = new MutationObserver(() => {
      window.clearTimeout(settleTimeoutId)
      settleTimeoutId = window.setTimeout(() => {
        const api = useLayoutStore.getState().api
        if (api) api.layout(api.width, api.height, true)
      }, RELAYOUT_SETTLE_MS)
    })
    observer.observe(root, { childList: true, subtree: true })

    return () => {
      window.clearTimeout(settleTimeoutId)
      observer.disconnect()
    }
  }, [])

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      const { api } = event
      setApi(api)

      // Registered before the initial addPanel loop below so it also
      // catches the startup panes, not just ones added/removed afterwards.
      // Looked up by the panel's registered component id (not panel.id,
      // which for non-singleton panes is a freshly generated id each time).
      api.onDidAddPanel((panel) => {
        const definition = getPaneDefinition(panel.view.contentComponent)
        if (definition) incrementDocked(definition.component)
      })

      api.onDidRemovePanel((panel) => {
        const definition = getPaneDefinition(panel.view.contentComponent)
        if (definition) decrementDocked(definition.component)
      })

      // Prefer whatever the user last had docked (saved locally, see the
      // onDidLayoutChange listener below) over the built-in default layout,
      // and the built-in default over leaving the app empty.
      void (async () => {
        const savedLayout = loadSavedLayout()
        if (savedLayout) {
          try {
            api.fromJSON(savedLayout as Parameters<typeof api.fromJSON>[0])
            return
          } catch (error) {
            console.error('Saved layout was invalid, falling back to the default layout.', error)
          }
        }

        try {
          const layout = await fetchDefaultLayout()
          api.fromJSON(layout as Parameters<typeof api.fromJSON>[0])
        } catch (error) {
          console.error('Failed to load the default layout, falling back to just the video player.', error)
          // Video Player is the one mandatory pane, so the app is never left
          // completely empty even if the layout file is missing or invalid.
          const definition = getPaneDefinition('videoPlayer')
          if (!definition) return
          api.addPanel<PaneParams>({
            id: createPanelId(definition),
            component: definition.component,
            title: definition.title,
            params: paneParamsFor(definition),
          })
        }
      })()

      // Auto-saves on any change (panel added/removed/moved/resized, active
      // panel switched, etc.), debounced so a drag doesn't write on every frame.
      let saveTimeoutId: number | undefined
      api.onDidLayoutChange(() => {
        window.clearTimeout(saveTimeoutId)
        saveTimeoutId = window.setTimeout(() => saveLayout(api.toJSON()), SAVE_DEBOUNCE_MS)
      })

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
    [setApi, incrementDocked, decrementDocked, setActivePaneId],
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

      const alreadyDocked = (useLayoutStore.getState().dockedCounts[definition.component] ?? 0) > 0
      if (definition.singleton && alreadyDocked) return

      const direction = drop ? positionToDirection(drop.position) : undefined
      const position = drop?.group
        ? { direction, referenceGroup: drop.group }
        : direction && direction !== 'within'
          ? { direction }
          : undefined

      api.addPanel<PaneParams>({
        id: createPanelId(definition),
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
    <div ref={dockviewRootRef} style={{ height: '100%', width: '100%' }}>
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
    </div>
  )
}
