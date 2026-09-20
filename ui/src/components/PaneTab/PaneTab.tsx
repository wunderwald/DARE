import type { MouseEvent } from 'react'
import type { IDockviewPanelHeaderProps } from 'dockview-react'
import type { PaneIconKind } from '../icons/PaneIcons'
import { paneIcons } from '../icons/PaneIcons'
import './PaneTab.css'

// Minimal shape every pane needs for its tab. Individual panes may accept
// additional params of their own on top of this.
export interface PaneParams {
  title: string
  icon: PaneIconKind
  /** Mandatory panes (Video Player, Timeline) show a lock instead of a remove button. */
  removable: boolean
  /** Read-write panes (Timeline, Notes) hold user-entered data, so closing them asks for confirmation first. */
  readOnly: boolean
}

function RemoveIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round">
      <path d="M6 6l8 8M14 6l-8 8" />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <rect x="5.5" y="9" width="9" height="7" rx="1.2" />
      <path d="M7.2 9V6.8a2.8 2.8 0 0 1 5.6 0V9" />
    </svg>
  )
}

export function PaneTab({ api, params }: IDockviewPanelHeaderProps<PaneParams>) {
  const Icon = paneIcons[params.icon]

  const handleRemoveClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()

    if (!params.readOnly) {
      // Use the window that actually owns this element (not the bare global
      // `window`) so the dialog shows up in a popped-out pane's own window
      // rather than the main one.
      const view = event.currentTarget.ownerDocument.defaultView ?? window
      const confirmed = view.confirm(`Close "${params.title}"? Any unsaved changes will be lost.`)
      if (!confirmed) return
    }

    api.close()
  }

  return (
    <div className="pane-tab">
      <Icon className="pane-tab__icon" />
      <span className="pane-tab__title">{params.title}</span>
      {params.removable ? (
        <button
          type="button"
          className="pane-tab__action"
          aria-label={`Remove ${params.title}`}
          title="Remove pane"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={handleRemoveClick}
        >
          <RemoveIcon />
        </button>
      ) : (
        <span className="pane-tab__action pane-tab__action--locked" aria-hidden="true" title="This pane is required">
          <LockIcon />
        </span>
      )}
    </div>
  )
}
