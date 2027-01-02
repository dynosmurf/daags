// Vite includes the source files only in this on-demand dialog.
import cart from './cart.ts?raw'
import state from '../../../packages/core/src/writable.ts?raw'
import dom from './dom.ts?raw'
import vue from './Cart.vue?raw'
import svelte from './Cart.svelte?raw'

const files: Record<string, [string, string, string]> = {
  cart: [
    'cart.ts',
    'Quantity is writable. DAAGS derives the subtotal, waits for a shipping quote, and computes the total.',
    cart
  ],
  state: [
    '@daags/core · writable.ts',
    'State retains its input when the last reader leaves. Writes refresh the active graph.',
    state
  ],
  dom: [
    'dom.ts',
    'A subscription updates the DOM. Buttons call the same adjustment as the other views.',
    dom
  ],
  vue: [
    'Cart.vue',
    'useView follows the DAAGS snapshot in a shallow ref and unsubscribes when the Vue scope ends.',
    vue
  ],
  svelte: [
    'Cart.svelte',
    'toStore exposes a read-only Svelte store. Svelte subscribes and cleans up automatically.',
    svelte
  ]
}

export function showCode() {
  const dialog = document.querySelector<HTMLDialogElement>('#code')!
  const buttons = dialog.querySelectorAll<HTMLButtonElement>('[data-file]')
  function select(name: string) {
    const [filename, summary, source] = files[name]
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.file === name))
    }
    dialog.querySelector('#code-summary')!.textContent = summary
    dialog.querySelector('#filename')!.textContent = filename
    dialog.querySelector('#snippet')!.textContent = source.trim()
    dialog.querySelector('pre')!.scrollTo(0, 0)
  }
  for (const button of buttons) {
    button.onclick = () => select(button.dataset.file!)
  }
  dialog.querySelector<HTMLButtonElement>('#dismiss-code')!.onclick = () =>
    dialog.close()
  // Safari does not focus a button on click. Give the dialog a return target.
  document.getElementById('view-model')!.focus({ preventScroll: true })
  dialog.showModal()
  select('cart')
}
