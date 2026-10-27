import './App.css'
import { DockviewLayout } from './components/DockviewLayout/DockviewLayout'
import { TitleBar } from './components/TitleBar/TitleBar'
import { ImportCsvDialog } from './components/ImportCsvDialog/ImportCsvDialog'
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
      <ImportCsvDialog />
    </div>
  )
}

export default App
