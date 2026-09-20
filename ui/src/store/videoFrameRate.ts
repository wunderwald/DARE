/**
 * Reads the real frame rate out of an MP4/MOV file's own container metadata
 * (the `stts` sample-duration table on its video track), rather than
 * guessing or defaulting. Both formats share the ISO base media file format
 * box structure, so the same walk works for either. Boxes we don't care
 * about (most importantly `mdat`, which holds the actual encoded video data
 * and can be hundreds of megabytes) are skipped by their declared size
 * without reading their contents, so this stays cheap regardless of file size.
 */

interface FileBox {
  type: string
  start: number
  end: number
  headerSize: number
}

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  )
}

/** Reads just a box's header (up to 16 bytes, for the rare 64-bit size case) at a file offset. */
async function readBoxHeader(
  file: File,
  offset: number,
): Promise<{ size: number; type: string; headerSize: number } | null> {
  if (offset + 8 > file.size) return null
  const buffer = await file.slice(offset, Math.min(offset + 16, file.size)).arrayBuffer()
  if (buffer.byteLength < 8) return null
  const view = new DataView(buffer)

  let size = view.getUint32(0)
  const type = readFourCC(view, 4)
  let headerSize = 8

  if (size === 1) {
    if (buffer.byteLength < 16) return null
    size = Number(view.getBigUint64(8))
    headerSize = 16
  } else if (size === 0) {
    size = file.size - offset
  }

  return size >= headerSize ? { size, type, headerSize } : null
}

/** Finds a top-level box by walking the file, skipping over everything else by size alone. */
async function findTopLevelBox(file: File, type: string): Promise<FileBox | null> {
  let offset = 0
  while (offset < file.size) {
    const header = await readBoxHeader(file, offset)
    if (!header) return null
    if (header.type === type) return { type, start: offset, end: offset + header.size, headerSize: header.headerSize }
    offset += header.size
  }
  return null
}

function readBoxAt(view: DataView, offset: number, limit: number): FileBox | null {
  if (offset + 8 > limit) return null
  let size = view.getUint32(offset)
  const type = readFourCC(view, offset + 4)
  let headerSize = 8

  if (size === 1) {
    if (offset + 16 > limit) return null
    size = Number(view.getBigUint64(offset + 8))
    headerSize = 16
  } else if (size === 0) {
    size = limit - offset
  }

  return size >= headerSize ? { type, start: offset, end: offset + size, headerSize } : null
}

function findChildBox(view: DataView, type: string, start: number, end: number): FileBox | null {
  let offset = start
  while (offset < end) {
    const box = readBoxAt(view, offset, end)
    if (!box) return null
    if (box.type === type) return box
    offset = box.end
  }
  return null
}

function findAllChildBoxes(view: DataView, type: string, start: number, end: number): FileBox[] {
  const boxes: FileBox[] = []
  let offset = start
  while (offset < end) {
    const box = readBoxAt(view, offset, end)
    if (!box) break
    if (box.type === type) boxes.push(box)
    offset = box.end
  }
  return boxes
}

/** mdhd: version(1) + flags(3) + [creation/modification time + timescale, sized by version]. */
function readMdhdTimescale(view: DataView, mdhd: FileBox): number | null {
  const base = mdhd.start + mdhd.headerSize
  const version = view.getUint8(base)
  const timescaleOffset = base + 1 + 3 + (version === 1 ? 16 : 8)
  return timescaleOffset + 4 <= mdhd.end ? view.getUint32(timescaleOffset) : null
}

/** stts: version(1) + flags(3) + entry_count(4) + (sample_count, sample_delta) pairs.
 * Picks the delta from the entry with the most samples, i.e. the dominant (constant)
 * frame duration, in case there's a handful of odd entries elsewhere in the table. */
function readDominantSttsDelta(view: DataView, stts: FileBox): number | null {
  const base = stts.start + stts.headerSize
  const entryCount = view.getUint32(base + 4)
  let bestCount = -1
  let bestDelta: number | null = null

  for (let i = 0, offset = base + 8; i < entryCount && offset + 8 <= stts.end; i += 1, offset += 8) {
    const sampleCount = view.getUint32(offset)
    const sampleDelta = view.getUint32(offset + 4)
    if (sampleCount > bestCount && sampleDelta > 0) {
      bestCount = sampleCount
      bestDelta = sampleDelta
    }
  }

  return bestDelta
}

/** Resolves to the video track's frame rate, or null if the file isn't ISO-BMFF (MP4/MOV) or lacks the expected boxes. */
export async function detectVideoFrameRate(file: File): Promise<number | null> {
  try {
    const moov = await findTopLevelBox(file, 'moov')
    if (!moov) return null

    const buffer = await file.slice(moov.start + moov.headerSize, moov.end).arrayBuffer()
    const view = new DataView(buffer)
    const end = view.byteLength

    for (const trak of findAllChildBoxes(view, 'trak', 0, end)) {
      const mdia = findChildBox(view, 'mdia', trak.start + trak.headerSize, trak.end)
      if (!mdia) continue

      const hdlr = findChildBox(view, 'hdlr', mdia.start + mdia.headerSize, mdia.end)
      if (!hdlr) continue
      // hdlr: version(1) + flags(3) + pre_defined(4) + handler_type(4)
      const handlerType = readFourCC(view, hdlr.start + hdlr.headerSize + 8)
      if (handlerType !== 'vide') continue

      const mdhd = findChildBox(view, 'mdhd', mdia.start + mdia.headerSize, mdia.end)
      const minf = findChildBox(view, 'minf', mdia.start + mdia.headerSize, mdia.end)
      if (!mdhd || !minf) continue

      const stbl = findChildBox(view, 'stbl', minf.start + minf.headerSize, minf.end)
      if (!stbl) continue

      const stts = findChildBox(view, 'stts', stbl.start + stbl.headerSize, stbl.end)
      if (!stts) continue

      const timescale = readMdhdTimescale(view, mdhd)
      const delta = readDominantSttsDelta(view, stts)
      if (timescale && delta) return timescale / delta
    }

    return null
  } catch {
    return null
  }
}
