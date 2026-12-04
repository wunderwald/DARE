import type { TimeUnit } from '../../types/annotation'

/** Parses one timecode cell ("HH:MM:SS", "MM:SS.mmm", ...) into seconds. The last
 * colon-separated part is seconds (may carry a fractional part), everything before it is
 * minutes/hours — same convention as most video editors' timecode fields. */
function parseTimecode(value: string): number {
  const parts = value.split(':')
  if (parts.length < 2) return Number(value)
  const seconds = Number(parts[parts.length - 1])
  const minutes = Number(parts[parts.length - 2])
  const hours = parts.length >= 3 ? Number(parts[parts.length - 3]) : 0
  return hours * 3600 + minutes * 60 + seconds
}

/** Converts one time-column cell to seconds per the file's declared unit. `frameRate` is
 * only consulted for the 'frames' unit (ignored, and may be 0, otherwise). */
export function parseTimeValue(raw: string, unit: TimeUnit, frameRate: number): number {
  const value = raw.trim()
  switch (unit) {
    case 'seconds':
      return Number(value)
    case 'milliseconds':
      return Number(value) / 1000
    case 'frames':
      return frameRate > 0 ? Number(value) / frameRate : Number(value)
    case 'timecode':
      return parseTimecode(value)
  }
}
