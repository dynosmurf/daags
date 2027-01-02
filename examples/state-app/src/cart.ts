import { Entity, History, Mutation, State } from '@daags/core'

export type Quote = (subtotal: number) => Promise<number>

// The whole model runs without a renderer or a second state library.
export function createCart(quote: Quote) {
  const quantity = new State('quantity', 2)
  const subtotal = new Entity(
    'subtotal',
    [quantity],
    ([qty]) => qty.getState()! * 18
  )
  const shipping = new Entity('shipping', [subtotal], ([sum]) =>
    quote(sum.getState()!)
  )
  const total = new Entity(
    'total',
    [subtotal, shipping],
    ([sum, fee]) => sum.getState()! + fee.getState()!
  )

  const adjust = new Mutation(
    'adjust',
    [quantity],
    ({ quantity }, delta: number) => {
      quantity.update((count) => {
        const next = count + delta
        return Number.isInteger(next) && next >= 1 && next <= 9 ? next : count
      })
    }
  )

  // Simulate an independent update, such as a change made in another tab.
  function push() {
    History.push('cartSync', [quantity], () => {
      quantity.update((count) => (count === 9 ? 1 : count + 1))
    })
  }

  return { quantity, subtotal, shipping, total, adjust, push }
}
