import type { IDockviewHeaderActionsProps } from 'dockview-react'
import './PaneHeaderActions.css'

export function PaneHeaderActions({ group, containerApi, location }: IDockviewHeaderActionsProps) {
  // Undocking is only offered from the main page: a group that is already
  // popped out into its own window must not be able to spawn further
  // windows. It can only be dragged back into the main page.
  if (location?.type === 'popout') {
    return null
  }

  const handlePopout = () => {
    void containerApi.addPopoutGroup(group)
  }

  return (
    <button
      type="button"
      className="pane-header-actions__button"
      title="Open in new window"
      aria-label="Open in new window"
      onClick={handlePopout}
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="M8.5 4.5h-3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" />
        <path d="M11.5 3.5h5v5M16.2 3.8l-6.7 6.7" />
      </svg>
    </button>
  )
}
