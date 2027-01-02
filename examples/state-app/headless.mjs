import assert from 'node:assert/strict'
import { createCart } from './src/cart.ts'

const { quantity, shipping, total, adjust, push } = createCart(
  async (subtotal) => (subtotal >= 54 ? 0 : 5)
)

async function check(label, expected) {
  await shipping.pendingPromise
  assert.equal(total.getSnapshot().status, 'idle')
  assert.equal(total.getState(), expected)
  console.log(label, quantity.getState(), 'bags · $' + total.getState())
}

total.mount()
try {
  await check('Initial cart  ', 41)
  adjust.getFn()(1)
  await check('After adding  ', 54)
  push()
  await check('Incoming push ', 72)
} finally {
  total.unmount()
}

assert.equal(quantity.isMounted(), false)
assert.equal(quantity.get(), 4)
total.mount()
try {
  await check('Reopened cart ', 72)
} finally {
  total.unmount()
}
