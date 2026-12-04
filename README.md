# DARE Validator

Moritz Wunderwald, 2026
code@moritzwunderwald.de

DARE Validator is a browser-based video annotation toolkit for coding animal behaviour footage. It plays back a video alongside its annotation data in a freely arranged, dockable pane layout, supports several annotation data formats (a generalised CSV format, Solomon Coder, Loopy), and provides a guided workflow for diffing and merging annotations produced by different coders or tools.

Built with React 19, TypeScript, Vite, [dockview](https://dockview.dev/) and
[zustand](https://zustand-demo.pmnd.rs/).

## Tutorials

There are tutorial PDFs for specific use cases available in `/tutorials`:

- Validating AI-Generated Annotations ([PDF](/tutorials/DARE_Validation_Flow.pdf))
- more tba...




## Online

The latest release runs at <https://wunderwald.github.io/DARE/>.
Videos and annotation files are still loaded from your own computer and are never
uploaded.

## Running a release locally

1. Download the `dare-validator-<version>.zip` file from the
   [Releases](../../releases) page and unzip it.
2. In the unzipped folder, start a local web server:
   ```bash
   python3 -m http.server 8080   # requires Python
   # or
   npx serve .                   # requires Node.js
   ```
3. Open <http://localhost:8080> in Chrome or Edge.

Opening `index.html` directly (double-click) does not work. The app has to be served
over HTTP.

## Features

### Pane system

- Panes are resizable, (un-)dockable components linked through shared data stores.
- Users can freely arrange panes into UI layouts that match their workflow —
  drag-and-drop reorganisation, tabbed views, and view splitting are all supported.
- Each pane type can be singleton (at most one per layout) or non-singleton (any
  number of instances), and read-only or read-write.

### Pane types

- **Video Player** (singleton, read-only)
  - Playback through the HTML `<video>` element.
  - Buttons and keyboard shortcuts for play/pause (`Space`), ±1 frame (`←`/`→`), and
    ±10s (`Shift`+`←`/`→`).
  - Bounding box overlay showing object-tracking boxes from a loaded tracking file,
    with the tracking event and its metadata on hover/click.
- **Timeline** and **Data Sheet** (non-singleton, read-write / read-only)
  - File picker to load event data from CSV.
  - Events visualised in lanes (Timeline) or columns (Data Sheet).
  - Playhead (Timeline) and scroll position (Data Sheet) linked to video playback.
  - Clicking an event links it to any open Event Details view.
  - Timeline interactions: zoom (two-finger), split and resize via the toolbar.
  - Display filter to show/hide individual files and lanes, with collapsible
    per-file groups.
- **Event Details** (non-singleton, read-write)
  - Shows the details of the currently selected event in a chosen category/lane.
  - Multiple Event Details views can be open at once, each bound to a different
    category.
  - Event modification and validation: validate an event (reflected visually in the
    Timeline), retime an event (modified events are marked in the Timeline), and a
    free-form notes field.
- **Spectrogram** and **Oscillogram** (non-singleton, read-only)
  - Visualise the loaded video's audio as a spectrum or an amplitude envelope.
  - The spectrogram's FFT work runs in a web worker to keep the UI responsive.
- **Notes** (non-singleton)
  - Free-text notes stored per layout, included in layout JSON import/export and
    `localStorage` persistence. Never affects exported annotation data.
- **I/O** (singleton)
  - Centralised file management: load/unload annotation and tracking files, choose
    the bounding-box source, and trigger export.
- **Merge Events** (singleton) — auto-merges short events, see
  [Merging events](#merging-events) below. Part of the Validation preset.
- **Diff Source**, **Diff Resolver**, **Diff Merge** (non-singleton, read-write) —
  see [Diff workflow](#diff-workflow) below.

### UI management

- An "Add Pane" menu lists every available pane type; new panes are added via
  drag-and-drop.
- Layouts can be exported to and imported from JSON.
- The current layout persists in `localStorage` across reloads.
- A set of task-specific layout presets can be loaded from the View menu: Default,
  Validation, Diff Resolving, and Audio Analysis.

### Annotation data

- A generalised data model supports annotation data loaded from the AI-generated CSV
  format, Solomon Coder, and Loopy.
- A generic CSV importer for behaviour/event data uses a preset system ("DARE AI
  Frames", "DARE AI Events", "DARE AI Steps"), and can be adapted to future formats by
  adding presets. "DARE AI Steps" merges the fixed-length steps of `*_steps.csv` files
  into events.
- Metadata columns are categorical (constant within an event, a change splits it),
  list (semicolon-separated values like `sources` = `feral;kin;yolo`, stored and exported
  as arrays; a change in the list splits the event) or numerical (varies within an event,
  plotted over time).
- Tracking data (bounding boxes) is always imported from its own file through the
  tracking importer ("Open Tracking CSV…"), with presets for the AI pipeline's
  `*_boxes.csv` files ("DARE AI Boxes") and the tracking columns of legacy combined
  files ("DARE AI Frames (tracking)"). A tracking file becomes its own loaded file with
  one Tracking category. Consecutive rows with the same key (e.g. `state`) become one
  tracking event, including stretches without a box (e.g. `absent`).
- Solomon Coder and Loopy each have their own importer with a dedicated import
  configuration dialogue.
- Bounding boxes are shown as a toggleable overlay on the video, with event data on
  hover/click. "Interpolate motion" (on by default, switch in the I/O pane) moves the box
  linearly between tracking samples instead of holding each sample until the next one;
  it never slides into or out of a stretch without a box, across a gap in the data, or
  across a jump of more than half the video width.

### Event editing and validation

- Event Details lets you inspect and edit an event's data, metadata, and any
  associated plots.
- Cut and resize tools in the Timeline retime events; edited events are marked as
  manually edited.
- A validation section (accept/reject buttons plus free-form notes) marks events as
  validated for both behaviour and tracking categories.
- In Event Details, the pen next to a behaviour event's label opens a dropdown of every
  label used in its category; picking a different one relabels the event and marks it as
  edited. Tracking labels are not editable.
- Event Details' Prev/Next cycle through all events by default; for files with a
  confidence column, a switch limits them to uncertain events. "Play
  event" plays just the current event and pauses at its end, in either mode.

### Merging events

- The Merge Events pane auto-merges one behaviour category of a file: events with the
  same label are combined when at least one of them is no longer than the merge
  threshold (default 1 s) and they are less than the threshold apart. Short events of
  other labels in between ("flickers") are absorbed and relabeled. The pane previews
  the change in event count before applying.
- A merged event is one event in every view (one bar with divider ticks in the
  Timeline) but keeps the original events it consists of. Event Details shows the
  metadata of the original event under the playhead. Validation, notes and label
  changes apply to every part.
- Cutting or resizing a merged event trims its parts; parts left with no length are
  discarded, and a merged event down to one part becomes a plain event again.
- Re-applying with another threshold starts over from the original events; "Unmerge
  all" restores them (absorbed flickers get their original label back).
- JSON export writes a merged event as one event with a `merged_events` list of its
  original events (`original_key` marks a relabeled flicker).

### Uncertain events

- When importing a CSV, a confidence column (values 0–1) and a threshold (default 0.5)
  can be set; a column named `confidence` is picked automatically.
- An event is uncertain when any confidence value within its span is below the
  threshold. This is recomputed from the event's current span, so it follows cuts and
  resizes.
- Uncertain events are drawn in red in the Timeline, Data Sheet, Event Details and the
  bounding-box hover card. Red is reserved for this: other event colours never use red
  hues.
- In Event Details, the "Uncertain" switch makes Prev/Next cycle through the uncertain
  events (reviewed ones included), jumping to the nearest one when switched on. The label shows the current event's position among all uncertain events
  and the review progress ("Uncertain event 12 of 284 · 30 reviewed"), with a progress
  bar. Each event's lowest confidence is shown. JSON export adds `min_confidence` and
  `uncertain` to events of files with a confidence column.

### Export

- A single JSON exporter replaced the earlier fixed-format CSV/JSON exporters.
- The export dialog lets you filter which files and lanes to include (mirroring the
  Timeline/Data Sheet display filter), choose a time format (milliseconds, frames, or
  both), and choose whether to write one combined JSON file or one file per selected
  source file.
- Each exported file carries a `meta` block (export date, fps, time format, and a
  `subjects` list — currently always `["subject_0"]`, with the format left open for
  future multi-subject support) followed by per-subject event data, structured as
  arrays per lane/category.

### Diff workflow

A guided workflow for reconciling annotations of the same footage produced by
different coders or tools (e.g. a human rater's Solomon/Loopy file vs. an AI-generated
CSV).

- **Diff test data generator** (`generated_data/generate_behaviour_annotations.js`)
  creates Solomon/Loopy CSV files with
  deliberately modified behaviour events, derived from an AI-CSV file's behaviour
  events and one or more reference Solomon/Loopy files, with a configurable
  percentage of duration or name conflicts — useful for exercising the diff workflow
  without needing real multi-coder data.
- **Diff Source** pane creates events in a new diff lane wherever selected fields
  disagree between a base source and one or more reference sources — comparing event
  names, durations (within a user-defined tolerance), and any categorical event data
  common to all sources.
- **Diff Resolver** pane steps through the diff events in a chosen diff lane one at a
  time:
  - Plays back the video segment in which each diff occurs.
  - Resolves timing conflicts with an interactive mini-timeline widget.
  - Resolves categorical conflicts via guided selection: each candidate value is
    scored (`num_ai_votes + 2 * num_human_votes`) and the highest-scoring choice is
    pre-selected, with the user free to accept or override it.
  - Committing a resolved event writes it into a new resolve lane, one resolve event
    per diff event that has been checked.
- **Diff Merge** pane merges resolve events back into the diff flow's base source,
  overwriting the events a diff was resolved for, and writes the consolidated result
  into a merge lane within the same diff flow's group.
- Across Timeline, Data Sheet, and Event Details, diff/resolve/merge events are
  visualised as read-only events in grouped lanes — one group per diff flow — with
  Event Details summarising either the conflicting sources (for a diff event) or the
  resolved/merged event data.

## Folder structure

```
DARE/
├── .github/workflows/     # Release (zip on GitHub Releases) and GitHub Pages deployment, on version tags
├── generated_data/        # Diff test data generator (Solomon/Loopy CSV with injected conflicts)
├── public/
│   ├── default-layout.json   # Layout restored by "Default Layout"
│   └── layouts/              # Named layout presets offered in the View menu
├── test-data/             # Sample video/CSV files and generator output for local testing
└── src/
    ├── components/        # One folder per pane type, dialog, and shared UI widget
    ├── panes/             # Pane registry + layout persistence (single source of truth for pane types)
    ├── store/             # Zustand stores: timeline data, playback, diff/resolver/export state
    ├── utils/
    │   ├── csvImport/     # Generic, tracking, Solomon and Loopy importers, column mapping, time conversion
    │   └── diff/          # Diff computation and resolve-merge logic
    ├── types/             # Shared TypeScript types (annotation data model)
    ├── hooks/             # Cross-cutting hooks (transport shortcuts, audio decoding, dev test data)
    └── App.tsx            # Top-level app shell: title bar, dockview layout, dialogs
```

Adding a new pane type only requires registering it in `src/panes/registry.ts` —
dockview's component map and the "Add Pane" menu both derive from that registry
automatically.

## Development

From the repository root:

```bash
npm install
npm run dev       # start the Vite dev server with HMR
npm run build     # type-check (tsc -b) and build for production
npm run preview   # preview a production build locally
npm run lint       # run Oxlint
```

Open the dev server URL, then use the I/O pane (or the Default Layout / layout
presets in the View menu) to load a video and annotation files — sample files are
available under `test-data/`.

## Author

Moritz Wunderwald, 2026 — code@moritzwunderwald.de
