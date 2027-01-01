import { useState, ReactNode } from 'react'
import { StateGraph } from './StateGraph'
import type { ReplayListener } from './Playback'

interface ResizableSidebarProps {
  mainContent: ReactNode
  onReplayFrame?: ReplayListener
}

export const WithVisualization = ({
  mainContent,
  onReplayFrame
}: ResizableSidebarProps) => {
  const [sidebarWidth, setSidebarWidth] = useState<string | number>('44%')

  return (
    <div className="dv-layout flex flex-col lg:flex-row">
      {/* Subscribe before the app mounts its first entities. */}
      <div
        className="dv-sidebar order-last relative bg-gray-100 min-w-full max-w-full lg:pl-2 lg:min-w-[360px] lg:max-w-[calc(100%_-_520px)]"
        style={{ width: sidebarWidth }}
      >
        <div
          className="hidden lg:block z-10 absolute top-0 left-0 h-full w-2 bg-slate-200 hover:bg-slate-400 cursor-ew-resize touch-none"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              setSidebarWidth(Math.max(360, window.innerWidth - e.clientX))
            }
          }}
        />
        <StateGraph onReplayFrame={onReplayFrame} />
      </div>
      <div className="dv-main min-w-0 flex-1">{mainContent}</div>
    </div>
  )
}
