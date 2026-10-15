import { useEffect, useRef, useState } from 'react'

/**
 * Open/closed state for a popup menu that closes itself on an outside pointerdown or
 * Escape — the same dismiss behavior TitleBar's View menu implements inline, shared here
 * so each new popup (e.g. a filter menu) doesn't have to re-derive it.
 */
export function useDismissableMenu<T extends HTMLElement>() {
  const [open, setOpen] = useState(false)
  const ref = useRef<T>(null)

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return [open, setOpen, ref] as const
}
