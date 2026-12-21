<script setup lang="ts">
import { computed, provide, ref } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import UpdateNotice from './components/UpdateNotice.vue'
import { useVisualViewport } from './composables/useVisualViewport'
useVisualViewport()

const route = useRoute()
// Change the revision only when publishing new release notes.
const revision = 'achievements-collection-v1'
const key = 'driver-guess:release-notes'
const read = ref(false)
try {
  read.value = localStorage.getItem(key) === revision
} catch {
  /* Keep the acknowledgement in memory when storage is unavailable. */
}
const showNotice = computed(
  () =>
    !read.value &&
    route.matched.length > 0 &&
    route.name !== 'not-found' &&
    !/^\/(quick|daily-v2|bo3)(\/|$)/.test(route.path),
)
provide('releaseNoticeOpen', showNotice)
function dismiss() {
  read.value = true
  try {
    localStorage.setItem(key, revision)
  } catch {
    /* The current tab still remembers this visit. */
  }
}
</script>

<template><RouterView /><UpdateNotice v-if="showNotice" @dismiss="dismiss" /></template>
