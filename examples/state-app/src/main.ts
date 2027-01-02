import '@fontsource-variable/dm-sans'
import { bindCart } from './presentation'
import { timeline } from './timeline'

const cart = bindCart()
const url = new URL(location.href)
const renderer = {
  html: () => import('./dom'),
  vue: () => import('./vue'),
  svelte: () => import('./svelte')
}
type Mode = keyof typeof renderer
const ids = Object.keys(renderer) as Mode[]
const mounted = new Map<Mode, () => void>()
const element = (id: string) => document.getElementById(id)!
const graphButton = document.querySelector<HTMLButtonElement>('#toggle-graph')!
let renderToken = 0
let closeGraph: (() => void) | undefined

function message(error: unknown) {
  element('error').hidden = !error
  element('error').textContent =
    error instanceof Error ? error.message : String(error ?? '')
}

function liveStats() {
  const { quantity, requests } = cart.live()
  element('live-count').textContent =
    quantity + (quantity === 1 ? ' bag' : ' bags')
  element('quote-count').textContent =
    requests + (requests === 1 ? ' quote' : ' quotes')
}

// Record before activation and keep one reader while swapping renderers.
const replay = timeline(cart.view, liveStats)
const stop = cart.view.subscribe(({ frame }) => {
  document.body.classList.toggle('replaying', !!frame)
  for (const el of document.querySelectorAll('.badge')) {
    el.textContent = frame ? 'Replay' : 'Live'
  }
  element('mode').textContent = frame
    ? 'Read-only replay selected'
    : 'Following live state'
  liveStats()
})

const tabs = document.querySelectorAll<HTMLButtonElement>('[data-mode]')
async function show(mode?: string | null) {
  const selected = ids.find((id) => id === mode)
  const wanted = selected ? [selected] : ids
  const token = ++renderToken
  const adapters = await Promise.all(wanted.map((id) => renderer[id]()))
  if (token !== renderToken) {
    return
  }
  for (const [id, off] of mounted) {
    if (!wanted.includes(id)) {
      off()
      mounted.delete(id)
      element(id).hidden = true
    }
  }
  wanted.forEach((id, i) => {
    if (!mounted.has(id)) {
      const el = element(id)
      const target = el.querySelector<HTMLElement>('.surface')!
      mounted.set(
        id,
        adapters[i].attach(target, { view: cart.view, adjust: cart.adjust })
      )
      el.hidden = false
    }
  })
  element('cards').classList.toggle('single', !!selected)
  element('title').textContent = selected
    ? 'One cart, one view'
    : 'One cart, three views'
  element('lead').textContent = selected
    ? 'DAAGS owns the cart. Switch views to keep the same quantity and history.'
    : 'DAAGS owns the cart. Change the quantity in any view to update all three.'
  for (const tab of tabs) {
    tab.setAttribute(
      'aria-pressed',
      String(tab.dataset.mode === (selected ?? 'all'))
    )
  }
  if (selected) {
    url.searchParams.set('view', selected)
  } else {
    url.searchParams.delete('view')
  }
  history.replaceState(null, '', url)
  message(null)
}

function setGraphOpen(open: boolean) {
  document.body.classList.toggle('graph-open', open)
  element('inspector').hidden = !open
  element('history').hidden = open
  document.querySelector<HTMLElement>('.graph-help')!.hidden = !open
  graphButton.setAttribute('aria-expanded', String(open))
  graphButton.querySelector('span')!.textContent = open
    ? 'Close graph'
    : 'Open graph'
}

async function graph() {
  if (graphButton.disabled) {
    return
  }
  if (closeGraph) {
    closeGraph()
    closeGraph = undefined
    setGraphOpen(false)
    replay.live()
    graphButton.focus({ preventScroll: true })
    return
  }
  graphButton.disabled = true
  try {
    const { attach } = await import('./inspector')
    replay.live()
    setGraphOpen(true)
    closeGraph = attach(element('graph'), cart.view.select)
    element('close-graph').focus({ preventScroll: true })
    message(null)
  } catch (error) {
    setGraphOpen(false)
    message(error)
  } finally {
    graphButton.disabled = false
  }
}

for (const tab of tabs) {
  tab.onclick = () => show(tab.dataset.mode).catch(message)
}
element('push').onclick = cart.push
graphButton.onclick = graph
element('close-graph').onclick = graph
element('view-model').onclick = () =>
  import('./code').then((module) => module.showCode()).catch(message)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && closeGraph) {
    void graph()
  }
})
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    renderToken++
    closeGraph?.()
    replay.dispose()
    for (const unmount of mounted.values()) {
      unmount()
    }
    stop()
  }
})
show(url.searchParams.get('view')).catch(message)
