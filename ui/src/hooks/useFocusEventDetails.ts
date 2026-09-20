import { useLayoutStore } from '../store/layoutStore'
import { useEventDetailsStore } from '../store/eventDetailsStore'
import type { EventLane } from '../store/eventDetailsStore'

/**
 * Brings a lane into view in an Event Details pane: the only one if there's
 * just one open, otherwise the first one — but only when none of the open
 * ones are already showing this lane. Shared between the Timeline and the
 * Data Sheet, both of which let you click an event/row to focus it.
 */
export function useFocusEventDetails() {
  const layoutApi = useLayoutStore((state) => state.api)
  const laneByPaneId = useEventDetailsStore((state) => state.laneByPaneId)
  const setEventDetailsLane = useEventDetailsStore((state) => state.setLane)

  return (lane: EventLane) => {
    if (!layoutApi) return
    const eventDetailsPanels = layoutApi.panels.filter((panel) => panel.view.contentComponent === 'eventDetails')
    if (eventDetailsPanels.length === 0) return

    if (eventDetailsPanels.length === 1) {
      setEventDetailsLane(eventDetailsPanels[0].id, lane)
      return
    }

    const alreadyShowing = eventDetailsPanels.some((panel) => (laneByPaneId[panel.id] ?? 'behaviour') === lane)
    if (!alreadyShowing) {
      setEventDetailsLane(eventDetailsPanels[0].id, lane)
    }
  }
}
