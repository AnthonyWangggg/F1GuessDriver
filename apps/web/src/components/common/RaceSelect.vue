<script setup lang="ts" generic="T extends string | number">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import RaceIcon from './RaceIcon.vue'

const props = defineProps<{
  label: string
  options: readonly { value: T; label: string; aliases?: readonly string[] }[]
  search?: string
}>()
const model = defineModel<T>()
const selections = defineModel<T[]>('selections')
function isSelected(value: T) {
  return selections.value?.includes(value) ?? value === model.value
}
const emit = defineEmits<{ change: [] }>()
const id = useId()
const root = ref<HTMLElement>()
const trigger = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const open = ref(false)
const active = ref(0)
const query = ref('')
const normalize = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\p{M}\s._-]/gu, '')
const title = computed(() =>
  selections.value
    ? selections.value.length
      ? props.label + ' · 已选 ' + selections.value.length
      : props.label + '（多选）'
    : props.options.find((o) => o.value === model.value)?.label,
)
const filtered = computed(() => {
  const term = normalize(query.value)
  return term
    ? props.options.filter((o) =>
        [o.label, ...(o.aliases ?? [])].some((s) => normalize(s).includes(term)),
      )
    : props.options
})
const current = computed(() =>
  open.value && filtered.value[active.value] ? id + '-' + active.value : undefined,
)
function highlight(index: number) {
  active.value = Math.max(0, Math.min(index, filtered.value.length - 1))
  void nextTick(() => list.value?.children[active.value]?.scrollIntoView?.({ block: 'nearest' }))
}
function close() {
  open.value = false
  query.value = ''
}
function toggle() {
  if (open.value) return close()
  open.value = true
  highlight(props.options.findIndex((o) => o.value === model.value))
  void nextTick(() => input.value?.focus())
}
function choose(index: number, pointer = false) {
  const option = filtered.value[index]
  if (!option) return
  if (selections.value) {
    const value = option.value
    selections.value = isSelected(value)
      ? selections.value.filter((v) => v !== value)
      : [...selections.value, value]
    active.value = index
    return
  }
  close()
  trigger.value?.focus({ preventScroll: true })
  if (pointer) trigger.value?.blur()
  if (model.value !== option.value) {
    model.value = option.value
    emit('change')
  }
}
function key(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!open.value) toggle()
    else highlight(active.value + (e.key === 'ArrowDown' ? 1 : -1))
  } else if (open.value && e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
    trigger.value?.focus()
  } else if (open.value && (e.key === 'Enter' || (!props.search && e.key === ' '))) {
    e.preventDefault()
    choose(active.value)
  } else if (open.value && !props.search && ['Home', 'End'].includes(e.key)) {
    e.preventDefault()
    highlight(e.key === 'Home' ? 0 : filtered.value.length - 1)
  }
}
function outside(e: Event) {
  if (open.value && !root.value?.contains(e.target as Node)) close()
}
onMounted(() => {
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('focusin', outside, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('focusin', outside, true)
})
</script>
<template>
  <div ref="root" class="race-select" @keydown="key">
    <button
      ref="trigger"
      type="button"
      class="picker"
      role="combobox"
      :aria-label="label"
      :aria-expanded="open"
      :aria-controls="open ? id : undefined"
      :aria-activedescendant="search ? undefined : current"
      @click="toggle"
    >
      <span>{{ title }}</span
      ><svg viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="m3 6 5 5 5-5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
    <div v-if="open" class="menu">
      <input
        v-if="search"
        ref="input"
        v-model="query"
        :placeholder="search"
        :aria-label="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="true"
        :aria-controls="id"
        :aria-activedescendant="current"
        autocomplete="off"
        @input="highlight(0)"
      />
      <div
        :id="id"
        ref="list"
        role="listbox"
        :aria-multiselectable="selections ? true : undefined"
        :aria-label="label"
      >
        <div
          v-for="(option, i) in filtered"
          :id="id + '-' + i"
          :key="option.value"
          role="option"
          :class="{ active: active === i }"
          :aria-selected="isSelected(option.value)"
          @mousedown.prevent
          @click="choose(i, true)"
        >
          {{ option.label }}<RaceIcon v-if="isSelected(option.value)" name="check" />
        </div>
      </div>
      <p v-if="!filtered.length" role="status">无匹配结果</p>
    </div>
  </div>
</template>
<style scoped>
.race-select {
  --focus-ring: 0 0 0 3px color-mix(in srgb, var(--red-ink) 12%, transparent);
  position: relative;
  min-width: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}
.race-select .picker,
.menu input {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 9px 12px;
  background: var(--surface-muted);
  color: var(--ink);
  border: var(--stroke-control);
  border-radius: var(--radius-control);
  font: inherit;
}
.picker span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.race-select svg {
  flex: none;
  width: 16px;
  height: 16px;
}
.picker[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.race-select .picker:focus,
.race-select .menu input:focus {
  outline: none;
}
.race-select .picker:focus-visible,
.race-select .picker[aria-expanded='true'],
.menu input:focus {
  border-color: var(--red-ink);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--red-ink) 12%, transparent);
}
.menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 12;
  width: max(100%, 10rem);
  max-width: 80vw;
  background: var(--surface);
  border: var(--stroke-control);
  box-shadow: 0 10px 30px #07122626;
  border-radius: 17px;
  padding: 6px;
}
.menu input {
  font-size: 16px;
  margin-bottom: 6px;
}
[role='listbox'] {
  max-height: min(32dvh, 260px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
[role='option'] + [role='option'] {
  margin-top: 5px;
}
[role='option'],
.menu p {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 10px;
  min-height: 40px;
  line-height: 1.45;
  border-radius: 11px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
[role='option'].active,
[role='option']:hover {
  background: var(--surface-muted);
}
[aria-selected='true'] {
  color: var(--red-ink);
}
:global(.fields .race-select .menu) {
  width: max(100%, min(240px, 75vw));
}
:global(.fields > :nth-child(2) .menu),
:global(.points-heading .race-select .menu),
:global(.activity-heading .race-select .menu) {
  left: auto;
  right: 0;
}
</style>
