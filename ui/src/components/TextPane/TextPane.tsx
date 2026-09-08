import type { ChangeEvent } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import type { PaneIconKind } from '../icons/PaneIcons'
import { PaneHeader } from '../PaneHeader/PaneHeader'
import { usePaneStore } from '../../store/paneStore'
import './TextPane.css'

export interface TextPaneParams {
  title: string
  icon: PaneIconKind
  placeholder?: string
}

export function TextPane({ api, params }: IDockviewPanelProps<TextPaneParams>) {
  const content = usePaneStore((state) => state.paneContent[api.id] ?? '')
  const setPaneContent = usePaneStore((state) => state.setPaneContent)

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setPaneContent(api.id, event.target.value)
  }

  return (
    <div className="text-pane">
      <PaneHeader title={params.title} icon={params.icon} />
      <textarea
        className="text-pane__content"
        value={content}
        onChange={handleChange}
        placeholder={params.placeholder ?? 'Type something…'}
        spellCheck={false}
      />
    </div>
  )
}
