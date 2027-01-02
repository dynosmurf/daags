import { useEffect, useMemo, useRef, useState } from 'react'
import type { HistoryEvent } from '@daags/core'
import * as d3 from 'd3'
import * as d3dag from 'd3-dag'
import { eventTargets, type Playback } from './Playback'

const line = d3.line().curve(d3.curveMonotoneY)
const size = [80, 80] as const

function layout(data: { id: string; parentIds: string[] }[]) {
  const graph = d3dag.graphStratify()(data)
  const shape = d3dag.tweakShape(size, d3dag.shapeEllipse)
  const solve = d3dag
    .sugiyama()
    .layering(d3dag.layeringLongestPath())
    .coord(d3dag.coordGreedy())
    .nodeSize(size)
    .gap([30, 38])
    .tweaks([shape])
  const { width, height } = solve(graph)
  return {
    width: width + 28,
    height: height + 28,
    nodes: [...graph.nodes()],
    links: [...graph.links()].map(({ source, target, points }) => {
      const [[x, y], [endX, endY]] = points.slice(-2)
      const angle = (Math.atan2(endY - y, endX - x) * 180) / Math.PI
      return {
        from: source.data.id,
        to: target.data.id,
        path: line(points)!,
        arrow: `translate(${endX}, ${endY}) rotate(${angle})`
      }
    })
  }
}

function wrap(key: string) {
  if (key.length <= 9) {
    return [key]
  }
  const words = key
    .split(/(?=[A-Z][a-z])/)
    .flatMap((word) => word.match(/.{1,10}/gu) ?? [])
  return words.length < 4
    ? words
    : [...words.slice(0, 2), words[2].slice(0, 8) + '…']
}

interface Props {
  state: HistoryEvent['snapshot']
  playback: Playback
  selected: string | null
  select: (key: string) => void
}

export function Graph({ state, playback, selected, select }: Props) {
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<HTMLDivElement>(null)
  const { frame, events, index } = playback
  // Reuse all positions and curves while stepping through the same topology.
  const topology = JSON.stringify(
    Object.values(state).map(({ key, parents }) => ({
      id: key,
      parentIds: parents
    }))
  )
  const { width, height, nodes, links } = useMemo(
    () => layout(JSON.parse(topology)),
    [topology]
  )

  const active = frame ? eventTargets(frame) : []
  const visited = new Map<string, string>()
  for (let i = 0; i < index; i++) {
    const event = events[i]
    if (event.cause.id === frame?.cause.id && 'entity' in event) {
      visited.set(event.entity.key, event.origin)
    }
  }

  useEffect(() => {
    const panel = viewport.current
    if (!panel || zoom === 1) {
      return
    }
    // Pan inside the canvas, without scrolling the page or stealing focus.
    const target = panel.querySelector('.dv-node[data-active="true"]')
    if (target) {
      const box = target.getBoundingClientRect()
      const bounds = panel.getBoundingClientRect()
      if (box.left < bounds.left || box.right > bounds.right) {
        panel.scrollLeft +=
          box.left - bounds.left + (box.width - bounds.width) / 2
      }
      if (box.top < bounds.top || box.bottom > bounds.bottom) {
        panel.scrollTop +=
          box.top - bounds.top + (box.height - bounds.height) / 2
      }
    }
  }, [frame?.id, zoom])

  const scale = zoom * 100 + '%'
  return (
    <div className="dv-graph" data-kind={frame?.origin ?? 'direct'}>
      <div className="dv-canvas" ref={viewport}>
        <svg
          aria-label="State graph dependencies"
          role="group"
          style={{ width: scale, height: scale }}
          viewBox={`0 0 ${width} ${height}`}
        >
          <g transform="translate(14, 14)">
            <g id="links">
              {links.map(({ from, to, path, arrow }) => {
                const flowing =
                  frame &&
                  'entity' in frame &&
                  active.includes(to) &&
                  visited.has(from)
                return (
                  <g
                    key={JSON.stringify([from, to])}
                    className="dv-link"
                    data-flow={flowing}
                    data-muted={!state[to].mounts}
                  >
                    <path d={path} className="dv-line" />
                    {flowing && (
                      <path
                        key={frame?.id}
                        d={path}
                        className="dv-flow"
                        pathLength="1"
                      />
                    )}
                    <path d="M0 0 -11 5 -11 -5Z" transform={arrow} />
                  </g>
                )
              })}
            </g>
            <g id="nodes">
              {nodes.map((node) => {
                const key = node.data.id
                const data = state[key]
                const highlighted = active.includes(key)
                const words = wrap(key)
                const status = data.mounts ? data.status : 'unmounted'
                return (
                  <g
                    key={key}
                    role="button"
                    tabIndex={0}
                    className="dv-node"
                    aria-label={key}
                    aria-pressed={selected === key}
                    data-active={highlighted}
                    data-visited={visited.get(key)}
                    data-status={status}
                    data-subscribed={data.directMounts > 0}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        select(key)
                      }
                    }}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={() => select(key)}
                  >
                    <title>
                      {key +
                        ' · ' +
                        status +
                        (highlighted && frame ? ' · ' + frame.origin : '')}
                    </title>
                    {highlighted && (
                      <path
                        key={frame?.id}
                        className="dv-pulse"
                        d="M-44 0a44 44 0 1 0 88 0a44 44 0 1 0 -88 0"
                      />
                    )}
                    <circle r="40" />
                    <text textAnchor="middle" dominantBaseline="central">
                      {words.map((word, i) => (
                        <tspan
                          key={i}
                          x="0"
                          y={(i - (words.length - 1) / 2) * 15}
                        >
                          {word}
                        </tspan>
                      ))}
                    </text>
                    {(status === 'pending' || status === 'error') && (
                      <g transform="translate(28 -28)" className="dv-flag">
                        <rect x="-11" y="-11" width="22" height="22" rx="11" />
                        <text textAnchor="middle" dominantBaseline="central">
                          {status === 'error' ? '!' : '…'}
                        </text>
                      </g>
                    )}
                  </g>
                )
              })}
            </g>
          </g>
        </svg>
        {!nodes.length && <p className="dv-empty">Waiting for nodes</p>}
      </div>
      <div className="dv-key">
        <span data-kind="mutation" title="Mutations and direct updates">
          Mutation
        </span>
        <span data-kind="request">Request</span>
        <span data-kind="response">Response</span>
        <span data-kind="push">Push</span>
        <span data-kind="derived">Derived</span>
        <span data-kind="error">Error</span>
        <div className="dv-zoom">
          <button
            type="button"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => setZoom(zoom - 0.5)}
            disabled={zoom === 1}
          >
            −
          </button>
          <button
            type="button"
            title="Fit graph"
            aria-label={'Fit graph, ' + scale}
            onClick={() => setZoom(1)}
          >
            {zoom * 100}%
          </button>
          <button
            type="button"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => setZoom(zoom + 0.5)}
            disabled={zoom === 3}
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}
