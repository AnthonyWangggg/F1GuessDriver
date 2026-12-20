<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { saved } from '@f1/shared'
import { request } from '../services/api'
const props = defineProps<{
  awards: { id: string; name: string; ap: number }[]
  drivers: { id: string; name: string }[]
}>()
const toast = ref<HTMLElement>()
const visible = ref(true)
let timeout: ReturnType<typeof setTimeout>
onMounted(() => {
  // Native top layer keeps the notification above an open result dialog.
  toast.value?.showPopover?.()
  timeout = setTimeout(() => {
    visible.value = false
  }, 4800)
  void request('/v3/me/achievement-notices/ack', saved, {
    method: 'POST',
    body: JSON.stringify({
      badges: props.awards.map((a) => a.id),
      drivers: props.drivers.map((d) => d.id),
    }),
  }).catch(() => {
    /* Unconfirmed notices are retried on the next sync. */
  })
})
onBeforeUnmount(() => clearTimeout(timeout))
</script>
<template>
  <Teleport to="body">
    <aside
      v-if="visible"
      ref="toast"
      class="award-toast"
      popover="manual"
      role="status"
      aria-live="polite"
    >
      <img :src="'/badges/' + (awards[0]?.id ?? 'H01') + '.svg'" alt="" />
      <div>
        <template v-if="awards.length">
          <small>成就解锁 · +{{ awards.reduce((n, a) => n + a.ap, 0) }} AP</small>
          <strong>{{
            awards.length > 3
              ? awards[0]?.name + ' 等 ' + awards.length + ' 枚徽章'
              : awards.map((a) => a.name).join('、')
          }}</strong>
        </template>
        <span v-if="drivers.length"
          >新收录 ·
          {{
            drivers.length > 2 ? drivers.length + ' 位车手' : drivers.map((d) => d.name).join('、')
          }}</span
        >
      </div>
    </aside>
  </Teleport>
</template>
<style scoped>
.award-toast {
  position: fixed;
  inset: auto max(16px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) auto;
  margin: 0;
  width: min(348px, calc(100vw - 32px));
  background: var(--surface);
  border: var(--stroke-strong);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
  color: var(--ink);
  padding: 14px;
  z-index: 1000;
  pointer-events: none;
  animation: notify 4.8s ease both;
}
.award-toast:popover-open {
  display: flex;
  align-items: center;
  gap: 14px;
}
img {
  width: 62px;
}
div {
  display: grid;
  gap: 4px;
  overflow-wrap: anywhere;
}
small {
  font-weight: 900;
  color: var(--green-ink);
}
strong {
  font-size: 16px;
}
span {
  font-size: 14px;
}
@keyframes notify {
  0%,
  100% {
    opacity: 0;
    transform: translateY(12px);
  }
  6%,
  92% {
    opacity: 1;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .award-toast {
    animation: none;
  }
}
</style>
