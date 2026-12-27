<script setup lang="ts">
import ModeGlyph from './common/ModeGlyph.vue'
import RaceDialog from './common/RaceDialog.vue'
const emit = defineEmits<{ dismiss: [] }>()
</script>
<template>
  <RaceDialog
    open
    announcement
    title="更新公告"
    close-label="关闭更新公告"
    @dismiss="emit('dismiss')"
  >
    <h3>自定义游戏上线，邀请好友来对决</h3>
    <section>
      <ModeGlyph mode="rooms" />
      <div>
        <h4>双人约战，支持观战</h4>
        <p>
          公平对战时，双方看到相同的筛选条件。也可以用自选题库挑选车手，保存为个人模板。设好赛制、时限和猜测次数，分享房间码或链接即可邀请好友。每局先猜中者获胜，猜中可收录车手，不计积分与成就。
        </p>
      </div>
    </section>
    <template #actions>
      <button type="button" class="button secondary" @click="emit('dismiss')">知道了</button>
      <RouterLink class="button primary" to="/rooms" @click="emit('dismiss')"
        >进入游戏大厅</RouterLink
      >
    </template>
  </RaceDialog>
</template>
<style scoped>
h3 {
  margin: 0 0 16px;
  font-size: clamp(18px, 4vw, 23px);
}
section {
  display: grid;
  grid-template-columns: clamp(42px, 12vw, 68px) 1fr;
  gap: 14px;
  padding: 16px;
  border: var(--stroke-control);
  border-radius: var(--radius-card);
  background: var(--surface-muted);
  align-items: center;
}
svg {
  width: 100%;
  max-width: 56px;
  justify-self: center;
  height: auto;
}
h4 {
  font-weight: 800;
  font-size: 17px;
  margin: 0;
}
p {
  color: var(--muted-ink);
  font-size: 14px;
  line-height: 1.75;
  margin: 4px 0 0;
}
@media (max-width: 480px) {
  section {
    gap: 10px;
    padding: 12px;
  }
}
</style>
