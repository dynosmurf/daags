import { Entity, State, Mutation, History, createView } from '@daags/core'

const bags = new State('bags', 2)
const cost = new Entity('cost', [bags], ([b]) => b.getState() * 18)
const add = new Mutation('add', [bags], ({ bags }) => {
  bags.update((n) => n + 1)
})

const view = createView({ bags, cost })
const $ = (id) => document.getElementById(id)

// Record before subscribing so the first frame has values.
const stopRecording = History.subscribe(() => {
  if (view.frame && !History.events.includes(view.frame)) {
    view.select(null)
  }
})
const stopReading = view.subscribe(({ nodes, frame }) => {
  $('quantity').value = nodes.bags.value
  $('subtotal').value = '$' + nodes.cost.value
  $('add').disabled = Boolean(frame)
  $('live').disabled = !frame
  $('status').textContent = frame ? 'Replay' : 'Live'
})

$('add').onclick = () => view.run(add)
$('first').onclick = () => {
  // Show the first retained, complete cart.
  const first = History.events.find(
    (e) => e.hasSnapshot && e.type === 'change' && e.entity.key === 'cost'
  )
  view.select(first ?? null)
}
$('live').onclick = () => view.select(null)

window.addEventListener('pagehide', (event) => {
  if (event.persisted) return
  stopRecording()
  stopReading()
})
