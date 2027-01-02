import type { HistoryEvent } from '@daags/core'
import { label, record, type Timeline } from './replay'
import type { Cart } from './presentation'

const button = (id: string) =>
  document.querySelector<HTMLButtonElement>('#' + id)!

function makeFrame(event: HistoryEvent, select: () => void) {
  const { key, status, cause } = label(event)
  const item = document.createElement('button')
  item.type = 'button'
  item.dataset.id = String(event.id)
  item.dataset.origin = cause
  const number = document.createElement('span')
  number.className = 'sr'
  const caption = document.createElement('span')
  caption.textContent = status
  const name = document.createElement('strong')
  name.textContent = key
  item.append(number, caption, ' ', name)
  item.onclick = select
  return item
}

export function timeline(view: Cart['view'], liveStats: () => void) {
  const list = document.querySelector<HTMLElement>('#events')!
  const slider = document.querySelector<HTMLInputElement>('#position')!
  const play = button('play')
  const follow = button('follow')
  const back = button('back')
  const forward = button('forward')
  function reveal() {
    const mark = list.querySelector('[aria-current]')
    if (!mark || !list.clientWidth) {
      return
    }
    const strip = list.getBoundingClientRect()
    const frame = mark.getBoundingClientRect()
    if (frame.left < strip.left || frame.right > strip.right) {
      list.scrollLeft +=
        (frame.left + frame.right - strip.left - strip.right) / 2
    }
  }
  const resize = new ResizeObserver(reveal)
  resize.observe(list)
  window.addEventListener('resize', reveal)

  function paint({ events, index, live, playing }: Timeline) {
    liveStats()
    if (document.querySelector('#history')!.hasAttribute('hidden')) {
      return
    }
    document.querySelector('#step')!.textContent =
      'Frame ' + (index + 1) + ' of ' + events.length
    follow.disabled = live
    follow.textContent = live ? 'Live' : 'Back to live'
    back.disabled = index <= 0
    forward.disabled = index >= events.length - 1
    play.disabled = events.length < 2
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play')
    const atEnd = live || index === events.length - 1
    const start = atEnd ? 'Play the most recent change' : 'Play from this frame'
    play.title = playing ? 'Pause' : start
    document.querySelector('#help')!.textContent = live
      ? 'Press Play to replay the latest change. Select a frame to start there.'
      : 'Read-only replay. Simulate a push to update the live cart while this view stays in the past.'
    slider.max = String(Math.max(1, events.length))
    slider.value = String(Math.max(1, index + 1))
    slider.style.setProperty(
      '--position',
      (100 * Math.max(0, index)) / Math.max(1, events.length - 1) + '%'
    )
    const entry = events[index] && label(events[index])
    slider.setAttribute(
      'aria-valuetext',
      entry ? [index + 1, entry.status, entry.key].join(' ') : 'No frames'
    )
    back.onclick = () => playback.seek(events[index - 1])
    forward.onclick = () => playback.seek(events[index + 1])
    slider.oninput = () => playback.seek(events[slider.valueAsNumber - 1])

    // Retain the same focused button when a push arrives or history expires.
    while (
      list.firstElementChild &&
      list.firstElementChild.getAttribute('data-id') !== String(events[0]?.id)
    ) {
      list.firstElementChild.remove()
    }
    events.forEach((event, n) => {
      if (!list.children[n]) {
        list.append(makeFrame(event, () => playback.seek(event)))
      }
      const number = list.children[n].firstElementChild!
      const prefix = 'Frame ' + (n + 1) + ', '
      if (number.textContent !== prefix) {
        number.textContent = prefix
      }
    })
    list.querySelector('[aria-current]')?.removeAttribute('aria-current')
    list.children[index]?.setAttribute('aria-current', 'step')
    reveal()
  }
  const playback = record(view, paint)
  play.onclick = playback.toggle
  follow.onclick = () => playback.seek()
  return {
    live: () => playback.seek(),
    dispose() {
      playback.dispose()
      resize.disconnect()
      window.removeEventListener('resize', reveal)
    }
  }
}
