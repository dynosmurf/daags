// Run against the current build or pass a previous ES module on the command line.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const filename = process.argv[2] ?? 'packages/core/dist/daags-core.es.js'
const { Entity, History, State, readSnapshot } = await import(
  pathToFileURL(resolve(filename))
)
const inputs = Array.from({ length: 1000 }, (_, i) => new State('q' + i, 1))
let changes = 0
const rows = inputs.map((input, i) => {
  const row = new Entity('line' + i, [input], ([q]) => q.getState() * (i + 1))
  return row.subscribe(() => changes++)
})

function measure(mode) {
  let cursor = 0
  const stop =
    mode === 'live'
      ? undefined
      : History.subscribe(() => {
          if (mode === 'inspect every frame') {
            const event = History.events.at(-1)
            assert.ok(Object.hasOwn(event.snapshot, event.entity.key))
          }
        })
  const samples = []
  const edits = 256
  for (let batch = 0; batch < 30; batch++) {
    const before = changes
    const start = performance.now()
    for (let n = 0; n < edits; n++) {
      cursor = (cursor + 37) % inputs.length
      const input = inputs[cursor]
      input.update((value) => value + 1)
      if (mode === 'read one node') {
        assert.equal(
          readSnapshot(input, History.events.at(-1)).value,
          input.get()
        )
      }
    }
    const elapsed = performance.now() - start
    assert.equal(changes - before, edits)
    if (batch >= 5) samples.push((elapsed * 1000) / edits)
  }
  stop?.()
  if (mode !== 'live') {
    assert.equal(
      Object.keys(History.events.at(-1).snapshot).length,
      inputs.length * 2
    )
  }
  History.clear()
  samples.sort((a, b) => a - b)
  return { mode, 'median µs/edit': +samples[12].toFixed(2) }
}

console.table(
  ['live', 'record', 'read one node', 'inspect every frame'].map(measure)
)
rows.forEach((stop) => stop())
