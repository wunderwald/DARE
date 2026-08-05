# Requirement Analysis: Python-Based Behavioral Coding Software
### A Modern Replacement for Solomon Coder

---

Moritz Wunderwald, 2026
code@moritzwunderwald.de
(they / them)

---

## 1. Background

Solomon Coder has been a widely-used, free tool for coding animal behaviour from video. Researchers define an ethogram (a set of subjects and behavior codes), assign them to keyboard buttons, and log timestamped events while watching video. 

Problems of Solomon Coder:

- Windows-only, legacy VB6/.NET codebase, no active cross-platform story.
- Ethograms and subject lists are largely **static** (defined once per project/session), there is no support for **open systems** where individuals are not a fixed, known set.

This document specifies requirements for a **Python-based, open-source, cross-platform replacement**, informed by  Solomon Coder and its alternative BORIS (also Python-based), but going further on the specific problem of open systems.


## 2. Problem Statement

Existing tools assume a **closed system**: a fixed, known list of subjects (individuals or categories) is defined at project setup and doesn't change during coding. In real-world scenarios, this assumption does not hold: 

+ Individuals can **appear, dissapear, reappear** (migration, death...),
+ Observers might see animals who can **not be identified yet** (identification can only be done after initial coding).
+ Group composition itsself can be the topic of interest.

## 3. Goals and Non-Goals

**Goals**

- coding workflow (state/point events, modifiers, keyboard-driven coding, video sync).
- Support for dynamic, open populations.
- Cross-platform (Windows/macOS/Linux), installable (and scriptable?).
- Robust data model.

## 4. Functional Requirements

### 4.1 Subject / Individual Management — "Open Systems"

- **Dynamic roster.** Individuals can be added, edited, retired, or reinstated anytime.
- **Lifecycle states.** Each subject tracks a timestamped status: `active`, `absent/not seen`, `presumed dead/emigrated`, `confirmed dead/emigrated`, `reappeared`.
- **Placeholder individuals.** Observers can log behavior against an unresolved placeholder, later merged (or unmerged) with a real individual.
- **No hard-coded layout limits.** UI must scale dynamically as the roster grows.
- **Bulk I/O.** Bulk-import/update updates (migration, deaths, resightings...) via CSV.

### 4.2 Coding Interface

- **Keyboard-driven coding** of state events (start/stop, duration) and point events (instantaneous), matching Solomon Coder's interaction model.
- Configurable modifiers/qualifiers per behavior (e.g., target, context, intensity).
- **Fuzzy-search subject picker** so a large, growing roster stays usable.
- Inline creation of new subjects mid-coding via the same picker.
- On-screen buttons supported but not the only input method. **(?)**
- Undo/redo for recent events; edits/deletes are logged not overwritten.

### 4.3 Ethogram / Project Management

- Ethograms are project-level, versioned, and exportable/importable/shareable across projects and collaborators.
- Behaviors classified as state or point events, grouped by category, with descriptions for training observers.
- Project templates for standardizing ethograms across studies/seasons.

### 4.4 Sessions / Observations

- A session records: subjects present at start, sampling method, observer, start/end time, video file(s), and freeform notes.

### 4.5 Data Export & Analysis

- Export to CSV.
- Statistics per subject/behavior/session, exportable and optionally visualized.
- JSON/SQL export of the full project.

### 4.6 Import / Migration (?)

- Import project data grom Solomon Coder.

### 4.7 Extensibility (?)

- Plugin/scripting hook for custom export formats, custom analyses, or integration with future ID tools (e.g., computer-vision system).
- CLI mode for batch operations (bulk export, validation) suited to lab pipelines.

## 5. Data Structure (Sketch)

+ **Individual**: a real, named animal with a status history (active/absent/dead/reappeared over time).
+ **Placeholder**: a temporary "unknown animal" record created on the fly during coding; can later be merged into a real Individual.
+ **Project**: the study itself; holds a reference to the ethogram version and roster.
+ **Behavior**: the ethogram entries (code, label, state vs. point, category, allowed modifiers).
+ **Session**: one observation period: sampling method, observer(s), video reference or "live," start/end time, and a log of group composition (who arrived/left during it).
+ **Event**: the actual logged behavior: which session, which behavior, timestamps, modifiers, confidence level, and a subject_ref that can point at either an Individual or a Placeholder(placeholders can later be merged into individuals).

## 6. Suggested Technology Stack (for discussion, not final)

### Option A — Native Python desktop (single runtime)

- **Language:** Python 
- **UI:** PySide6 (Qt) for a native, responsive desktop app with video-widget support (Qt Multimedia / QMediaPlayer, or a bundled `ffpyplayer`/`mpv` backend for robust codec support).
- **Storage:** SQLite via SQLAlchemy (single-file project, easy to back up/share).

**Pros:** single runtime to build, package, and debug.
**Cons:** Qt's video/codec support is known to have a few issues; UI development is trickier.

### Option B — Electron front-end + local Python backend (two runtimes)

- **Backend:** Python (FastAPI or Flask) running as a local server/child process, owning the SQLite database, data model.
- **Frontend:** Electron as a pure UI client talking to the backend over localhost REST/websocket.
- **Packaging:** PyInstaller-frozen backend bundled inside the Electron app; Electron spawns it as a child process on launch.

**Pros:** great video/codec handling and UI development speed via Chromium + Python's scientific stack (pandas/stats).
**Cons:** two runtimes to build, more moving parts during development/debugging.