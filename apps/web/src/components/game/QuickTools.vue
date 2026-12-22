<script setup lang="ts">
import RaceSelect from '../common/RaceSelect.vue'
import RaceIcon from '../common/RaceIcon.vue'
import { computed, ref, watch } from 'vue'
import NationalityDisplay from './NationalityDisplay.vue'
import {
  CONSTRUCTOR_LOCALIZATIONS,
  hintSteps,
  type GameResponse,
  type Assist,
  type PublicDriver,
} from '@f1/shared'
import { modesApi } from '../../services/modes'
import { driverName, englishName, constructorName } from '../../services/display'
import { nationalityDisplay } from '../../config/nationalities'
const props = defineProps<{
  game: GameResponse
  assist: Assist
  constructors: Record<string, string>
  disabled: boolean
}>()
const emit = defineEmits<{
  select: [driver: PublicDriver]
  confirm: [driver: PublicDriver]
  assist: [kind: 'hint' | 'final']
}>()
const next = computed(() => hintSteps[props.game.difficulty][props.assist.hints.length])
const teamName = (id: string) => constructorName(id, props.constructors[id] ?? id)
function hintParts({ kind, value }: Assist['hints'][number]) {
  switch (kind) {
    case 'country':
      return { title: '国籍', text: nationalityDisplay(value).label }
    case 'decade':
      return { title: '首次起步', text: value + ' 年代' }
    case 'team':
      return { title: '曾效力', text: teamName(value) }
    case 'initial':
      return { title: '英文姓氏首字母', text: value }
    case 'starts':
      return { title: '生涯起步', text: value + ' 次' }
    case 'year':
      return { title: '首次起步', text: value + ' 年' }
  }
}
const drawer = ref<HTMLDialogElement>()
const filtering = ref(false)
const finalDialog = ref<HTMLDialogElement>()
const selected = ref<PublicDriver>()
const loading = ref(false),
  failed = ref(false)
const rows = ref<Awaited<ReturnType<typeof modesApi.catalog>>>([])
async function loadRows() {
  if (rows.value.length || loading.value) return
  loading.value = true
  failed.value = false
  try {
    rows.value = await modesApi.catalog(props.game.id)
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
function openDrawer() {
  filtering.value = true
  if (!drawer.value?.open) drawer.value?.showModal()
  void loadRows()
}
function showFinal() {
  selected.value = undefined
  finalDialog.value?.showModal()
  void loadRows()
}
watch(
  () => props.assist.finalists,
  (list, old) => {
    if (list && !old) showFinal()
  },
  { flush: 'post' },
)
function confirmFinal() {
  if (!selected.value || props.disabled) return
  finalDialog.value?.close()
  emit('confirm', selected.value)
}
function applyHints() {
  const f = { ...filters.value }
  for (const { kind, value } of props.assist.hints) {
    switch (kind) {
      case 'country':
        f.country = value
        break
      case 'team':
        f.team = value
        break
      case 'starts':
        f.min = f.max = value
        break
      case 'initial':
        f.initial = value
        break
      case 'decade':
        f.from = value
        f.to = String(Number(value) + 9)
        break
      case 'year':
        f.from = f.to = value
        break
    }
  }
  filters.value = f
  openDrawer()
}
const empty = () => ({
  initial: '',
  country: '',
  team: '',
  from: '',
  to: '',
  min: '',
  max: '',
  wins: '',
})
const filters = ref(empty())
const countries = computed(() => [...new Set(rows.value.map((r) => r.country))].sort())
const teams = computed(() =>
  [...new Set(rows.value.flatMap((r) => r.teams))].sort((a, b) =>
    teamName(a).localeCompare(teamName(b), 'zh'),
  ),
)
const countryOptions = computed(() => [
  { value: '', label: '全部国籍' },
  ...countries.value.map((value) => ({
    value,
    label: nationalityDisplay(value).label,
    aliases: [value],
  })),
])
const teamOptions = computed(() => [
  { value: '', label: '全部车队' },
  ...teams.value.map((value) => ({
    value,
    label: teamName(value),
    aliases: CONSTRUCTOR_LOCALIZATIONS[value]?.aliases ?? [],
  })),
])
const matches = computed(() => {
  const f = filters.value,
    used = new Set(props.game.guesses.map((g) => g.driver.id))
  return rows.value
    .filter(
      (r) =>
        !used.has(r.driver.id) &&
        (!f.initial.trim() ||
          r.driver.familyName.toUpperCase().startsWith(f.initial.trim().toUpperCase())) &&
        (!f.country || f.country === r.country) &&
        (!f.team || r.teams.includes(f.team)) &&
        (f.from === '' || r.year >= Number(f.from)) &&
        (f.to === '' || r.year <= Number(f.to)) &&
        (f.min === '' || r.starts >= Number(f.min)) &&
        (f.max === '' || r.starts <= Number(f.max)) &&
        (f.wins === '' || r.wins === Number(f.wins)),
    )
    .sort((a, b) => englishName(a.driver).localeCompare(englishName(b.driver)))
})
function choose(driver: PublicDriver) {
  drawer.value?.close()
  emit('select', driver)
}
</script>
<template>
  <section class="quick-tools" aria-label="快速游戏助手">
    <div class="tools">
      <button
        class="button secondary"
        aria-haspopup="dialog"
        :disabled="disabled"
        @click="openDrawer"
      >
        筛选车手
      </button>
      <button
        v-if="!assist.finalists && next"
        class="button secondary"
        :disabled="disabled || game.attemptsUsed < next"
        @click="emit('assist', 'hint')"
      >
        {{ game.attemptsUsed < next ? '猜满 ' + next + ' 次解锁提示' : '使用提示' }}
      </button>
      <button
        v-if="game.attemptsRemaining === 1"
        class="button primary last-lap"
        aria-haspopup="dialog"
        :disabled="disabled"
        @click="assist.finalists ? showFinal() : emit('assist', 'final')"
      >
        最后一圈 · 查看五位候选
      </button>
    </div>
    <div v-if="assist.hints.length" class="intel" aria-live="polite">
      <h2><RaceIcon name="spark" /> 已获线索</h2>
      <div v-for="h in assist.hints" :key="h.kind" class="clue">
        <small>{{ hintParts(h).title }}</small
        ><strong>{{ hintParts(h).text }}</strong>
      </div>
      <button class="button" :disabled="disabled" @click="applyHints">
        一键应用线索 <RaceIcon name="right" />
      </button>
    </div>
    <dialog ref="finalDialog" class="final-dialog" aria-label="最后一圈">
      <p class="eyebrow">FINAL LAP</p>
      <h2>最后一圈</h2>
      <p>只剩一次机会，答案就在这五位车手中。</p>
      <p class="recap">{{ assist.hints.map((h) => hintParts(h).text).join('　/　') }}</p>
      <div class="shortlist">
        <button
          v-for="driver in assist.finalists"
          :key="driver.id"
          :disabled="disabled"
          :aria-pressed="selected?.id === driver.id"
          @click="selected = driver"
        >
          <NationalityDisplay
            v-if="rows.some((r) => r.driver.id === driver.id)"
            :code="rows.find((r) => r.driver.id === driver.id)?.country ?? null"
          />
          <span class="final-name"
            ><strong>{{ englishName(driver) }}</strong
            ><small v-if="englishName(driver) !== driverName(driver)">{{
              driverName(driver)
            }}</small></span
          ><RaceIcon v-if="selected?.id === driver.id" class="choice-check" name="check" />
        </button>
      </div>
      <div class="tools">
        <button class="button secondary" @click="finalDialog?.close()">返回查看线索</button
        ><button class="button primary" :disabled="disabled || !selected" @click="confirmFinal">
          确认最终猜测 <RaceIcon name="right" />
        </button>
      </div>
    </dialog>
    <dialog ref="drawer" class="filter-drawer" aria-label="筛选车手" @close="filtering = false">
      <div class="tools">
        <h2>筛选车手</h2>
        <button class="button secondary" @click="drawer?.close()">关闭</button>
      </div>
      <button v-if="assist.hints.length" class="text-link" :disabled="disabled" @click="applyHints">
        一键应用线索
      </button>
      <p v-if="loading" role="status">正在读取本局车手资料…</p>
      <p v-else-if="failed" role="alert">读取失败。<button @click="loadRows">重试</button></p>
      <fieldset v-else-if="filtering" :disabled="disabled">
        <legend>按公开资料筛选 · 已排除猜过的车手</legend>
        <small>生涯车队包含车手曾代表其正式起步的所有车队。</small>
        <div class="fields">
          <div class="filter-label">
            国籍<RaceSelect
              label="国籍"
              v-model="filters.country"
              search="搜索国家码或中文名"
              :options="countryOptions"
            />
          </div>
          <div class="filter-label">
            生涯车队<RaceSelect
              label="生涯车队"
              v-model="filters.team"
              search="搜索中英文车队名"
              :options="teamOptions"
            />
          </div>
          <label
            >首次起步年份下限<input
              v-model="filters.from"
              type="number"
              min="1950"
              placeholder="不限"
          /></label>
          <label
            >首次起步年份上限<input
              v-model="filters.to"
              type="number"
              min="1950"
              placeholder="不限"
          /></label>
          <label
            >最少起步次数<input v-model="filters.min" type="number" min="1" placeholder="不限"
          /></label>
          <label
            >最多起步次数<input v-model="filters.max" type="number" min="1" placeholder="不限"
          /></label>
          <label
            >分站冠军数<input v-model="filters.wins" type="number" min="0" placeholder="不限"
          /></label>
          <label
            >英文姓氏首字母<input v-model="filters.initial" maxlength="2" placeholder="不限"
          /></label>
          <button class="button secondary" @click="filters = empty()">重置条件</button>
        </div>
        <p role="status">{{ matches.length }} 位符合条件 · 选择后回到搜索框确认提交</p>
        <div class="results">
          <button v-for="r in matches" :key="r.driver.id" @click="choose(r.driver)">
            <NationalityDisplay :code="r.country" />
            <span
              ><strong>{{ driverName(r.driver) }} · {{ englishName(r.driver) }}</strong>
              <small>{{ r.year }} 年首秀 · {{ r.starts }} 次起步 · {{ r.wins }} 胜</small></span
            >
          </button>
        </div>
      </fieldset>
    </dialog>
  </section>
</template>
<style scoped>
.quick-tools {
  margin-block: 14px;
  min-width: 0;
}
.tools,
.intel {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.last-lap,
.tools > .primary {
  margin-left: auto;
}
.intel {
  gap: 18px;
  background: linear-gradient(
    110deg,
    color-mix(in srgb, var(--points-gold) 11%, var(--surface)),
    var(--surface)
  );
  padding: 18px 22px;
  border: var(--stroke-control);
  border-radius: var(--radius-card);
  margin-top: 12px;
}
.intel h2,
.recap,
.intel .button {
  color: var(--amber);
}
.intel h2 {
  font-size: 18px;
}
.intel .button {
  background: color-mix(in srgb, var(--points-gold) 15%, var(--surface));
  border: 0;
}
.clue {
  flex: 1 1 90px;
  overflow-wrap: anywhere;
}
.clue strong,
small {
  display: block;
}
small {
  font-size: 13px;
  color: var(--muted-ink);
}
dialog {
  margin: auto;
  padding: clamp(16px, 3vw, 32px);
  color: var(--ink);
  background: var(--surface);
  border: var(--stroke-control);
  border-radius: 24px;
  width: min(94vw, 960px);
  max-width: 100%;
  max-height: 94dvh;
  overscroll-behavior: contain;
}
dialog::backdrop {
  background: #03071499;
  backdrop-filter: blur(6px);
}
.filter-drawer {
  margin: 0 0 0 auto;
  width: min(100%, 480px);
  height: 100dvh;
  max-height: 100dvh;
  border-radius: 22px 0 0 22px;
}
.filter-drawer .tools {
  justify-content: space-between;
  margin-bottom: 15px;
}
.final-dialog h2 {
  font-size: 32px;
}
.recap {
  margin-top: 15px;
  font-weight: 700;
}
.shortlist {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
  margin: 24px 0;
}
.shortlist button {
  position: relative;
  border: 2px solid transparent;
  border-radius: 16px;
  min-width: 0;
  padding: 24px 6px;
  overflow-wrap: anywhere;
  background: var(--surface-muted);
  color: var(--ink);
}
.shortlist :deep(.nationality-flag) {
  box-shadow: none;
  width: 38px;
  height: 25px;
}
.shortlist :deep(.nationality-display span) {
  display: none;
}
.final-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.final-name small {
  display: block;
}
.shortlist strong {
  display: block;
  margin-top: 10px;
}
.shortlist button > strong.nationality-display {
  display: flex;
  margin: 0;
  flex: none;
}
.shortlist button[aria-pressed='true'] {
  border-color: var(--racing-red);
  background: var(--surface-red);
}
.shortlist .choice-check {
  position: absolute;
  right: 7px;
  top: 4px;
  color: var(--red-ink);
}
fieldset {
  border: 0;
  padding: 0;
  margin: 16px 0;
  min-width: 0;
}
.fields,
.results {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: end;
  margin-block: 16px;
}
.filter-label,
label {
  font-size: 14px;
  font-weight: 700;
}
input,
.results button {
  display: block;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 10px;
  border: var(--stroke-control);
  border-radius: 12px;
  background: var(--surface-muted);
  color: var(--ink);
  text-align: left;
  font: inherit;
}
.results {
  grid-template-columns: 1fr;
}
.results .nationality-display,
.results button > span {
  display: grid;
  grid-template-rows: subgrid;
  grid-row: span 2;
  align-items: center;
  gap: 4px;
}
.results .nationality-display {
  justify-items: center;
  font-size: 12px;
  color: var(--muted-ink);
}
.results button {
  padding: 14px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto auto;
  gap: 4px 12px;
  align-items: center;
  overflow-wrap: anywhere;
  content-visibility: auto;
  contain-intrinsic-size: auto 72px;
}
.shortlist :deep(.nationality-display) {
  display: flex;
  justify-content: center;
}
.filter-drawer .text-link {
  color: var(--amber);
  padding: 10px 14px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--points-gold) 14%, var(--surface));
}
.results button:hover,
.shortlist button:hover {
  border-color: var(--red-ink);
}
@media (max-width: 760px) {
  .shortlist {
    grid-template-columns: 1fr;
  }
  .shortlist button {
    display: flex;
    align-items: center;
    text-align: left;
    gap: 10px;
    padding: 12px 22px 12px 10px;
  }
  .shortlist strong {
    margin: 0;
  }
  .shortlist small {
    margin: 2px 0 0;
  }
  .intel h2,
  .intel .button,
  .last-lap {
    width: 100%;
  }
  .intel {
    padding: 14px;
    gap: 10px;
  }
  .clue {
    flex-basis: 75px;
    font-size: 14px;
  }
  .filter-drawer {
    border-radius: 0;
  }
  input,
  select {
    font-size: 16px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  dialog::backdrop {
    animation: shade-in 0.2s both;
  }
  .shortlist button[aria-pressed='true']::after {
    animation: race-in 0.18s both;
  }
  @keyframes shade-in {
    from {
      opacity: 0;
    }
  }
  .filter-drawer[open] {
    animation: drawer-in 0.32s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .final-dialog[open],
  .clue,
  .shortlist button {
    animation: race-in 0.28s both;
  }
  .shortlist button:nth-child(2) {
    animation-delay: 35ms;
  }
  .shortlist button:nth-child(3) {
    animation-delay: 70ms;
  }
  .shortlist button:nth-child(4) {
    animation-delay: 105ms;
  }
  .shortlist button:nth-child(5) {
    animation-delay: 140ms;
  }
  @keyframes drawer-in {
    from {
      transform: translateX(100%);
    }
  }
}
</style>
