import './App.css'
import { DockviewLayout } from './components/DockviewLayout/DockviewLayout'
import { useTransportShortcuts } from './hooks/useTransportShortcuts'

function App() {
  useTransportShortcuts()

  return (
    <div className="app">
      <DockviewLayout />
    </div>
  )
}

export default App
