<script setup lang="ts">
import { computed, ref } from 'vue'
import { hintSteps, type GameResponse, type Assist, type PublicDriver } from '@f1/shared'
import { modesApi } from '../../services/modes'
import { driverName, englishName, constructorName } from '../../services/display'
import { nationalityDisplay } from '../../config/nationalities'
const props = defineProps<{
  game: GameResponse
  assist: Assist
  constructors: Record<string, string>
  disabled: boolean
}>()
const emit = defineEmits<{ select: [driver: PublicDriver]; assist: [kind: 'hint' | 'final'] }>()
const next = computed(() => hintSteps[props.game.difficulty][props.assist.hints.length])
const teamName = (id: string) => constructorName(id, props.constructors[id] ?? id)
function label({ kind, value }: Assist['hints'][number]) {
  switch (kind) {
    case 'country':
      return '国籍 · ' + nationalityDisplay(value).label
    case 'decade':
      return '首次起步 · ' + value + ' 年代'
    case 'team':
      return '曾效力 · ' + teamName(value)
    case 'initial':
      return '英文姓氏首字母 · ' + value
    case 'starts':
      return '生涯起步 · ' + value + ' 次'
    case 'year':
      return '首次起步 · ' + value + ' 年'
  }
}
const open = ref(false),
  loading = ref(false),
  failed = ref(false)
const rows = ref<Awaited<ReturnType<typeof modesApi.catalog>>>([])
async function toggle() {
  open.value = !open.value
  if (!open.value || rows.value.length || loading.value) return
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
const empty = () => ({ country: '', team: '', from: '', to: '', min: '', max: '', wins: '' })
const filters = ref(empty())
const countries = computed(() => [...new Set(rows.value.map((r) => r.country))].sort())
const teams = computed(() =>
  [...new Set(rows.value.flatMap((r) => r.teams))].sort((a, b) =>
    teamName(a).localeCompare(teamName(b), 'zh'),
  ),
)
const matches = computed(() => {
  const f = filters.value,
    used = new Set(props.game.guesses.map((g) => g.driver.id))
  return rows.value
    .filter(
      (r) =>
        !used.has(r.driver.id) &&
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
  open.value = false
  emit('select', driver)
}
</script>
<template>
  <section class="ui-panel quick-tools" aria-label="快速游戏助手">
    <div class="tools">
      <button class="button secondary" :aria-expanded="open" :disabled="disabled" @click="toggle">
        {{ open ? '收起筛选' : '筛选车手' }}
      </button>
      <template v-if="!assist.finalists">
        <button
          v-if="next"
          class="button secondary"
          :disabled="disabled || game.attemptsUsed < next"
          @click="emit('assist', 'hint')"
        >
          {{ game.attemptsUsed < next ? '猜满 ' + next + ' 次解锁提示' : '使用提示' }}
        </button>
        <button
          v-if="game.attemptsRemaining === 1"
          class="button primary"
          :disabled="disabled"
          @click="emit('assist', 'final')"
        >
          最后一圈 · 查看五位候选
        </button>
      </template>
    </div>
    <div aria-live="polite">
      <p v-for="h in assist.hints" :key="h.kind">{{ label(h) }}</p>
      <template v-if="assist.finalists">
        <h3>最后一圈 · 答案就在其中</h3>
        <div class="tools">
          <button
            v-for="driver in assist.finalists"
            :key="driver.id"
            class="button secondary"
            :disabled="disabled"
            @click="choose(driver)"
          >
            {{ driverName(driver) }}
          </button>
        </div>
      </template>
    </div>
    <template v-if="open">
      <p v-if="loading" role="status">正在读取本局车手资料…</p>
      <p v-else-if="failed" role="alert">读取失败，请收起后重试。</p>
      <fieldset v-else :disabled="disabled">
        <legend>按公开资料筛选 · 已排除猜过的车手</legend>
        <div class="fields">
          <label
            >国籍<select v-model="filters.country">
              <option value="">全部国籍</option>
              <option v-for="c in countries" :key="c" :value="c">
                {{ nationalityDisplay(c).label }}
              </option>
            </select></label
          >
          <label
            >生涯车队<select v-model="filters.team">
              <option value="">全部车队</option>
              <option v-for="t in teams" :key="t" :value="t">{{ teamName(t) }}</option>
            </select></label
          >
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
          <button class="button secondary" @click="filters = empty()">重置条件</button>
        </div>
        <p role="status">{{ matches.length }} 位符合条件 · 选择后回到搜索框确认提交</p>
        <div class="results">
          <button v-for="r in matches" :key="r.driver.id" @click="choose(r.driver)">
            <strong>{{ driverName(r.driver) }} · {{ englishName(r.driver) }}</strong
            ><br />{{ r.country }} · {{ r.year }} 年首秀 · {{ r.starts }} 次起步 · {{ r.wins }} 胜
          </button>
        </div>
      </fieldset>
    </template>
  </section>
</template>
<style scoped>
.quick-tools {
  margin-block: 12px;
  min-width: 0;
}
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
fieldset {
  border: 0;
  padding: 0;
  margin: 16px 0 0;
  min-width: 0;
}
.fields,
.results {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  gap: 10px;
  align-items: end;
  margin-block: 10px;
}
label {
  font-weight: 700;
  font-size: 14px;
  min-width: 0;
}
select,
input,
.results button {
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 9px;
  border: 1px solid #858592;
  border-radius: 8px;
  background: white;
  color: #15151e;
  font: inherit;
  text-align: left;
}
.results {
  max-height: 18rem;
  overflow: auto;
  padding: 4px;
}
.results button {
  cursor: pointer;
  overflow-wrap: anywhere;
}
.results button:hover,
.results button:focus-visible {
  border-color: var(--f1-red);
  background: #fff3ee;
}
</style>
