import { createApp } from 'vue'
import Cart from './Cart.vue'
import type { Props } from './presentation'

export function attach(target: HTMLElement, props: Props) {
  const app = createApp(Cart, props)
  app.mount(target)
  return () => app.unmount()
}
