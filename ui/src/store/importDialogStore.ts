import { create } from 'zustand'

export interface PendingImportFile {
  name: string
  text: string
  headers: string[]
  kind: 'csv' | 'loopy' | 'solomon' | 'tracking'
}

/** Cross-tree signal connecting the I/O pane (inside a dockview panel, pane-width
 * constrained) to the import dialog (mounted as a sibling of the whole layout in App.tsx,
 * so it can cover the full app). */
interface ImportDialogState {
  pendingFile: PendingImportFile | null
  open: (file: PendingImportFile) => void
  close: () => void
}

export const useImportDialogStore = create<ImportDialogState>((set) => ({
  pendingFile: null,
  open: (file) => set({ pendingFile: file }),
  close: () => set({ pendingFile: null }),
}))
