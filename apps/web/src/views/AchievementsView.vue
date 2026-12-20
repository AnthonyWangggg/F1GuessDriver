<script setup lang="ts">
import AppHeader from '../components/layout/AppHeader.vue'
import AppFooter from '../components/layout/AppFooter.vue'
import AwardPanel from '../components/AwardPanel.vue'
</script>
<template>
  <AppHeader />
  <main class="shell points-page" id="main-content">
    <RouterLink class="button secondary back-link" to="/profile">← 返回我的主页</RouterLink>
    <h1>奖杯室</h1>
    <AwardPanel mode="full" />
  </main>
  <AppFooter />
</template>
