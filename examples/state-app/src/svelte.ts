import { mount, unmount } from 'svelte'
import Cart from './Cart.svelte'
import type { Props } from './presentation'

export function attach(target: HTMLElement, props: Props) {
  const app = mount(Cart, { target, props })
  return () => unmount(app)
}
