import './App.css'
import { DockviewLayout } from './components/DockviewLayout/DockviewLayout'
import { useTransportShortcuts } from './hooks/useTransportShortcuts'
import { useDevTestData } from './hooks/useDevTestData'
import { useAudioDecoder } from './hooks/useAudioDecoder'

function App() {
  useTransportShortcuts()
  useDevTestData()
  useAudioDecoder()

  return (
    <div className="app">
      <DockviewLayout />
    </div>
  )
}

export default App
