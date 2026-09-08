import type { IDockviewPanelHeaderProps } from 'dockview-react'
import type { PaneIconKind } from '../icons/PaneIcons'
import { paneIcons } from '../icons/PaneIcons'
import './PaneTab.css'

// Minimal shape every pane needs for its tab. Individual panes may accept
// additional params of their own on top of this.
export interface PaneParams {
  title: string
  icon: PaneIconKind
}

export function PaneTab({ params }: IDockviewPanelHeaderProps<PaneParams>) {
  const Icon = paneIcons[params.icon]

  return (
    <div className="pane-tab">
      <Icon className="pane-tab__icon" />
      <span className="pane-tab__title">{params.title}</span>
    </div>
  )
}
