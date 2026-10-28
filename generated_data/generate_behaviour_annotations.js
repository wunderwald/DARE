#!/usr/bin/env node
'use strict'

/**
 * Generates a synthetic Loopy or Solomon Coder annotation file for testing the Diff
 * workflow: a "behaviour" category derived from a real AI-generated base CSV (perturbed by
 * two independent probabilities — swap an event's label, or nudge one of its edges), plus
 * filler data copied from a real Loopy/Solomon reference file for every other category/
 * column, looped or trimmed to the base file's own duration.
 *
 * To get a diffable pair, run this twice against the same BASE/ref (e.g. once with both
 * probabilities at 0 for a pristine conversion, once with them nonzero for a modified
 * copy), then load both into the app and diff them.
 *
 * Usage:
 *   node generate_behaviour_annotations.js BASE=<ai_gen.csv> TYPE=<solomon|loopy> \
 *     [SOLOMON_REF=<solomon.csv>] [LOOPY_REF=<loopy.csv>] \
 *     [PROB_DIFF_CATEGORY=<0..1>] [PROB_DIFF_TIMING=<0..1>]
 *
 * TYPE=loopy requires LOOPY_REF; TYPE=solomon requires SOLOMON_REF. Both probabilities
 * default to 0 (no perturbation — useful for generating a pristine baseline file).
 */

const fs = require('fs')
const path = require('path')

// ---------------------------------------------------------------------------
// CSV parsing/writing — same quoting rules as the app's own csvTable.ts/exportAnnotations.ts
// ---------------------------------------------------------------------------

function parseCsvText(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') inQuotes = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  const nonEmpty = rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
  const [headers, ...dataRows] = nonEmpty
  return { headers: headers || [], rows: dataRows }
}

function parseCsvFile(filePath) {
  return parseCsvText(fs.readFileSync(filePath, 'utf8'))
}

function csvField(value) {
  const str = String(value === undefined || value === null ? '' : value)
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}

function writeCsvFile(filePath, rowsOfFields) {
  const text = rowsOfFields.map((fields) => fields.map(csvField).join(',')).join('\r\n') + '\r\n'
  fs.writeFileSync(filePath, text)
}

function columnIndex(headers, name, required = true) {
  const i = headers.findIndex((header) => header.trim().toLowerCase() === name.toLowerCase())
  if (i === -1 && required) throw new Error(`Expected a "${name}" column, found: ${headers.join(', ')}`)
  return i
}

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = {}
  for (const arg of argv) {
    const eq = arg.indexOf('=')
    if (eq === -1) throw new Error(`Expected KEY=VALUE, got "${arg}"`)
    args[arg.slice(0, eq)] = arg.slice(eq + 1)
  }
  return args
}

function requireArg(args, key) {
  const value = args[key]
  if (value === undefined || value === '') throw new Error(`Missing required argument ${key}=...`)
  return value
}

function parseProbability(value, name) {
  if (value === undefined) return 0
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`${name} must be a number between 0 and 1, got "${value}"`)
  return n
}

// ---------------------------------------------------------------------------
// (a) Modified behaviour data — derived from BASE, then perturbed
// ---------------------------------------------------------------------------

// The same categorical columns the app's own "legacy standard" mapping folds into the
// behaviour lane's event-grouping key (see ui/src/utils/csvImport/columnMapping.ts's
// legacyStandardColumnMapping) — a change in any of these, even with an unchanged
// `behaviour` label, ends the current event in the UI, so it must here too.
const BEHAVIOUR_CATEGORICAL_COLUMNS = ['analysis_class', 'unusable', 'unclear', 'is_test', 'test_id', 'test_stratum']

/** Parses the AI-generated base CSV (the app's "legacy standard" per-frame schema). */
function parseBaseCsv(filePath) {
  const { headers, rows } = parseCsvFile(filePath)
  const timeIdx = columnIndex(headers, 'time_s')
  const behaviourIdx = columnIndex(headers, 'behaviour')
  const categoricalIdx = BEHAVIOUR_CATEGORICAL_COLUMNS.map((name) => columnIndex(headers, name, false))
  const sessionIdx = columnIndex(headers, 'session', false)
  const sessionId = sessionIdx !== -1 && rows.length > 0 ? rows[0][sessionIdx] : ''
  const step = computeTypicalStep(rows, timeIdx)
  return { rows, timeIdx, behaviourIdx, categoricalIdx, sessionId, step }
}

/** Median row-to-row `time_s` delta — matches the app's own
 * genericAnnotationParser.ts::computeTypicalStep exactly (median, not just the first pair's
 * delta, so one irregular gap near the start doesn't skew every later contiguity check). It
 * is used the same way here: as the "is this the next row or a genuine gap" threshold in
 * deriveBehaviourEvents below. */
function computeTypicalStep(rows, timeIdx) {
  if (rows.length < 2) return 0
  const deltas = []
  for (let i = 1; i < rows.length; i += 1) deltas.push(Number(rows[i][timeIdx]) - Number(rows[i - 1][timeIdx]))
  deltas.sort((a, b) => a - b)
  return deltas[Math.floor(deltas.length / 2)]
}

/**
 * One event per run of rows the app's own groupContiguousFrames (genericAnnotationParser.ts)
 * would keep together: the same `behaviour` label AND the same value in every one of
 * BEHAVIOUR_CATEGORICAL_COLUMNS, with no time gap bigger than 1.5x the typical row-to-row
 * step. Previously this only checked whether the label changed, so a base file that varies
 * analysis_class/unusable/unclear/is_test/test_id/test_stratum within what looks like one
 * labeled run (or that has an outright gap in time coverage) produced fewer, longer events
 * here than the UI itself derives from loading the very same file.
 */
function deriveBehaviourEvents(base) {
  const { rows, timeIdx, behaviourIdx, categoricalIdx, step: typicalStep } = base

  const groupKeyOf = (rowIdx) => {
    const label = (rows[rowIdx][behaviourIdx] || '').trim()
    const categoricalValues = categoricalIdx.map((idx) => (idx === -1 ? '' : (rows[rowIdx][idx] || '').trim()))
    return [label, ...categoricalValues].join('\u0001')
  }

  const events = []
  let groupStartIdx = null
  let groupKey = null
  let groupLabel = null

  const flush = (endTime) => {
    if (groupStartIdx === null) return
    events.push({ label: groupLabel, start: Number(rows[groupStartIdx][timeIdx]), end: endTime })
    groupStartIdx = null
  }

  for (let i = 0; i < rows.length; i += 1) {
    const label = (rows[i][behaviourIdx] || '').trim()
    const present = label !== ''
    const key = present ? groupKeyOf(i) : null
    const time = Number(rows[i][timeIdx])
    // Valid whenever a group is active — see the loop invariant note below.
    const previousTime = groupStartIdx === null ? undefined : Number(rows[i - 1][timeIdx])
    const contiguous = previousTime !== undefined && time - previousTime <= typicalStep * 1.5

    if (key !== null && key === groupKey && contiguous) {
      // Extends the active group — nothing to record until the next boundary/flush.
    } else {
      flush(time)
      if (key !== null) {
        groupStartIdx = i
        groupLabel = label
      }
      groupKey = key
    }
  }
  flush(rows.length > 0 ? Number(rows[rows.length - 1][timeIdx]) + typicalStep : 0)

  return events
}

/** Applies both perturbations independently per event: PROB_DIFF_CATEGORY may swap the
 * label for another one already seen in BASE; PROB_DIFF_TIMING may nudge one random edge
 * by an offset scaled to the event's own duration, clamped against its immediate neighbors
 * (computed from the ORIGINAL, pre-perturbation boundaries, so edits don't cascade).
 * Returns the perturbed events plus how many actually ended up different from BASE (either
 * perturbation can independently land as a no-op — a "swap" to the same label can't happen,
 * but a timing nudge can still clamp back to the original boundary) — the real count, not
 * just the nominal probabilities, since with a modest event count the two can diverge. */
function perturbEvents(events, probCategory, probTiming, step) {
  const distinctLabels = [...new Set(events.map((event) => event.label))]
  let changedCount = 0

  const perturbed = events.map((event, i) => {
    const result = { ...event }
    let changed = false

    if (probCategory > 0 && distinctLabels.length > 1 && Math.random() < probCategory) {
      let candidate
      do {
        candidate = distinctLabels[Math.floor(Math.random() * distinctLabels.length)]
      } while (candidate === event.label)
      result.label = candidate
      changed = true
    }

    if (probTiming > 0 && Math.random() < probTiming) {
      const duration = event.end - event.start
      const maxJitter = Math.max(step * 2, duration * 0.3)
      const offset = (Math.random() * 2 - 1) * maxJitter
      const prevEnd = i > 0 ? events[i - 1].end : 0
      const nextStart = i < events.length - 1 ? events[i + 1].start : Infinity
      const minDuration = step

      if (Math.random() < 0.5) {
        result.start = Math.min(Math.max(event.start + offset, prevEnd), event.end - minDuration)
      } else {
        result.end = Math.max(Math.min(event.end + offset, nextStart), event.start + minDuration)
      }
      if (result.start !== event.start || result.end !== event.end) changed = true
    }

    if (changed) changedCount += 1
    return result
  })

  return { perturbed, changedCount }
}

/**
 * Solomon Coder output is re-derived on import by resampling at a fixed grid and then
 * re-grouping "same label + no time gap" rows back into events (see the app's own
 * genericAnnotationParser.ts::groupContiguousFrames, which solomonAnnotationParser.ts runs
 * unchanged, with no categorical columns to also split on) — so two adjacent events with
 * the same label and no gap between them come back as ONE longer event, not the two that
 * were actually generated. This can now happen even with both perturbation probabilities
 * at 0: the stricter splitting in deriveBehaviourEvents can produce several same-label runs
 * back-to-back wherever a categorical column (e.g. analysis_class) toggled away and back;
 * a PROB_DIFF_CATEGORY swap can also coincidentally make two neighbors match.
 *
 * Widening the gap isn't enough on its own — the resampled grid only "sees" a gap at all if
 * at least one sample point actually falls inside it, which isn't guaranteed unless the gap
 * is at least as wide as the output's own sampling step (`minGap`). Shrinking the earlier
 * event's end (never the later one's start) guarantees that. Not needed for Loopy: its
 * importer (loopyAnnotationParser.ts) keeps every row as its own event regardless of
 * adjacency, so `minGap: 0` there is a deliberate no-op, not an oversight.
 */
// Never eat into more than this fraction of either neighbor's own original duration — a
// short event entirely swallowed by its own gap requirement would just vanish from the
// resampled output instead of narrowly surviving as the intentionally shorter event it is.
const MAX_SHRINK_FRACTION = 0.7

function ensureMinimumGapBetweenSameLabelNeighbors(events, minGap) {
  const result = events.map((event) => ({ ...event }))
  let separatedCount = 0
  for (let i = 0; i < result.length - 1; i += 1) {
    const current = result[i]
    const next = result[i + 1]
    if (minGap <= 0 || current.label !== next.label) continue
    const deficit = minGap - (next.start - current.end)
    if (deficit <= 0) continue

    // Split the shortfall between shrinking the earlier event's end and pushing the later
    // event's start, each capped so neither collapses to (near) nothing — preferring to
    // under-separate a pair of very short neighbors (rare; logged below) over erasing one
    // of them outright.
    const shrinkCurrentBy = Math.min(deficit, (current.end - current.start) * MAX_SHRINK_FRACTION)
    current.end -= shrinkCurrentBy
    let remaining = deficit - shrinkCurrentBy
    if (remaining > 0) {
      const growNextBy = Math.min(remaining, (next.end - next.start) * MAX_SHRINK_FRACTION)
      next.start += growNextBy
      remaining -= growNextBy
    }
    if (remaining > 1e-9) {
      console.warn(
        `  warning: could not fully separate same-label neighbors at t≈${current.start.toFixed(2)}s (both too short; gap still short by ${remaining.toFixed(3)}s)`,
      )
    }
    separatedCount += 1
  }
  return { events: result, separatedCount }
}

// ---------------------------------------------------------------------------
// (b) Filler data — Loopy
// ---------------------------------------------------------------------------

/** Every category in the Loopy ref file except one literally named "behaviour"/"behavior"
 * (there usually isn't one — the injected data becomes its own new category — but this
 * keeps the rule general rather than assuming that in advance), grouped by category with
 * every event's non-timing fields preserved verbatim. */
function parseLoopyRefCategories(filePath) {
  const { headers, rows } = parseCsvFile(filePath)
  const startIdx = columnIndex(headers, 'Start')
  const stopIdx = columnIndex(headers, 'Stop')
  const behaviourIdx = columnIndex(headers, 'Behaviour')
  const valueIdx = columnIndex(headers, 'Value')
  const subjectIdx = columnIndex(headers, 'Subject')
  const partnerIdx = columnIndex(headers, 'Partner')
  const initiationIdx = columnIndex(headers, 'Initiation')
  const terminationIdx = columnIndex(headers, 'Termination')
  const modifiersIdx = columnIndex(headers, 'Modifiers')

  const categories = new Map()
  for (const row of rows) {
    const category = (row[behaviourIdx] || '').trim()
    if (category === '' || /^behaviou?r$/i.test(category)) continue

    const start = Number(row[startIdx])
    const stopRaw = (row[stopIdx] || '').trim()
    const end = stopRaw === '' ? start : Number(stopRaw)
    const event = {
      start,
      end,
      value: row[valueIdx] || '',
      subject: row[subjectIdx] || '',
      partner: row[partnerIdx] || '',
      initiation: row[initiationIdx] || '',
      termination: row[terminationIdx] || '',
      modifiers: row[modifiersIdx] || '',
    }
    if (!categories.has(category)) categories.set(category, [])
    categories.get(category).push(event)
  }
  for (const events of categories.values()) events.sort((a, b) => a.start - b.start)
  return categories
}

/** Tiles a category's own events end-to-end until `targetDuration` is covered, clipping the
 * final copy's trailing edge so nothing runs past it ("loop" + "shorten"). */
function loopEventsToFit(events, targetDuration) {
  if (events.length === 0) return []
  const span = Math.max(1e-6, Math.max(...events.map((event) => event.end)))

  const tiled = []
  for (let offset = 0; offset < targetDuration; offset += span) {
    for (const event of events) {
      const start = event.start + offset
      if (start >= targetDuration) continue
      const end = Math.min(event.end + offset, targetDuration)
      tiled.push({ ...event, start, end })
    }
  }
  return tiled
}

function writeLoopyOutput(outPath, sessionId, behaviourEvents, fillerCategories, targetDuration, step) {
  const header = ['', 'Scoring', 'Start', 'Start_Frame', 'Stop', 'Stop_Frame', 'Subject', 'Behaviour', 'Value', 'Partner', 'Initiation', 'Termination', 'Modifiers']
  const lines = [header]
  let rowIdx = 0

  const addRow = (category, value, start, end, subject, partner, initiation, termination, modifiers) => {
    const isPoint = end === start
    lines.push([
      rowIdx,
      sessionId,
      start.toFixed(3),
      Math.round(start / step),
      isPoint ? '' : end.toFixed(3),
      isPoint ? '' : Math.round(end / step),
      subject,
      category,
      value,
      partner,
      initiation,
      termination,
      modifiers,
    ])
    rowIdx += 1
  }

  for (const event of behaviourEvents) {
    addRow('behaviour', event.label, event.start, event.end, '', '', '', '', '')
  }
  for (const [category, events] of fillerCategories) {
    for (const event of loopEventsToFit(events, targetDuration)) {
      addRow(category, event.value, event.start, event.end, event.subject, event.partner, event.initiation, event.termination, event.modifiers)
    }
  }

  writeCsvFile(outPath, lines)
}

// ---------------------------------------------------------------------------
// (b) Filler data — Solomon Coder
// ---------------------------------------------------------------------------

/** Reads the Solomon ref file's own header/rows/sampling step, locating the real time axis
 * and the "Behavior" column that gets overwritten (appended if genuinely absent) — every
 * other column is filler, copied by row-modular looping below. */
function parseSolomonRef(filePath) {
  const parsed = parseCsvFile(filePath)
  let headers = parsed.headers
  let rows = parsed.rows

  const timeIdx = columnIndex(headers, 'Time')
  let behaviorIdx = headers.findIndex((header) => /^behaviou?r$/i.test(header.trim()))
  if (behaviorIdx === -1) {
    headers = [...headers, 'Behavior']
    rows = rows.map((row) => [...row, ''])
    behaviorIdx = headers.length - 1
  }

  const step = rows.length > 1 ? Number(rows[1][timeIdx]) - Number(rows[0][timeIdx]) : 0.2
  return { headers, rows, timeIdx, behaviorIdx, step }
}

function writeSolomonOutput(outPath, ref, behaviourEvents, targetDuration) {
  const { headers, rows, timeIdx, behaviorIdx, step } = ref
  const sampleCount = Math.max(1, Math.ceil(targetDuration / step))
  const events = [...behaviourEvents].sort((a, b) => a.start - b.start)

  const lines = [headers]
  let cursor = 0
  for (let i = 0; i < sampleCount; i += 1) {
    const t = i * step
    while (cursor < events.length - 1 && events[cursor].end <= t) cursor += 1
    const candidate = events[cursor]
    const isPoint = candidate && candidate.start === candidate.end
    const active = candidate && candidate.start <= t && (isPoint ? candidate.start === t : t < candidate.end) ? candidate : null

    const refRow = rows.length > 0 ? rows[i % rows.length] : []
    const outRow = headers.map((_, col) => {
      if (col === timeIdx) return t.toFixed(2)
      if (col === behaviorIdx) return active ? active.label : ''
      return refRow[col] ?? ''
    })
    lines.push(outRow)
  }

  writeCsvFile(outPath, lines)
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2))
  const basePath = requireArg(args, 'BASE')
  const type = requireArg(args, 'TYPE').toLowerCase()
  if (type !== 'solomon' && type !== 'loopy') throw new Error(`TYPE must be "solomon" or "loopy", got "${args.TYPE}"`)

  const probCategory = parseProbability(args.PROB_DIFF_CATEGORY, 'PROB_DIFF_CATEGORY')
  const probTiming = parseProbability(args.PROB_DIFF_TIMING, 'PROB_DIFF_TIMING')

  const base = parseBaseCsv(basePath)
  const baseEvents = deriveBehaviourEvents(base)
  if (baseEvents.length === 0) throw new Error(`No behaviour events found in ${basePath} (the "behaviour" column is entirely blank)`)
  const { perturbed: perturbedEvents, changedCount } = perturbEvents(baseEvents, probCategory, probTiming, base.step)

  const lastRow = base.rows[base.rows.length - 1]
  const targetDuration = base.rows.length > 0 ? Number(lastRow[base.timeIdx]) + base.step : 0

  const baseName = path.basename(basePath, path.extname(basePath))
  const suffix = Math.random().toString(16).slice(2, 8)
  const outPath = path.join(__dirname, `${baseName}__${type}__pc${probCategory}_pt${probTiming}__${suffix}.csv`)

  let separatedCount = 0

  if (type === 'loopy') {
    const loopyRefPath = requireArg(args, 'LOOPY_REF')
    const fillerCategories = parseLoopyRefCategories(loopyRefPath)
    const sessionId = base.sessionId || baseName
    // minGap: 0 — Loopy's own importer keeps every row as its own event regardless of
    // adjacency (see ensureMinimumGapBetweenSameLabelNeighbors), so no gap is needed here.
    writeLoopyOutput(outPath, sessionId, perturbedEvents, fillerCategories, targetDuration, base.step)
  } else {
    const solomonRefPath = requireArg(args, 'SOLOMON_REF')
    const ref = parseSolomonRef(solomonRefPath)
    // >= ref.step guarantees at least one resampled row lands inside the gap with no
    // active event, which is what actually keeps the re-import from merging two
    // same-label neighbors back into one; the 1.5x is just comfortable margin.
    const { events: gappedEvents, separatedCount: separated } = ensureMinimumGapBetweenSameLabelNeighbors(perturbedEvents, ref.step * 1.5)
    separatedCount = separated
    writeSolomonOutput(outPath, ref, gappedEvents, targetDuration)
  }

  const changedPct = (100 * changedCount) / baseEvents.length
  console.log(`Wrote ${outPath}`)
  console.log(`  ${baseEvents.length} behaviour events from BASE (target duration ${targetDuration.toFixed(2)}s)`)
  console.log(`  category swap p=${probCategory}, timing jitter p=${probTiming}`)
  console.log(`  ${changedCount}/${baseEvents.length} events actually differ from BASE (${changedPct.toFixed(1)}%)`)
  if (type === 'solomon') {
    console.log(`  ${separatedCount} adjacent same-label event pair(s) separated by a pause to prevent re-import merging`)
  }
}

try {
  main()
} catch (error) {
  console.error(`Error: ${error.message}`)
  console.error('')
  console.error('Usage: node generate_behaviour_annotations.js BASE=<ai_gen.csv> TYPE=<solomon|loopy> \\')
  console.error('         [SOLOMON_REF=<solomon.csv>] [LOOPY_REF=<loopy.csv>] \\')
  console.error('         [PROB_DIFF_CATEGORY=<0..1>] [PROB_DIFF_TIMING=<0..1>]')
  process.exitCode = 1
}
