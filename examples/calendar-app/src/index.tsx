import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import type { HistoryEvent } from '@daags/core'
import { ReplayBoundary } from '@daags/hooks'
import 'tailwindcss/tailwind.css'
import App from './components/App'
import { WithVisualization } from '@daags/visualizer'
import server from './api'
server()

const container = document.getElementById('root') as HTMLDivElement
const root = createRoot(container)

function CalendarDemo() {
  const [frame, setFrame] = useState<HistoryEvent | null>(null)
  return (
    <WithVisualization
      onReplayFrame={setFrame}
      mainContent={
        <ReplayBoundary frame={frame}>
          <App />
        </ReplayBoundary>
      }
    />
  )
}

root.render(<CalendarDemo />)
