// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Entity, History } from '@daags/core'
import { useEntity } from '@daags/hooks'
import { WithVisualization } from '../src'

it('records the initial mount and keeps a selected frame until it expires', () => {
  let value = 1
  const counter = new Entity('counter', [], () => value)
  function Counter() {
    return <output>{useEntity(counter)}</output>
  }
  History.limit = 3
  const view = render(<WithVisualization mainContent={<Counter />} />)
  try {
    fireEvent.click(screen.getByText('counter'))
    const initial = screen.getByText('change counter')
    fireEvent.click(initial)
    act(() => {
      value++
      counter.refresh()
    })
    expect(view.container.querySelector('output')?.textContent).toBe('2')
    expect(view.container.querySelector('pre')?.textContent).toBe('1')
    fireEvent.click(screen.getByText('follow latest'))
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
