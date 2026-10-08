/**
 * Shared between DockviewLayout's startup sequence and the TitleBar's "Default
 * Layout" button, so there's one definition of "what the default layout is" and
 * one of "what we've saved locally".
 */

const LAYOUT_STORAGE_KEY = 'dare-coder:layout'

// Same shape a layout export produces (see TitleBar's Export Layout) — the
// built-in starting point before any local save exists yet, and what
// "Default Layout" resets back to.
export const DEFAULT_LAYOUT_URL = '/default-layout.json'

/** Null if nothing's saved yet, or if what's there can't even be parsed as JSON. */
export function loadSavedLayout(): unknown | null {
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY)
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

export async function fetchDefaultLayout(): Promise<unknown> {
  const response = await fetch(DEFAULT_LAYOUT_URL)
  if (!response.ok) throw new Error(response.statusText)
  return response.json()
}
