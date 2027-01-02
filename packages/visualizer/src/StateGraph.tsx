import { History, type NodeSnapshot } from '@daags/core'

// eslint-disable-next-line import/namespace
import * as d3 from 'd3'
import * as d3dag from 'd3-dag'
import { useSyncExternalStore, useMemo, useState } from 'react'

/**
 * get transform for arrow rendering
 *
 * This transform takes anything with points (a graph link) and returns a
 * transform that puts an arrow on the last point, aligned based off of the
 * second to last.
 */
function arrowTransform({
  points
}: {
  points: readonly (readonly [number, number])[]
}): string {
  const [[x1, y1], [x2, y2]] = points.slice(-2)
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 90
  return `translate(${x2}, ${y2}) rotate(${angle})`
}

function getGraph(
  data: { id: string; parentIds: string[] }[],
  nodeRadius: number
) {
  // create our builder and turn the raw data into a graph
  const builder = d3dag.graphStratify()
  const graph = builder(data)

  // Compute Layout

  // set the layout functions
  const nodeSize = [nodeRadius * 2, nodeRadius * 2] as const
  // this truncates the edges so we can render arrows nicely
  const shape = d3dag.tweakShape(nodeSize, d3dag.shapeEllipse)
  // use this to render our edges
  // const line = d3.line().curve(d3.curveMonotoneY);
  // here's the layout operator, uncomment some of the settings
  const layout = d3dag
    .sugiyama()
    .layering(d3dag.layeringLongestPath())
    .coord(d3dag.coordGreedy())
    //.coord(d3dag.coordQuad())
    .nodeSize(nodeSize)
    .gap([nodeRadius, nodeRadius])
    .tweaks([shape])

  // actually perform the layout and get the final size
  const { width, height } = layout(graph)

  return { graph, width, height }
}

// Inspecting a value should never take down the component being inspected.
function formatDetails(value: unknown) {
  try {
    if (value instanceof Error) {
      return String(value)
    }
    const seen = new WeakSet<object>()
    return JSON.stringify(
      value,
      (_, part) => {
        if (typeof part === 'bigint') {
          return String(part)
        }
        if (part && typeof part === 'object') {
          if (seen.has(part)) {
            return '[Repeated reference]'
          }
          seen.add(part)
        }
        return part
      },
      2
    )
  } catch {
    return '[Unavailable]'
  }
}

export function StateGraph({ initialNode }: { initialNode?: string } = {}) {
  useSyncExternalStore(
    History.subscribe,
    History.getRevision,
    History.getRevision
  )
  const history = History.events.filter((event) => event.hasSnapshot)
  const [selectedId, selectEvent] = useState<number | null>(null)
  const selected = history.find((event) => event.id === selectedId)
  const activeMutation = selected?.type === 'mutation' ? selected : null
  const state = selected?.snapshot ?? History.capture()

  const [activeNode, setActiveNode] = useState<string | null>(
    initialNode ?? null
  )

  const line = d3.line().curve(d3.curveMonotoneY)
  const arrowSize = 80
  const arrowLen = Math.sqrt((4 * arrowSize) / Math.sqrt(3))
  const arrow = d3.symbol().type(d3.symbolTriangle).size(arrowSize)

  const activeEntity =
    activeNode !== null && Object.hasOwn(state, activeNode)
      ? state[activeNode]
      : null
  // State changes should not invoke the graph layout solver again.
  const topology = JSON.stringify(
    Object.values(state).map(({ key, parents }) => ({
      id: key,
      parentIds: parents
    }))
  )
  const { graph, width, height } = useMemo(
    () => getGraph(JSON.parse(topology), 40),
    [topology]
  )

  const nodes = [...graph.nodes()]
  const links = [...graph.links()]

  const stroke = (node: NodeSnapshot) => {
    if (!node.mounts) {
      return '#CCCCCC'
    }
    if (node.status === 'error') {
      return '#dc2626'
    }
    return node.status === 'pending' ? 'url(#pending)' : '#000000'
  }

  return (
    <div className="w-full flex flex-col relative pl-[8px] h-screen overflow-hidden">
      {/* Tailwind Custom Animation */}
      <style>
        {`
          @keyframes flashFade {
            0% { color: blue; background-color: rgba(199, 210, 254, var(--tw-bg-opacity)); }
            100% { color: black; background-color: rgba(243, 244, 246, var(--tw-bg-opacity)); }
          }
          .animate-flash {
            animation: flashFade 5s ease-in-out;
          }
        `}
      </style>
      <div className="h-1/3 w-full flex items-center justify-center border-b p-2">
        <svg
          id="svg"
          className="w-full h-full"
          preserveAspectRatio="xMidYMid meet"
          viewBox={`0 0 ${width + 4} ${height + 4}`}
        >
          <defs>
            <linearGradient id="pending" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="cyan">
                <animate
                  attributeName="stop-color"
                  values="cyan; magenta; yellow; cyan"
                  dur="4s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="100%" stopColor="magenta">
                <animate
                  attributeName="stop-color"
                  values="magenta; yellow; cyan; magenta"
                  dur="4s"
                  repeatCount="indefinite"
                />
              </stop>
            </linearGradient>
          </defs>
          <g transform="translate(2, 2)">
            <defs id="defs" />
            <g id="links">
              {links.map((link) => {
                return (
                  <path
                    key={JSON.stringify([
                      link.source.data.id,
                      link.target.data.id
                    ])}
                    d={line(link.points) as string}
                    fill="none"
                    strokeWidth="2"
                    stroke={
                      state[link.target.data.id].mounts
                        ? stroke(state[link.source.data.id])
                        : '#CCCCCC'
                    }
                  />
                )
              })}
            </g>

            <g id="nodes">
              {nodes.map((node) => {
                const label = node.data.id
                const lines =
                  label.length > 11 ? label.split(/(?=[A-Z][a-z])/) : [label]
                return (
                  <g
                    key={node.data.id}
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    aria-pressed={activeEntity?.key === label}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        setActiveNode(label)
                      }
                    }}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={() => setActiveNode(label)}
                  >
                    <circle
                      r="40"
                      stroke={stroke(state[node.data.id])}
                      strokeWidth={state[node.data.id].directMounts ? 4 : 2}
                      fill={
                        activeEntity && activeEntity.key === node.data.id
                          ? '#e5e7eb'
                          : '#ffffff'
                      }
                    />
                    <text
                      fontWeight="bold"
                      fontSize="12px"
                      fontFamily="sans-serif"
                      textAnchor="middle"
                      alignmentBaseline="middle"
                      fill="black"
                    >
                      {lines.map((word, i) => (
                        <tspan
                          key={i}
                          x="0"
                          y={(i - (lines.length - 1) / 2) * 14}
                        >
                          {word}
                        </tspan>
                      ))}
                    </text>
                  </g>
                )
              })}
            </g>

            <g id="arrows">
              {links.map((link) => {
                return (
                  <path
                    key={JSON.stringify([
                      link.source.data.id,
                      link.target.data.id
                    ])}
                    d={arrow() as string}
                    fill={
                      state[link.target.data.id].mounts > 0
                        ? '#000000'
                        : '#CCCCCC'
                    }
                    transform={arrowTransform(link)}
                    stroke="white"
                    strokeWidth="2"
                    strokeDasharray={`${arrowLen},${arrowLen}`}
                  />
                )
              })}
            </g>
          </g>
        </svg>
      </div>
      <div className="flex flex-1 h-2/3 [overflow-wrap:anywhere]">
        <div className="w-1/3 flex flex-col border-r border-gray-300">
          <div className="sticky top-0 border-b p-2 flex items-baseline justify-between">
            <h3>State Events</h3>
            <button
              type="button"
              className={
                'text-underline text-sm cursor-pointer' +
                (!selected ? ' text-blue-500' : ' text-grey-500')
              }
              onClick={() => selectEvent(null)}
            >
              follow latest
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {history
              .map((s, i) => {
                return (
                  <button
                    type="button"
                    className={`block w-full break-words text-left px-2 animate-flash bg-gray-100 cursor-pointer hover:text-indigo-500 hover:bg-indigo-100 ${
                      selected?.id === s.id ||
                      (!selected && i === history.length - 1)
                        ? 'text-pink-600 bg-pink-200'
                        : ''
                    } ${
                      i > 0 && history[i].tick !== history[i - 1].tick
                        ? ' border-b border-pink-300'
                        : ''
                    }`}
                    key={s.id}
                    onClick={() => selectEvent(s.id)}
                  >
                    <span>
                      {s.type === 'mutation'
                        ? 'mutation ' + s.mutation.key
                        : (s.async ? 'async ' : '') +
                          s.type +
                          ' ' +
                          s.entity.key}
                    </span>
                  </button>
                )
              })
              .reverse()}
          </div>
        </div>
        {activeEntity && (
          <div className="w-1/2 flex flex-col border-r flex-1">
            <div className="sticky top-0 border-b p-2 flex items-baseline justify-between">
              <h3>Node Details</h3>
            </div>
            <div
              className="overflow-y-auto px-2 py-1"
              tabIndex={0}
              role="region"
              aria-label="Node details"
            >
              <p>node: {activeEntity.key}</p>
              <p>
                directMounts: {activeEntity.directMounts}
                {activeEntity.listenerCallers.length > 0 &&
                  ` (${activeEntity.listenerCallers.join(', ')})`}
              </p>
              <p>totalMounts: {activeEntity.mounts}</p>
              <p>selfStatus: {activeEntity.status}</p>
              {activeEntity.status === 'error' && (
                <p>{formatDetails(activeEntity.error)}</p>
              )}
              <p>pendingParents: {activeEntity.pendingParentCount} </p>
              <div>
                value:{' '}
                <pre className="whitespace-pre-wrap text-sm">
                  {formatDetails(activeEntity.value)}
                </pre>
              </div>
            </div>
          </div>
        )}
        {activeMutation && (
          <div className="w-1/2 flex flex-col flex-1">
            <div className="sticky top-0 border-b p-2 flex items-baseline justify-between">
              <h3>Mutation Details</h3>
            </div>
            <div
              className="overflow-y-auto px-2 py-1"
              tabIndex={0}
              role="region"
              aria-label="Mutation details"
            >
              <p>mutation: {activeMutation.mutation.key}</p>
              <p>deps: {activeMutation.mutation.deps.join(', ')}</p>
              <div>
                args:{' '}
                <pre className="whitespace-pre-wrap text-sm">
                  {formatDetails(activeMutation.args)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
