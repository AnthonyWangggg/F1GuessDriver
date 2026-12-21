<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { saved } from '@f1/shared'
import { request } from '../services/api'
const props = defineProps<{
  awards: { id: string; name: string; ap: number }[]
  drivers: { id: string; name: string }[]
}>()
const toast = ref<HTMLElement>()
const index = ref(0)
const award = computed(() => props.awards[index.value])
const visible = computed(() => index.value < props.awards.length + Number(props.drivers.length > 0))
let timeout: ReturnType<typeof setTimeout>
function show() {
  if (!visible.value) return
  toast.value?.showPopover?.()
  timeout = setTimeout(() => index.value++, 4800)
  // Only acknowledge the visible notice. Navigation must leave queued badges unread.
  void request('/v3/me/achievement-notices/ack', saved, {
    method: 'POST',
    body: JSON.stringify({
      badges: award.value ? [award.value.id] : [],
      drivers: award.value ? [] : props.drivers.map((d) => d.id),
    }),
  }).catch(() => {
    /* Unconfirmed notices are retried on the next sync. */
  })
}
onMounted(show)
watch(index, show, { flush: 'post' })
onBeforeUnmount(() => clearTimeout(timeout))
</script>
<template>
  <Teleport to="body">
    <aside
      v-if="visible"
      :key="index"
      ref="toast"
      class="award-toast"
      popover="manual"
      role="status"
      aria-live="polite"
    >
      <img :src="'/badges/' + (award?.id ?? 'H01') + '.svg'" alt="" />
      <div>
        <template v-if="award">
          <small>成就解锁 · +{{ award.ap }} AP</small>
          <strong>{{ award.name }}</strong>
        </template>
        <span v-else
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
