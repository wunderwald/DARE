import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ComponentType, DragEvent, SVGProps } from 'react'
import { paneRegistry, PANE_DRAG_MIME_TYPE } from '../../panes/registry'
import { paneIcons } from '../icons/PaneIcons'
import {
  LayoutPresetIcon,
  LayoutAudioIcon,
  LayoutValidationIcon,
  LayoutDiffIcon,
  LayoutImportIcon,
  LayoutExportIcon,
} from '../icons/LayoutMenuIcons'
import { useLayoutStore } from '../../store/layoutStore'
import { fetchDefaultLayout, fetchLayoutFromUrl, LAYOUT_PRESETS } from '../../panes/layoutPersistence'
import './TitleBar.css'

// Named presets get a glyph that hints at what they're for; anything not
// listed here (a future preset) just falls back to the plain layout icon.
const presetIcons: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  'Audio Analysis': LayoutAudioIcon,
  Validation: LayoutValidationIcon,
  'Diff Resolving': LayoutDiffIcon,
}

// Every registered pane is listed, including the non-removable Video Player — it's
// always docked (singleton, never closed), so the same singleton+docked check below that
// greys out I/O once it's already open naturally keeps Video permanently greyed out too,
// rather than hiding it from the menu entirely.
const addablePanes = paneRegistry

type OpenMenu = 'panes' | 'layouts' | null

export function TitleBar() {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null)
  const panesMenuRef = useRef<HTMLDivElement>(null)
  const layoutsMenuRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const api = useLayoutStore((state) => state.api)
  const dockedCounts = useLayoutStore((state) => state.dockedCounts)

  // Only one of the two menus is ever open at once, so a single outside-click/Escape
  // handler — scoped to whichever one is currently open — covers both.
  useEffect(() => {
    if (!openMenu) return
    const activeMenuRef = openMenu === 'panes' ? panesMenuRef : layoutsMenuRef

    const handlePointerDown = (event: PointerEvent) => {
      if (activeMenuRef.current && !activeMenuRef.current.contains(event.target as Node)) setOpenMenu(null)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null)
    }

    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [openMenu])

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
    setOpenMenu(null)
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
    setOpenMenu(null)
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
    setOpenMenu(null)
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
    setOpenMenu(null)
  }

  const handleLoadLayoutFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    setOpenMenu(null)
    if (!file || !api) return

    const text = await file.text()
    api.fromJSON(JSON.parse(text))
  }

  return (
    <div className="title-bar">
      <span className="title-bar__title">DARE Validator</span>

      <div className="title-bar__menu" ref={panesMenuRef}>
        <button
          type="button"
          className="title-bar__menu-button"
          aria-expanded={openMenu === 'panes'}
          onClick={() => setOpenMenu((current) => (current === 'panes' ? null : 'panes'))}
        >
          Panes
        </button>

        {openMenu === 'panes' && (
          <div className="title-bar__dropdown">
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
                    <Icon className="title-bar__menu-item-icon" />
                    <span>{definition.title}</span>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="title-bar__menu" ref={layoutsMenuRef}>
        <button
          type="button"
          className="title-bar__menu-button"
          aria-expanded={openMenu === 'layouts'}
          onClick={() => setOpenMenu((current) => (current === 'layouts' ? null : 'layouts'))}
        >
          Layouts
        </button>

        {openMenu === 'layouts' && (
          <div className="title-bar__dropdown">
            <button
              type="button"
              className="title-bar__menu-item title-bar__menu-item--action"
              onClick={handleResetToDefaultLayout}
            >
              <LayoutPresetIcon className="title-bar__menu-item-icon" />
              Default Layout
            </button>
            {LAYOUT_PRESETS.map((preset) => {
              const Icon = presetIcons[preset.name] ?? LayoutPresetIcon
              return (
                <button
                  key={preset.url}
                  type="button"
                  className="title-bar__menu-item title-bar__menu-item--action"
                  onClick={() => handleLoadPreset(preset.name, preset.url)}
                >
                  <Icon className="title-bar__menu-item-icon" />
                  {preset.name}
                </button>
              )
            })}

            <div className="title-bar__separator" />

            <button type="button" className="title-bar__menu-item title-bar__menu-item--action" onClick={handlePickLoadLayout}>
              <LayoutImportIcon className="title-bar__menu-item-icon" />
              Load Layout from JSON…
            </button>
            <button type="button" className="title-bar__menu-item title-bar__menu-item--action" onClick={handleExportLayout}>
              <LayoutExportIcon className="title-bar__menu-item-icon" />
              Export Layout to JSON…
            </button>
          </div>
        )}
      </div>

      <input ref={fileInputRef} type="file" accept=".json,application/json" hidden onChange={handleLoadLayoutFile} />
    </div>
  )
}
