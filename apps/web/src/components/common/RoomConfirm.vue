<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import ConfirmGameDialog from '../game/ConfirmGameDialog.vue'
const prompt = ref<{ title: string; description: string; confirm: string; cancel: string }>()
let resolve: ((yes: boolean) => void) | undefined
function answer(yes = false) {
  prompt.value = undefined
  resolve?.(yes)
  resolve = undefined
}
function ask(title: string, description: string, confirm: string, cancel = '取消') {
  if (resolve) return Promise.resolve(false)
  prompt.value = { title, description, confirm, cancel }
  return new Promise<boolean>((done) => {
    resolve = done
  })
}
onBeforeUnmount(() => answer())
defineExpose({ ask, answer })
</script>
<template>
  <ConfirmGameDialog
    v-if="prompt"
    open
    :busy="false"
    :title="prompt.title"
    :description="prompt.description"
    :confirm-label="prompt.confirm"
    :cancel-label="prompt.cancel"
    @update:open="answer()"
    @confirm="answer(true)"
  />
</template>
