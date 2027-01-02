<script setup>
import { computed } from 'vue'
import { useView } from '@daags/vue'
import { displayCart } from './presentation'

const { view, adjust } = defineProps(['view', 'adjust'])
const snapshot = useView(view)
const line = computed(() => displayCart(snapshot.value))
</script>

<template>
  <div class="product">
    <img class="art" src="../coffee.svg" width="96" height="96" alt="" />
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
        :disabled="line.atMin"
        @click="adjust(-1)"
      >
        −
      </button>
      <output aria-label="Bags" data-quantity>{{ line.count }}</output>
      <button
        type="button"
        aria-label="Add a bag"
        data-add
        :disabled="line.atMax"
        @click="adjust(1)"
      >
        +
      </button>
    </div>
  </div>
  <dl class="receipt">
    <div>
      <dt>Subtotal</dt>
      <dd data-subtotal>{{ line.subtotal }}</dd>
    </div>
    <div>
      <dt>Shipping</dt>
      <dd data-shipping>{{ line.shipping }}</dd>
    </div>
    <div>
      <dt>Total</dt>
      <dd data-total>{{ line.total }}</dd>
    </div>
  </dl>
</template>
