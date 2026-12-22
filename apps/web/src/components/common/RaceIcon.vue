<script setup lang="ts">
const paths = {
  up: 'M12 20V4M5 11l7-7 7 7',
  down: 'M12 4v16M5 13l7 7 7-7',
  left: 'M20 12H4M11 5l-7 7 7 7',
  right: 'M4 12h16M13 5l7 7-7 7',
  diagonal: 'M5 19 19 5M6 5h13v13',
  enter: 'M20 5v10H4m5-5-5 5 5 5',
  check: 'm4 12 5 5L20 6',
  close: 'M6 6l12 12M18 6 6 18',
  partial: 'M3 10Q7 6 12 10T21 10M3 16Q7 12 12 16T21 16',
  unknown: 'M7 8a5 5 0 1 1 8 4c-2 1-3 2-3 4m0 4v.1',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  spark: 'M12 2Q13 11 22 12 13 13 12 22 11 13 2 12 11 11 12 2Z',
}
defineProps<{ name: keyof typeof paths }>()
</script>
<template>
  <svg
    class="race-icon"
    :data-icon="name"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="paths[name]" />
  </svg>
</template>
<style scoped>
.race-icon {
  display: inline-block;
  width: 1.1em;
  height: 1.1em;
  vertical-align: -0.17em;
  flex: none;
}
</style>
