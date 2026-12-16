<script setup lang="ts">
defineProps<{ date?: string | undefined }>()
</script>
<template>
  <footer class="app-footer shell">
    <span
      >DRIVER GUESS
      <a class="muted source-link" href="/sources.html">/ 独立车迷项目</a>
      <small class="independent-notice"
        >本站为独立、非官方、非商业车迷项目，与 Formula 1 公司无关联或背书。F1、FORMULA ONE、FORMULA
        1 等相关标记属于 Formula One Licensing B.V.；其他商标属于各自权利人。</small
      ></span
    ><span
      >历史属于每一位起步车手。<template v-if="date"> · 数据截止 {{ date }}</template>
      <a
        class="muted source-link icp-link"
        href="https://beian.miit.gov.cn/"
        target="_blank"
        rel="noopener noreferrer"
        >陕ICP备2026028868号-1</a
      >
      <a
        class="bilibili-link"
        href="https://space.bilibili.com/8514528"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="千早爱爱元的 B 站主页（新标签页打开）"
      >
        <svg
          aria-hidden="true"
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <path d="m7 3 3 3m7-3-3 3" />
          <rect x="2" y="6" width="20" height="15" rx="4" />
          <path d="M8 12v3m8-3v3" />
        </svg>
        千早爱爱元
      </a>
    </span>
  </footer>
</template>

<style scoped>
.independent-notice {
  display: block;
  margin-top: 4px;
  font-weight: 400;
  letter-spacing: 0;
  max-width: 36rem;
}
.icp-link {
  display: block;
  margin-top: 4px;
}
.source-link {
  text-decoration: none;
}
.bilibili-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  margin-top: 4px;
  color: var(--f1-black);
  font-size: 14px;
  font-weight: 700;
}
.bilibili-link svg {
  color: #00aeec;
}
.bilibili-link:hover,
.bilibili-link:focus-visible {
  color: #006a91;
}
</style>
