<script>
  import { toStore } from '@daags/svelte'
  import { displayCart } from './presentation'
  import coffee from '../coffee.svg'

  let { view, adjust } = $props()
  const cart = $derived(toStore(view, displayCart))
</script>

<div class="product">
  <img class="art" src={coffee} width="96" height="96" alt="" />
  <div>
    <h3>Highland Roast</h3>
    <p>Whole bean · 250 g</p>
    <span>$18.00 / bag</span>
  </div>
</div>
<div class="quantity">
  <span>Quantity</span>
  <div class="stepper">
    <button
      type="button"
      aria-label="Remove a bag"
      data-remove
      disabled={$cart.atMin}
      onclick={() => adjust(-1)}
    >
      −
    </button>
    <output aria-label="Bags" data-quantity>{$cart.count}</output>
    <button
      type="button"
      aria-label="Add a bag"
      data-add
      disabled={$cart.atMax}
      onclick={() => adjust(1)}
    >
      +
    </button>
  </div>
</div>
<dl class="receipt">
  <div>
    <dt>Subtotal</dt>
    <dd data-subtotal>{$cart.subtotal}</dd>
  </div>
  <div>
    <dt>Shipping</dt>
    <dd data-shipping>{$cart.shipping}</dd>
  </div>
  <div>
    <dt>Total</dt>
    <dd data-total>{$cart.total}</dd>
  </div>
</dl>
