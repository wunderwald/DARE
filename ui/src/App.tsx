import './App.css'
import { DockviewLayout } from './components/DockviewLayout/DockviewLayout'
import { TitleBar } from './components/TitleBar/TitleBar'
import { ImportCsvDialog } from './components/ImportCsvDialog/ImportCsvDialog'
import { ImportSolomonDialog } from './components/ImportCsvDialog/ImportSolomonDialog'
import { ImportTrackingDialog } from './components/ImportCsvDialog/ImportTrackingDialog'
import { ImportLoopyDialog } from './components/ImportLoopyDialog/ImportLoopyDialog'
import { ExportJsonDialog } from './components/ExportJsonDialog/ExportJsonDialog'
import { useTransportShortcuts } from './hooks/useTransportShortcuts'
// import { useDevTestData } from './hooks/useDevTestData'
import { useAudioDecoder } from './hooks/useAudioDecoder'

function App() {
  useTransportShortcuts()
  // useDevTestData()
  useAudioDecoder()

  return (
    <div className="app">
      <TitleBar />
      <div className="app__layout">
        <DockviewLayout />
      </div>
      <ImportCsvDialog />
      <ImportSolomonDialog />
      <ImportLoopyDialog />
      <ImportTrackingDialog />
      <ExportJsonDialog />
    </div>
  )
}

export default App
