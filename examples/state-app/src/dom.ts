import { displayCart, type Props } from './presentation'

export function attach(target: HTMLElement, { view, adjust }: Props) {
  const template = document.querySelector<HTMLTemplateElement>('#html-cart')!
  target.replaceChildren(template.content.cloneNode(true))
  const field = (name: string) =>
    target.querySelector<HTMLElement>('[data-' + name + ']')!
  const remove = field('remove') as HTMLButtonElement
  const add = field('add') as HTMLButtonElement
  remove.onclick = () => adjust(-1)
  add.onclick = () => adjust(1)

  const stop = view.subscribe((snapshot) => {
    const line = displayCart(snapshot)
    field('quantity').textContent = String(line.count)
    field('subtotal').textContent = line.subtotal
    field('shipping').textContent = line.shipping
    field('total').textContent = line.total
    remove.disabled = line.atMin
    add.disabled = line.atMax
  })
  return () => {
    stop()
    target.replaceChildren()
  }
}
