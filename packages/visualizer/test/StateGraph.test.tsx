// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Entity, History } from '@daags/core'
import { useEntity } from '@daags/hooks'
import { StateGraph, WithVisualization } from '../src'

it('records the initial mount and keeps a selected frame until it expires', () => {
  let value = 1
  const counter = new Entity('counter', [], () => value)
  function Counter() {
    return <output>{useEntity(counter)}</output>
  }
  History.limit = 3
  const view = render(<WithVisualization mainContent={<Counter />} />)
  try {
    fireEvent.click(screen.getByRole('button', { name: 'counter' }))
    const initial = screen.getByRole('button', { name: 'change counter' })
    fireEvent.click(initial)
    act(() => {
      value++
      counter.refresh()
    })
    expect(view.container.querySelector('output')?.textContent).toBe('2')
    expect(view.container.querySelector('pre')?.textContent).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'follow latest' }))
    expect(view.container.querySelector('pre')?.textContent).toBe('2')
    fireEvent.click(initial)
    act(() => {
      value++
      counter.refresh()
      value++
      counter.refresh()
    })
    expect(view.container.querySelector('pre')?.textContent).toBe('4')
  } finally {
    view.unmount()
    History.limit = 100
    History.clear()
  }
})

it('keeps details usable for unusual errors and non-JSON state', () => {
  const failed = new Entity('failed', [], () => {
    throw Object.create(null)
  })
  const cycle = { count: BigInt(17), self: {} }
  cycle.self = cycle
  const data = new Entity('data', [], () => cycle)
  const opaque = new Entity('opaque', [], () => ({
    toJSON() {
      throw new Error('not serializable')
    }
  }))
  failed.mount()
  data.mount()
  opaque.mount()
  const view = render(<StateGraph />)
  try {
    fireEvent.click(screen.getByRole('button', { name: 'failed' }))
    expect(screen.getByText('selfStatus: error')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'opaque' }))
    expect(screen.getByText('[Unavailable]')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'data' }))
    const detail = view.container.querySelector('pre')?.textContent
    expect(detail).toContain('17')
    expect(detail).toContain('[Repeated reference]')
  } finally {
    view.unmount()
    failed.unmount()
    data.unmount()
    opaque.unmount()
    History.clear()
  }
})

it('hides details for a node absent from a past snapshot, even with a built-in name', () => {
  const first = new Entity('first', [], () => 1)
  const view = render(<StateGraph />)
  try {
    act(() => first.mount())
    const late = new Entity('constructor', [], () => 2)
    act(() => late.mount())
    fireEvent.click(screen.getByRole('button', { name: 'constructor' }))
    expect(screen.getByText('Node Details')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'change first' }))
    expect(screen.queryByText('Node Details')).toBeNull()
    act(() => late.unmount())
  } finally {
    view.unmount()
    first.unmount()
    History.clear()
  }
})

it('can start on a specific node and switch nodes with the keyboard', () => {
  const first = new Entity('preview', [], () => 17)
  const second = new Entity('details', [first], () => 42)
  second.mount()
  const view = render(<StateGraph initialNode="preview" />)
  try {
    expect(view.container.querySelector('pre')?.textContent).toBe('17')
    const node = screen.getByRole('button', { name: 'details' })
    fireEvent.keyDown(node, { key: 'Enter' })
    expect(node.getAttribute('aria-pressed')).toBe('true')
    expect(view.container.querySelector('pre')?.textContent).toBe('42')
  } finally {
    view.unmount()
    second.unmount()
    History.clear()
  }
})
