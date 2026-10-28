import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { paneRegistry, PANE_DRAG_MIME_TYPE } from '../../panes/registry'
import { paneIcons } from '../icons/PaneIcons'
import { useLayoutStore } from '../../store/layoutStore'
import { fetchDefaultLayout, fetchLayoutFromUrl, LAYOUT_PRESETS } from '../../panes/layoutPersistence'
import './TitleBar.css'

// Every registered pane is listed, including the non-removable Video Player — it's
// always docked (singleton, never closed), so the same singleton+docked check below that
// greys out I/O once it's already open naturally keeps Video permanently greyed out too,
// rather than hiding it from the menu entirely.
const addablePanes = paneRegistry

export function TitleBar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const api = useLayoutStore((state) => state.api)
  const dockedCounts = useLayoutStore((state) => state.dockedCounts)

  useEffect(() => {
    if (!menuOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  const handlePaneDragStart = (event: DragEvent<HTMLDivElement>, component: string) => {
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(PANE_DRAG_MIME_TYPE, component)

    // Drag a floating copy of the chip itself so the ghost matches exactly
    // what the tab will look like once docked.
    const chip = event.currentTarget.querySelector('.title-bar__pane-chip')
    if (chip instanceof HTMLElement) {
      const clone = chip.cloneNode(true) as HTMLElement
      clone.style.position = 'fixed'
      clone.style.top = '-1000px'
      clone.style.left = '-1000px'
      document.body.appendChild(clone)
      event.dataTransfer.setDragImage(clone, 14, 14)
      setTimeout(() => clone.remove(), 0)
    }

    // Don't close the menu here: that would unmount the very element the
    // browser just started dragging, which cancels the drag in
    // most browsers. Close once the drag actually concludes instead.
  }

  const handlePaneDragEnd = () => {
    setMenuOpen(false)
  }

  const handleExportLayout = () => {
    if (!api) return
    const json = api.toJSON()
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'dare-layout.json'
    anchor.click()
    URL.revokeObjectURL(url)
    setMenuOpen(false)
  }

  const handlePickLoadLayout = () => {
    fileInputRef.current?.click()
  }

  const handleResetToDefaultLayout = async () => {
    if (!api) return
    try {
      const layout = await fetchDefaultLayout()
      api.fromJSON(layout as Parameters<typeof api.fromJSON>[0])
    } catch (error) {
      console.error('Failed to load the default layout.', error)
      window.alert('Could not load the default layout.')
    }
    setMenuOpen(false)
  }

  const handleLoadPreset = async (name: string, url: string) => {
    if (!api) return
    try {
      const layout = await fetchLayoutFromUrl(url)
      api.fromJSON(layout as Parameters<typeof api.fromJSON>[0])
    } catch (error) {
      console.error(`Failed to load the "${name}" layout.`, error)
      window.alert(`Could not load the "${name}" layout.`)
    }
    setMenuOpen(false)
  }

  const handleLoadLayoutFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    setMenuOpen(false)
    if (!file || !api) return

    const text = await file.text()
    api.fromJSON(JSON.parse(text))
  }

  return (
    <div className="title-bar">
      <span className="title-bar__title">DARE Coder</span>

      <div className="title-bar__menu" ref={menuRef}>
        <button
          type="button"
          className="title-bar__menu-button"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          View
        </button>

        {menuOpen && (
          <div className="title-bar__dropdown">
            <div className="title-bar__section-label">Add Panes</div>
            {addablePanes.map((definition) => {
              const Icon = paneIcons[definition.icon]
              const disabled = definition.singleton && (dockedCounts[definition.component] ?? 0) > 0
              return (
                <div
                  key={definition.component}
                  className="title-bar__menu-item"
                  draggable={!disabled}
                  aria-disabled={disabled}
                  onDragStart={(event) => handlePaneDragStart(event, definition.component)}
                  onDragEnd={handlePaneDragEnd}
                >
                  <span className="title-bar__pane-chip">
                    <Icon className="title-bar__pane-chip-icon" />
                    <span>{definition.title}</span>
                  </span>
                </div>
              )
            })}

            <div className="title-bar__separator" />

            <div className="title-bar__section-label">Layout</div>
            <button
              type="button"
              className="title-bar__menu-item title-bar__menu-item--action"
              onClick={handleResetToDefaultLayout}
            >
              Default Layout
            </button>
            {LAYOUT_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                className="title-bar__menu-item title-bar__menu-item--action"
                onClick={() => handleLoadPreset(preset.name, preset.url)}
              >
                {preset.name}
              </button>
            ))}
            <button type="button" className="title-bar__menu-item title-bar__menu-item--action" onClick={handlePickLoadLayout}>
              Load Layout…
            </button>
            <button type="button" className="title-bar__menu-item title-bar__menu-item--action" onClick={handleExportLayout}>
              Export Layout…
            </button>
          </div>
        )}
      </div>

      <input ref={fileInputRef} type="file" accept=".json,application/json" hidden onChange={handleLoadLayoutFile} />
    </div>
  )
}
