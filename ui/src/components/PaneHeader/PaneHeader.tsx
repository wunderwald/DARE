import type { PaneIconKind } from '../icons/PaneIcons'
import { paneIcons } from '../icons/PaneIcons'
import './PaneHeader.css'

interface PaneHeaderProps {
  title: string
  icon: PaneIconKind
}

export function PaneHeader({ title, icon }: PaneHeaderProps) {
  const Icon = paneIcons[icon]

  return (
    <div className="pane-header">
      <Icon className="pane-header__icon" />
      <span className="pane-header__title">{title}</span>
    </div>
  )
}
