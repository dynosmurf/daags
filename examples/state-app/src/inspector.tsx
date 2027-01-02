import { createRoot } from 'react-dom/client'
import { StateGraph, type ReplayListener } from '@daags/visualizer'

// React is only needed when the user asks to inspect the graph.
export function attach(target: HTMLElement, onReplayFrame: ReplayListener) {
  const root = createRoot(target)
  root.render(<StateGraph onReplayFrame={onReplayFrame} />)
  return () => root.unmount()
}
