import { createView, type EntitySnapshot, type ViewSnapshot } from '@daags/core'
import { createCart, type Quote } from './cart'

const rate: Quote = (subtotal) =>
  new Promise((resolve) =>
    setTimeout(() => resolve(subtotal >= 54 ? 0 : 5), 720)
  )

export function bindCart(quote: Quote = rate) {
  let requests = 0
  const { adjust, push, ...nodes } = createCart((subtotal) => {
    requests++
    return quote(subtotal)
  })
  const view = createView(nodes, 'Cart')
  return {
    view,
    adjust: (delta: number) => view.run(adjust, delta),
    push,
    live: () => ({ quantity: nodes.quantity.get(), requests })
  }
}

type CartNodes = Omit<ReturnType<typeof createCart>, 'push' | 'adjust'>
export type Cart = ReturnType<typeof bindCart>
export type Props = Pick<Cart, 'view' | 'adjust'>

function amount(node: EntitySnapshot<number>, fee = false) {
  if (node.status === 'error') {
    return 'Unavailable'
  }
  if (node.status === 'pending') {
    return 'Calculating…'
  }
  if (node.value === null) {
    return '—'
  }
  return fee && node.value === 0 ? 'Free' : '$' + node.value.toFixed(2)
}

export function displayCart({ nodes, frame }: ViewSnapshot<CartNodes>) {
  const { quantity, subtotal, shipping, total } = nodes
  const count = quantity.value
  return {
    count: count ?? '—',
    subtotal: amount(subtotal),
    shipping: amount(shipping, true),
    total: amount(total),
    atMin: !!frame || count === null || count <= 1,
    atMax: !!frame || count === null || count >= 9
  }
}
