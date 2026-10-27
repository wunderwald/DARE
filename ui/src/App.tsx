import './App.css'
import { DockviewLayout } from './components/DockviewLayout/DockviewLayout'
import { TitleBar } from './components/TitleBar/TitleBar'
import { ImportCsvDialog } from './components/ImportCsvDialog/ImportCsvDialog'
import { ImportSolomonDialog } from './components/ImportCsvDialog/ImportSolomonDialog'
import { ImportLoopyDialog } from './components/ImportLoopyDialog/ImportLoopyDialog'
import { useTransportShortcuts } from './hooks/useTransportShortcuts'
import { useDevTestData } from './hooks/useDevTestData'
import { useAudioDecoder } from './hooks/useAudioDecoder'

function App() {
  useTransportShortcuts()
  useDevTestData()
  useAudioDecoder()

  return (
    <div className="app">
      <TitleBar />
      <div className="app__layout">
        <DockviewLayout />
      </div>
      {/* Each self-gates on pendingFile?.kind, so at most one ever renders — the same
          single-pending-file guarantee importDialogStore already provides. */}
      <ImportCsvDialog />
      <ImportSolomonDialog />
      <ImportLoopyDialog />
    </div>
  )
}

export default App
