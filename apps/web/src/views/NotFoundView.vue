<script setup lang="ts">
import { RouterLink } from 'vue-router'
import AppHeader from '../components/layout/AppHeader.vue'
</script>

<template>
  <AppHeader />
  <main id="main-content" class="shell queue-panel">
    <p class="eyebrow">404</p>
    <h1>页面未找到</h1>
    <RouterLink class="button primary" to="/">返回首页</RouterLink>
  </main>
</template>
