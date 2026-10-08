import type { ChangeEvent } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import type { PaneParams } from '../PaneTab/PaneTab'
import './TextPane.css'

export interface TextPaneParams extends PaneParams {
  placeholder?: string
  /** Lives on the panel's own params (not a separate store) so it's layout state: it rides
   * along with dockview's own toJSON()/fromJSON() and the local-storage layout auto-save,
   * rather than needing its own persistence, export, or import logic. */
  content?: string
}

export function TextPane({ api, params }: IDockviewPanelProps<TextPaneParams>) {
  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    api.updateParameters({ content: event.target.value })
  }

  return (
    <textarea
      className="text-pane__content"
      value={params.content ?? ''}
      onChange={handleChange}
      placeholder={params.placeholder ?? 'Type something…'}
      spellCheck={false}
    />
  )
}
