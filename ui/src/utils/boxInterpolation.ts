import type { GenericFrame } from '../types/annotation'

type Box = [number, number, number, number]

/**
 * The bounding box to draw at `time`, given the tracking sample at `index` (the last one at
 * or before `time`). Tracking data is usually sparser than the video (e.g. 5 Hz boxes on a
 * 25 fps video), so holding each sample until the next one makes the box step along behind
 * the animal. This moves it linearly from this sample's box towards the next one instead.
 *
 * Falls back to holding this sample's box (no interpolation) when:
 * - either sample has no box (e.g. "absent"): boxes appear and disappear exactly on the
 *   sample, never fade or slide in from nowhere;
 * - the next sample is missing or further away than ~1.5 sample steps (a gap in the data);
 * - the box centre would travel further than `maxJump` px between the two samples — most
 *   likely a switch to another detection, not movement, so sliding across would look wrong.
 */
export function interpolatedBox(
  frames: GenericFrame[],
  index: number,
  time: number,
  sampleStep: number,
  maxJump: number,
): Box | null {
  const current = frames[index]?.tracking?.bbox ?? null
  if (!current) return null
  const nextFrame = frames[index + 1]
  const next = nextFrame?.tracking?.bbox ?? null
  if (!next) return current

  const span = nextFrame.timeS - frames[index].timeS
  if (span <= 0 || (sampleStep > 0 && span > sampleStep * 1.5)) return current

  const centreDistance = Math.hypot((next[0] + next[2] - current[0] - current[2]) / 2, (next[1] + next[3] - current[1] - current[3]) / 2)
  if (centreDistance > maxJump) return current

  const t = Math.min(1, Math.max(0, (time - frames[index].timeS) / span))
  return [
    current[0] + (next[0] - current[0]) * t,
    current[1] + (next[1] - current[1]) * t,
    current[2] + (next[2] - current[2]) * t,
    current[3] + (next[3] - current[3]) * t,
  ]
}
