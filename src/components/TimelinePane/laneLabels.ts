import { DEFAULT_BEHAVIOUR_LANE_ID } from '../../utils/csvImport/genericAnnotationParser'

/** Human-readable label for a lane id — 'Tracking' for the fixed tracking lane, 'Behaviour'
 * for the one default behaviour lane every plain-CSV/Solomon Coder file has, or the lane id
 * itself (e.g. a Loopy category name) for anything else, since those are already
 * human-readable text taken straight from the source file. */
export function laneDisplayLabel(laneId: string): string {
  if (laneId === 'tracking') return 'Tracking'
  if (laneId === DEFAULT_BEHAVIOUR_LANE_ID) return 'Behaviour'
  return laneId
}
