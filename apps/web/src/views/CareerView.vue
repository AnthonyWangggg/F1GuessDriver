<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import {
  careerLimits,
  type CareerHint,
  type CareerState,
  type Difficulty,
  type PublicDriver,
} from '@f1/shared'
import { modesApi } from '../services/modes'
import { driverName, englishName, modeLabels } from '../services/display'
import AppHeader from '../components/layout/AppHeader.vue'
import AppFooter from '../components/layout/AppFooter.vue'
import DifficultyCard from '../components/common/DifficultyCard.vue'
import RaceIcon from '../components/common/RaceIcon.vue'
import DriverSearch from '../components/game/DriverSearch.vue'
import PathGrid from '../components/game/PathGrid.vue'
import ConfirmGameDialog from '../components/game/ConfirmGameDialog.vue'
import NationalityDisplay from '../components/game/NationalityDisplay.vue'

const descriptions = {
  beginner: '显示年份和各阶段起步次数，现代车手与历史传奇混合出题。',
  normal: '仅显示车队顺序，车手至少有 20 次起步。',
  historical: '从早期锦标赛到现代车手，不提供姓名提示。',
}
const labels: Record<CareerHint['key'], string> = {
  nationality: '国籍',
  titles: '世界冠军',
  wins: '分站冠军',
  initials: '姓名首字母',
  surname: '姓氏拼写',
  decades: '参赛年代',
  titlesWins: '世界冠军 / 胜场',
  letter: '姓氏首字母',
  starts: '生涯起步',
  podiumsWins: '领奖台 / 胜场',
  years: '首次 / 最后起步年份',
}
const route = useRoute(),
  router = useRouter()
const game = ref<CareerState>(),
  selected = ref<PublicDriver | null>(null),
  level = ref<Difficulty>('normal')
const busy = ref(false),
  error = ref(''),
  confirm = ref(false),
  available = ref(false)
const limit = computed(() => careerLimits[game.value?.difficulty ?? level.value])
const playing = computed(() => game.value?.status === 'playing')
const remaining = computed(() => limit.value - (game.value?.guesses.length ?? 0))
const result = computed(() => {
  const g = game.value
  if (!g) return ''
  if (g.status === 'revealed') return '主动揭晓'
  if (g.status === 'lost') return '未猜中'
  return (
    ['杆位', '最快圈', '领奖台', '积分区', '完赛', '完赛'][g.guesses.length - 1] + ' · 猜中了！'
  )
})
let serial = 0
async function task(work: () => Promise<CareerState>, navigate = false) {
  if (busy.value) return
  const token = ++serial
  busy.value = true
  error.value = ''
  try {
    const state = await work()
    if (token !== serial) return
    game.value = state
    selected.value = null
    confirm.value = false
    if (navigate) await router.push('/career/' + state.id)
  } catch (e) {
    if (token === serial) {
      confirm.value = false
      error.value = e instanceof Error ? e.message : '请稍后重试。'
    }
  } finally {
    if (token === serial) busy.value = false
  }
}
function start(d: Difficulty) {
  level.value = d
  void task(() => modesApi.careerStart(d), true)
}
function submit() {
  const g = game.value,
    d = selected.value
  if (g && d && playing.value) void task(() => modesApi.careerGuess(g.id, d.id))
}
function reveal() {
  const g = game.value
  if (g && playing.value) void task(() => modesApi.careerReveal(g.id))
}
function retry() {
  game.value = undefined
  void load()
}
async function load() {
  const id = route.params.id
  if (id && game.value?.id === id) return
  const token = ++serial
  busy.value = false
  error.value = ''
  game.value = undefined
  selected.value = null
  confirm.value = false
  if (typeof id === 'string' && id) {
    await task(() => modesApi.careerGet(id))
    return
  }
  available.value = false
  try {
    const caps = await modesApi.capabilities()
    if (token === serial) {
      available.value = caps.quick
      if (!caps.quick) error.value = '快速游戏暂未开放。'
    }
  } catch {
    if (token === serial) error.value = '无法读取开放状态，请重试。'
  }
}
watch(() => route.params.id, load, { immediate: true })
</script>
<template>
  <AppHeader />
  <main id="main-content" class="shell points-page grid-page">
    <RouterLink class="button secondary back-link" :to="route.params.id ? '/career' : '/'"
      ><RaceIcon name="left" />{{ route.params.id ? '选择难度' : '返回首页' }}</RouterLink
    >
    <header class="page-heading">
      <div>
        <p class="eyebrow">CAREER PATH</p>
        <h1>生涯轨迹</h1>
        <p>
          {{
            game
              ? modeLabels[game.difficulty].name + ' · 按正式起步顺序排列，回归原车队会再次出现。'
              : '从第一站到最后一站，认出这名车手。每猜错一次，自动解锁一条提示。'
          }}
        </p>
      </div>
      <div v-if="game && playing" class="attempts" role="status" aria-atomic="true">
        <span>剩余猜测</span>
        <span class="score"
          ><b>{{ remaining }}</b> / {{ limit }} 次</span
        >
        <div class="segments" aria-hidden="true">
          <i v-for="i in limit" :key="i" :class="{ available: i <= remaining }"></i>
        </div>
      </div>
      <span v-else-if="game" class="status-badge" data-tone="success">已结束</span>
    </header>
    <p v-if="error" role="alert">
      {{ error }}
      <button class="text-link" :disabled="busy" @click="retry">重新加载</button>
    </p>
    <div v-if="!route.params.id" class="difficulty-grid" role="radiogroup" aria-label="游戏难度">
      <DifficultyCard
        v-for="d in ['beginner', 'normal', 'historical'] as const"
        :key="d"
        :level="d"
        :description="descriptions[d]"
        :selected="level === d"
        :disabled="busy"
        :busy="busy"
        :available="available"
        :limit="careerLimits[d] + ' 次 · 不计积分'"
        action="开始游戏"
        @select="level = $event"
        @start="start"
      />
    </div>
    <template v-else-if="game">
      <section v-if="game.answer" class="path-panel finish" aria-live="polite">
        <div>
          <p class="eyebrow">{{ result }} · {{ game.guesses.length }} 次猜测</p>
          <h2>{{ driverName(game.answer) }}</h2>
          <p>{{ englishName(game.answer) }}</p>
        </div>
        <button class="button primary" :disabled="busy" @click="start(game.difficulty)">
          再来一局 <RaceIcon name="right" />
        </button>
      </section>
      <section class="path-panel">
        <div class="path-heading">
          <h2>{{ playing ? '这是谁的生涯？' : '完整生涯' }}</h2>
          <span
            >{{ game.stages.length }} 个阶段
            <a v-if="playing && game.stages.length > 6" class="jump" href="#driver-search-input"
              >跳到猜测 ↓</a
            >
          </span>
        </div>
        <PathGrid :stages="game.stages" />
      </section>
      <section v-if="playing" class="path-panel">
        <div class="path-heading">
          <h2>线索</h2>
          <span class="unlock-count"
            >已解锁 <b>{{ game.hints.length }} / {{ limit - 1 }}</b></span
          >
        </div>
        <ol aria-live="polite" class="clues">
          <li v-for="i in limit - 1" :key="i" :class="{ open: game.hints[i - 1] }">
            <span class="lock" aria-hidden="true">
              <RaceIcon v-if="game.hints[i - 1]" name="check" />
              <svg
                v-else
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              >
                <rect x="5" y="10" width="14" height="11" rx="3" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
              </svg>
            </span>
            <template v-if="game.hints[i - 1]"
              ><small>{{ labels[game.hints[i - 1]!.key] }}</small>
              <NationalityDisplay
                v-if="game.hints[i - 1]!.key === 'nationality'"
                :code="game.hints[i - 1]!.value"
              />
              <strong v-else>{{ game.hints[i - 1]!.value }}</strong></template
            >
            <template v-else
              ><small>线索 0{{ i }}</small
              ><strong>待解锁</strong></template
            >
          </li>
        </ol>
        <div class="path-search">
          <DriverSearch
            :key="game.guesses.length"
            v-model="selected"
            :version="game.datasetVersion"
            :guessed-ids="game.guesses.map((g) => g.driver.id)"
            :disabled="busy"
            @confirm="submit"
          />
          <button class="button primary" :disabled="busy || !selected" @click="submit">
            提交猜测
          </button>
          <button class="button secondary" :disabled="busy" @click="confirm = true">
            揭晓答案
          </button>
        </div>
      </section>
      <section v-if="game.guesses.length" class="path-panel">
        <h2>猜测记录</h2>
        <details v-for="(guess, i) in game.guesses" :key="guess.driver.id">
          <summary>
            {{ i + 1 }} · {{ driverName(guess.driver) }} ·
            {{ guess.driver.id === game.answer?.id ? '猜中' : '未猜中' }}
          </summary>
          <PathGrid v-if="guess.stages.length" :stages="guess.stages" />
          <p v-else>该车手的完整起步顺序暂无法确认。</p>
        </details>
      </section>
      <p class="note">
        图标用于识别车队，可能与当年涂装不同。未收录的车队以缩写展示。<a
          href="/career-marks/SOURCES.txt"
          >图标来源</a
        >
      </p>
    </template>
    <p v-else-if="busy" role="status">正在恢复生涯轨迹…</p>
    <ConfirmGameDialog
      v-model:open="confirm"
      :busy="busy"
      title="揭晓答案？"
      description="揭晓后这局游戏将结束，无法继续猜测。"
      confirm-label="确认揭晓"
      cancel-label="继续猜测"
      @confirm="reveal"
    />
  </main>
  <AppFooter />
</template>
<style scoped>
.attempts {
  flex: 0 0 100%;
  width: 100%;
  min-width: 0;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 24px;
  padding: 16px 24px;
  color: var(--ink);
  background: var(--surface);
  border: var(--stroke-control);
  border-radius: 16px;
  box-shadow: var(--shadow-card);
  font-size: 14px;
  font-weight: 700;
}
.score {
  grid-column: 3;
  grid-row: 1;
  color: var(--muted-ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.score b {
  color: var(--ink);
  font-size: 26px;
  line-height: 1;
  font-style: italic;
  margin-right: 3px;
}
.segments {
  grid-row: 1;
  grid-column: 2;
  display: flex;
  gap: 5px;
  transform: skewX(-18deg);
}
.segments i {
  flex: 1;
  height: 8px;
  background: var(--line);
  border-radius: 2px;
  transition: background-color 0.2s;
}
.segments i.available {
  background: var(--racing-red);
}
.unlock-count {
  display: flex;
  gap: 8px;
  align-items: center;
}
.unlock-count b {
  background: var(--surface-muted);
  color: var(--ink);
  border-radius: 8px;
  padding: 4px 10px;
  font-variant-numeric: tabular-nums;
}
.path-panel {
  background: var(--surface);
  border: var(--stroke-control);
  border-radius: var(--radius-card);
  padding: clamp(16px, 3vw, 30px);
  box-shadow: var(--shadow-card);
  margin: 18px 0;
}
.path-heading,
.finish {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.path-heading {
  margin-bottom: 22px;
}
.path-panel h2 {
  font-size: clamp(19px, 2vw, 25px);
  margin: 0;
}
.path-heading span,
.note,
small {
  color: var(--muted-ink);
  font-size: 13px;
}
.clues {
  list-style: none;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(135px, 100%), 1fr));
  gap: 10px;
  margin: 0 0 22px;
}
.clues li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-content: center;
  gap: 3px 13px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background:
    repeating-linear-gradient(120deg, transparent 0 5px, var(--line) 5px 7px) right -14px top/46px
      100% no-repeat,
    color-mix(in srgb, var(--surface-muted) 60%, var(--surface));
  color: var(--muted-ink);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.lock {
  grid-row: 1/3;
  align-self: center;
  width: 38px;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
}
.lock svg {
  width: 20px;
  height: 20px;
}
.clues strong {
  font-size: 16px;
}
.clues small {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.05em;
}
.clues .open {
  color: var(--ink);
  border-color: color-mix(in srgb, var(--racing-red) 32%, var(--line));
  background: var(--surface);
}
.open .lock {
  background: var(--surface-red);
  color: var(--red-ink);
  border-color: transparent;
}
@media (max-width: 850px) {
  .attempts {
    gap: 14px;
    padding: 12px 16px;
  }
  .score b {
    font-size: 22px;
  }
  .clues li {
    padding: 12px 10px;
    column-gap: 8px;
    background-size: 28px 100%;
  }
  .lock {
    width: 30px;
    border-radius: 9px;
  }
  .lock svg {
    width: 16px;
    height: 16px;
  }
  .clues strong {
    font-size: 14px;
  }
}
.path-search {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: end;
  gap: 12px;
}
.jump {
  margin-left: 12px;
  color: var(--red-ink);
  font-weight: 700;
}
.path-search :deep(.search-input-wrap input) {
  border: 0;
  background: transparent;
  box-shadow: none;
  scroll-margin-top: 120px;
}
@media (min-width: 701px) {
  .path-search {
    grid-template-rows: auto auto auto;
    row-gap: 0;
  }
  .path-search :deep(.driver-search) {
    display: grid;
    grid-row: 1/4;
    grid-template-rows: subgrid;
  }
  .path-search > .button {
    grid-row: 2;
    align-self: center;
  }
}
details {
  border-top: var(--stroke-control);
  margin-top: 14px;
}
summary {
  cursor: pointer;
  font-weight: 700;
  padding: 16px 0;
}
.note a {
  color: var(--red-ink);
}
@media (max-width: 700px) {
  .path-search {
    grid-template-columns: 1fr 1fr;
  }
  .path-search :deep(.driver-search) {
    grid-column: 1/-1;
    min-width: 0;
  }
  .clues {
    grid-template-columns: 1fr 1fr;
  }
  .path-search .button {
    padding: 10px;
  }
}
</style>
