<script setup lang="ts">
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
    <h3>奖杯室开放，车手图鉴上线</h3>
    <section>
      <img :src="'/badges/C01.png'" width="68" height="76" alt="" />
      <div>
        <h4>生涯成就</h4>
        <p>
          挑战 70
          项成就，积累成就点数（AP）。完成首局有效游戏，就能解锁「熄灯起跑」，佩戴「新秀」称号。选出最多
          3 枚徽章，在个人主页和积分榜上展示。
        </p>
      </div>
    </section>
    <section>
      <img :src="'/badges/H01.png'" width="68" height="76" alt="" />
      <div>
        <h4>车手图鉴</h4>
        <p>每猜中一位新车手，图鉴就会收录这位车手。中英文姓名、首秀年份和收录进度，随时可查。</p>
      </div>
    </section>
    <template #actions>
      <button type="button" class="button secondary" @click="emit('dismiss')">知道了</button>
      <RouterLink class="button primary" to="/achievements" @click="emit('dismiss')"
        >前往奖杯室</RouterLink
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
section + section {
  margin-top: 12px;
}
img {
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
