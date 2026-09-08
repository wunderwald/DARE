import type { IDockviewPanelHeaderProps } from 'dockview-react'
import type { TextPaneParams } from '../TextPane/TextPane'
import { paneIcons } from '../icons/PaneIcons'
import './PaneTab.css'

export function PaneTab({ params }: IDockviewPanelHeaderProps<TextPaneParams>) {
  const Icon = paneIcons[params.icon]

  return (
    <div className="pane-tab">
      <Icon className="pane-tab__icon" />
      <span className="pane-tab__title">{params.title}</span>
    </div>
  )
}
