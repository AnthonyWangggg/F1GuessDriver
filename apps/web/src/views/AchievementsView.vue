<script setup lang="ts">
import RaceIcon from '../components/common/RaceIcon.vue'
import AppHeader from '../components/layout/AppHeader.vue'
import AppFooter from '../components/layout/AppFooter.vue'
import AwardPanel from '../components/AwardPanel.vue'
</script>
<template>
  <AppHeader />
  <main class="shell points-page" id="main-content">
    <RouterLink class="button secondary back-link" to="/profile"
      ><RaceIcon name="left" /> 返回我的主页</RouterLink
    >
    <header class="page-heading">
      <div>
        <p class="eyebrow">TROPHY ROOM</p>
        <h1>奖杯室</h1>
      </div>
    </header>
    <AwardPanel mode="full" />
  </main>
  <AppFooter />
</template>
