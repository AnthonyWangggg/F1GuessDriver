<script setup lang="ts">
import RaceIcon from './RaceIcon.vue'
import { useId } from 'vue'
import type { Difficulty } from '@f1/shared'
import { modeLabels } from '../../services/display'
const props = defineProps<{
  level: Difficulty
  selected: boolean
  disabled: boolean
  available: boolean
  busy: boolean
  state?: string | undefined
  stateTone?: string | undefined
  action: string
  description?: string | undefined
  queued?: number | null | undefined
  limit: string
}>()
defineEmits<{ select: [level: Difficulty]; start: [level: Difficulty] }>()
const id = useId()
</script>
<template>
  <article class="difficulty-card" :class="{ chosen: selected }">
    <span class="difficulty-tier" aria-hidden="true">{{
      level === 'beginner' ? '01' : level === 'normal' ? '02' : '03'
    }}</span>
    <p class="eyebrow">{{ modeLabels[level].english }}</p>
    <label class="difficulty-choice" :for="id"
      ><input
        :id="id"
        type="radio"
        name="mode-difficulty"
        :checked="selected"
        :value="level"
        :disabled="disabled"
        @change="$emit('select', props.level)"
      />{{ modeLabels[level].name }}</label
    >
    <p>{{ description ?? modeLabels[level].description }}</p>
    <dl>
      <div>
        <dt>本局限制</dt>
        <dd>{{ limit }}</dd>
      </div>
      <div v-if="queued !== undefined" class="queue-count">
        <dt>正在匹配</dt>
        <dd>{{ queued === null ? '—' : queued + ' 人' }}</dd>
      </div>
    </dl>
    <span class="status-badge" :data-tone="stateTone ?? (available ? 'success' : 'warning')">{{
      state ?? (available ? '已开放' : '暂未开放')
    }}</span
    ><button
      class="button"
      :class="selected ? 'primary' : 'secondary'"
      :disabled="!available || disabled || busy"
      :aria-label="`进入${modeLabels[level].name}`"
      :aria-busy="busy"
      @click="$emit('start', level)"
    >
      {{ busy && selected ? '正在进入…' : action }} <RaceIcon name="right" />
    </button>
  </article>
</template>
<style scoped>
.queue-count {
  margin-left: auto;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.queue-count dd {
  color: var(--red-ink);
}
</style>
