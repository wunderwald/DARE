import './App.css'
import { DockviewLayout } from './components/DockviewLayout/DockviewLayout'
import { useTransportShortcuts } from './hooks/useTransportShortcuts'
import { useDevTestData } from './hooks/useDevTestData'

function App() {
  useTransportShortcuts()
  useDevTestData()

  return (
    <div className="app">
      <DockviewLayout />
    </div>
  )
}

export default App
