import { useLayoutStore } from '../store/layoutStore'
import { useEventDetailsStore } from '../store/eventDetailsStore'
import type { EventLane } from '../store/eventDetailsStore'

/**
 * Brings a (file, lane) pair into view in an Event Details pane: the only one if there's
 * just one open, otherwise the first one — but only when none of the open ones are already
 * showing this exact file+lane (two different files can share a lane id, e.g. both have a
 * `behaviour` lane, so the lane alone isn't enough to tell "already showing" apart). Shared
 * between the Timeline and the Data Sheet, both of which let you click an event/row to
 * focus it.
 */
export function useFocusEventDetails() {
  const layoutApi = useLayoutStore((state) => state.api)
  const selectionByPaneId = useEventDetailsStore((state) => state.selectionByPaneId)
  const setSelection = useEventDetailsStore((state) => state.setSelection)

  return (fileId: string, lane: EventLane) => {
    if (!layoutApi) return
    const eventDetailsPanels = layoutApi.panels.filter((panel) => panel.view.contentComponent === 'eventDetails')
    if (eventDetailsPanels.length === 0) return

    if (eventDetailsPanels.length === 1) {
      setSelection(eventDetailsPanels[0].id, { fileId, lane })
      return
    }

    const alreadyShowing = eventDetailsPanels.some((panel) => {
      const selection = selectionByPaneId[panel.id]
      return selection?.fileId === fileId && selection?.lane === lane
    })
    if (!alreadyShowing) {
      setSelection(eventDetailsPanels[0].id, { fileId, lane })
    }
  }
}
