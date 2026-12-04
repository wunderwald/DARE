import { create } from 'zustand'

/** Same cross-tree-signal pattern as importDialogStore.ts: the I/O pane (inside a
 * pane-width-constrained dockview panel) just flips this open; the actual dialog is mounted
 * as a sibling of the whole layout in App.tsx, so it can cover the full app. No payload is
 * needed (unlike import's `pendingFile`) — the dialog reads directly from timelineStore/
 * playbackStore once open, rather than being handed a specific file to act on. */
interface ExportDialogState {
  isOpen: boolean
  open: () => void
  close: () => void
}

export const useExportDialogStore = create<ExportDialogState>((set) => ({
  isOpen: false,
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
}))
