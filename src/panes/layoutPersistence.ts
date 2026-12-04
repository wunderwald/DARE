/**
 * Shared between DockviewLayout's startup sequence and the TitleBar's "Default
 * Layout" button, so there's one definition of "what the default layout is" and
 * one of "what we've saved locally".
 */

const LAYOUT_STORAGE_KEY = 'dare-validator:layout'
// Key used before the app was renamed from "DARE Coder" — still read as a fallback so an
// existing saved layout isn't lost; the next save writes it under the new key.
const LEGACY_LAYOUT_STORAGE_KEY = 'dare-coder:layout'

// Same shape a layout export produces (see TitleBar's Export Layout) — the
// built-in starting point before any local save exists yet, and what
// "Default Layout" resets back to.
//
// URLs of files in public/ are prefixed with the build's base path (import.meta.env.BASE_URL,
// always ending in '/'): '/' for local/zip hosting, '/<repo>/' on GitHub Pages — a bare
// '/file.json' would point at the domain root there.
export const DEFAULT_LAYOUT_URL = `${import.meta.env.BASE_URL}default-layout.json`

/** Null if nothing's saved yet, or if what's there can't even be parsed as JSON. */
export function loadSavedLayout(): unknown | null {
  try {
    const raw =
      window.localStorage.getItem(LAYOUT_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_LAYOUT_STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (error) {
    console.error('Failed to read the saved layout from local storage.', error)
    return null
  }
}

/** Swallows failures (e.g. a private-browsing session, or quota exceeded) — losing the
 * auto-save is a lot less disruptive than crashing over it. */
export function saveLayout(layout: unknown): void {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout))
  } catch (error) {
    console.error('Failed to save the layout to local storage.', error)
  }
}

export async function fetchLayoutFromUrl(url: string): Promise<unknown> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(response.statusText)
  return response.json()
}

export function fetchDefaultLayout(): Promise<unknown> {
  return fetchLayoutFromUrl(DEFAULT_LAYOUT_URL)
}

export interface LayoutPreset {
  name: string
  url: string
}

/** Named layouts offered in the View menu's Layout section, alongside "Default Layout" —
 * each a static JSON file under public/layouts/, loaded the same way as the default. */
export const LAYOUT_PRESETS: LayoutPreset[] = [
  { name: 'Audio Analysis', url: `${import.meta.env.BASE_URL}layouts/audio-analysis.json` },
  { name: 'Validation', url: `${import.meta.env.BASE_URL}layouts/validation.json` },
  { name: 'Diff Resolving', url: `${import.meta.env.BASE_URL}layouts/diff-resolving.json` },
]
