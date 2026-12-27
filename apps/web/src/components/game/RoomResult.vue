<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { answerProfileSchema, type RoomView, type AnswerProfile } from '@f1/shared'
import RaceDialog from '../common/RaceDialog.vue'
import AnswerProfileCard from './AnswerProfile.vue'
import { request } from '../../services/api'
import { driverName, englishName } from '../../services/display'
const props = defineProps<{ room: RoomView; countdown: number; busy: boolean }>()
defineEmits<{ dismiss: []; reset: []; leave: []; finish: [] }>()
const final = computed(() => props.room.phase === 'finished')
const score = computed(() =>
  props.room.role === 'guest' ? [...props.room.wins].reverse() : props.room.wins,
)
const title = computed(() => {
  const r = props.room
  if (!final.value) return '第 ' + r.number + ' 局结果'
  if (r.role === 'watch') return '本场结束'
  const [a, b] = score.value
  return a === b ? '本场平局' : a! > b! ? '本场获胜' : '本场落败'
})
const profile = ref<AnswerProfile | null>(null),
  loading = ref(false),
  error = ref('')
async function load() {
  const { code, round } = props.room
  loading.value = true
  error.value = ''
  try {
    profile.value = await request(
      '/v3/rooms/profile?' + new URLSearchParams({ code, round }),
      answerProfileSchema,
    )
  } catch {
    error.value = '未能加载车手资料。'
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  if (props.room.answer) void load()
})
</script>
<template>
  <RaceDialog open :title="title" @dismiss="$emit('dismiss')">
    <div v-if="final" class="series-summary" aria-label="本场结算">
      <div>
        最终比分 <strong class="race-number">{{ score.join(' : ') }}</strong>
      </div>
      <div class="series-points">不计积分</div>
    </div>
    <p v-else class="race-number">当前比分 {{ score.join(' : ') }}</p>
    <p>{{ room.message }}</p>
    <p v-if="!final">{{ countdown ? countdown + ' 秒后进入下一局' : '等待双方恢复连接' }}</p>
    <p v-if="room.answer && !profile">
      本局答案 · {{ englishName(room.answer) }} {{ driverName(room.answer) }}
    </p>
    <AnswerProfileCard
      v-if="room.answer"
      :profile="profile"
      :loading="loading"
      :error="error"
      @retry="load"
    />
    <template v-if="final || (!room.rules.bestOf && room.role === 'host')" #actions>
      <button
        v-if="room.role === 'host'"
        class="button secondary"
        :disabled="busy"
        @click="final ? $emit('reset') : $emit('finish')"
      >
        {{ final ? '再来一场' : '结束整场' }}
      </button>
      <button v-if="final" class="button primary" :disabled="busy" @click="$emit('leave')">
        返回大厅
      </button>
    </template>
  </RaceDialog>
</template>
