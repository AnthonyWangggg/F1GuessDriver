<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ label: string }>()
const parts = computed(() => props.label.match(/^(.+)（(.+)）$/))
</script>
<template>
  <span class="team-name" :title="label"
    ><strong>{{ parts?.[1] ?? label }}</strong
    ><small v-if="parts">{{ parts[2] }}</small></span
  >
</template>
<style scoped>
.team-name {
  display: grid;
  gap: 2px;
  overflow-wrap: anywhere;
  line-height: 1.4;
  color: var(--ink);
}
.team-name small {
  color: var(--muted-ink);
  font-size: 12px;
  font-weight: 500;
}
</style>
