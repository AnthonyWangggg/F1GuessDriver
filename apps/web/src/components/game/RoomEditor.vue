<script setup lang="ts">
import { computed, ref } from 'vue'
import { encodeRoomPool, type RoomRules, type RoomCatalog, type RoomView } from '@f1/shared'
import RaceSelect from '../common/RaceSelect.vue'
import { constructorName, driverName, englishName } from '../../services/display'
import { nationalityDisplay } from '../../config/nationalities'
import { command, getCatalog } from '../../services/rooms'
const props = defineProps<{ catalog: RoomCatalog; room?: RoomView | undefined; busy: boolean }>()
const emit = defineEmits<{
  cancel: []
  submit: [rules: RoomRules, password?: string]
  refresh: [value: RoomCatalog]
}>()
const prior = props.room?.rules
const title = ref(prior?.name ?? ''),
  password = ref(''),
  removePassword = ref(false),
  watch = ref(prior?.spectators ?? false)
const best = [1, 3, 5, 7, 9],
  tries = [6, 8, 10, 12],
  times = [120, 150, 180, 210]
const controls = [
  {
    name: '赛制',
    values: best,
    initial: prior ? (prior.bestOf ?? 0) : 3,
    max: 99,
    unit: '局',
    min: 1,
  },
  {
    name: '每局猜测次数',
    values: tries,
    initial: prior?.attempts ?? 8,
    max: props.catalog.entries.length,
    unit: '次',
    min: 1,
  },
  {
    name: '单局时间',
    values: times,
    initial: prior?.seconds ?? 180,
    max: 1800,
    unit: '秒',
    min: 30,
  },
]
const choices = ref(
    controls.map((c) => (c.values.includes(c.initial) || c.initial === 0 ? c.initial : -1)),
  ),
  custom = ref(controls.map((c) => c.initial || 3))
function setting(i: number) {
  return choices.value[i] === -1 ? custom.value[i]! : choices.value[i]!
}
const invalid = computed(() =>
  controls.some((c, i) => {
    const n = setting(i)
    return (
      !(i === 0 && choices.value[i] === 0) &&
      (!Number.isInteger(n) || n < c.min || n > c.max || (i === 0 && n % 2 === 0))
    )
  }),
)
const entries = computed(() => props.catalog.entries)
const selected = ref(
  new Set(prior?.pool ?? entries.value.filter((e) => e.beginner).map((e) => e.driver.id)),
)
const undo = ref<{ ids: Set<string>; name: string }>(),
  query = ref(''),
  onlySelected = ref(false),
  count = ref(5),
  error = ref(''),
  notice = ref(''),
  templateName = ref(''),
  templateId = ref(''),
  saving = ref(false)
const label = ref(prior?.poolName ?? '新手')
const criteria = ref({ country: [] as string[], team: [] as string[] })
const ranges = ref(
  (['starts', 'wins', 'titles'] as const).map((field, i) => ({
    field,
    label: ['起步', '分站冠军', '世界冠军'][i],
    min: '',
    max: '',
  })),
)
const types = ['country', 'team'] as const
const filters = computed(() =>
  types.map((key) => {
    const values = new Set(entries.value.flatMap((e) => (key === 'team' ? e.teams : [e.country])))
    return {
      key,
      label: key === 'team' ? '车队' : '国籍',
      options: [...values].sort().map((value) => ({
        value,
        label:
          key === 'team'
            ? constructorName(value, props.catalog.teams[value] ?? value)
            : nationalityDisplay(value).label,
      })),
    }
  }),
)
const fromYear = ref<number | ''>(''),
  toYear = ref<number | ''>('')
const lastYear = computed(() => Math.max(1950, ...entries.value.map((e) => e.years.at(-1) ?? 1950)))
const invalidYears = computed(
  () =>
    [fromYear.value, toYear.value].some(
      (n) => n !== '' && (!Number.isInteger(n) || n < 1950 || n > lastYear.value),
    ) ||
    (fromYear.value !== '' && toYear.value !== '' && fromYear.value > toYear.value),
)
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\p{M}\s._·-]/gu, '')
const matches = computed(() => {
  const q = normalize(query.value),
    { team, country } = criteria.value
  return entries.value.filter(
    (e) =>
      (!onlySelected.value || selected.value.has(e.driver.id)) &&
      (!q ||
        [englishName(e.driver), driverName(e.driver), ...e.aliases].some((s) =>
          normalize(s).includes(q),
        )) &&
      (!country.length || country.includes(e.country)) &&
      (!team.length || e.teams.some((t) => team.includes(t))) &&
      !invalidYears.value &&
      ((!fromYear.value && !toYear.value) ||
        e.years.some(
          (y) => y >= (fromYear.value || 1950) && y <= (toYear.value || lastYear.value),
        )) &&
      ranges.value.every(
        (f) =>
          (f.min === '' || e[f.field] >= Number(f.min)) &&
          (f.max === '' || e[f.field] <= Number(f.max)),
      ),
  )
})
const remaining = computed(() =>
  matches.value.map((e) => e.driver.id).filter((id) => !selected.value.has(id)),
)
function change(ids: Iterable<string>, name = '自选题库') {
  undo.value = { ids: new Set(selected.value), name: label.value }
  selected.value = new Set(ids)
  label.value = name
  notice.value = ''
  error.value = ''
}
function preset(key: 'beginner' | 'normal' | 'all', name: string) {
  clearFilters()
  change(
    entries.value.filter((e) => key === 'all' || e[key]).map((e) => e.driver.id),
    name,
  )
}
function toggle(id: string) {
  const ids = new Set(selected.value)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  change(ids)
}
function randomAdd() {
  const ids = [...remaining.value],
    next = new Set(selected.value)
  if (count.value < 1 || count.value > ids.length || !Number.isInteger(count.value)) return
  for (let i = 0; i < count.value; i++)
    next.add(ids.splice(Math.floor(Math.random() * ids.length), 1)[0]!)
  change(next)
}
function clearFilters() {
  fromYear.value = toYear.value = ''
  query.value = ''
  onlySelected.value = false
  for (const k of types) criteria.value[k] = []
  for (const r of ranges.value) r.min = r.max = ''
}
function theme() {
  const names = filters.value.flatMap((f) =>
    f.options.filter((o) => criteria.value[f.key].includes(o.value)).map((o) => o.label),
  )
  if (fromYear.value || toYear.value)
    names.push((fromYear.value || 1950) + '–' + (toYear.value || lastYear.value))
  change(
    matches.value.map((e) => e.driver.id),
    names.join(' · ').slice(0, 40) || '筛选题库',
  )
}
function loadTemplate() {
  const t = props.catalog.templates.find((t) => t.id === templateId.value)
  if (!t) {
    templateName.value = ''
    return
  }
  const valid = new Set(entries.value.map((e) => e.driver.id)),
    missing = t.drivers.filter((id) => !valid.has(id))
  if (missing.length && !window.confirm('以下车手已失效，移除后载入？ ' + missing.join('、')))
    return
  clearFilters()
  change(
    t.drivers.filter((id) => valid.has(id)),
    t.name,
  )
  templateName.value = t.name
  onlySelected.value = true
}
async function save(mode: 'save' | 'delete' | 'copy') {
  if (mode === 'delete' && !window.confirm('确认删除此个人模板？')) return
  saving.value = true
  error.value = ''
  try {
    const name = templateName.value.trim()
    await command(
      mode === 'delete'
        ? { action: 'delete', id: templateId.value }
        : {
            action: 'save',
            name,
            version: props.catalog.version,
            drivers: encodeRoomPool([...selected.value], props.catalog),
            ...(mode === 'save' && templateId.value ? { id: templateId.value } : {}),
          },
    )
    const data = await getCatalog(props.catalog.version)
    emit('refresh', data)
    templateId.value =
      mode === 'delete' ? '' : (data.templates.find((t) => t.name === name)?.id ?? '')
    if (mode !== 'delete') label.value = name
    notice.value = mode === 'delete' ? '模板已删除' : '个人模板已保存'
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
function submit() {
  if (invalid.value || selected.value.size < 5) return
  emit(
    'submit',
    {
      name: title.value.trim(),
      pool: [...selected.value],
      poolName: label.value,
      bestOf: setting(0) || null,
      attempts: setting(1),
      seconds: setting(2),
      spectators: watch.value,
    },
    removePassword.value ? '' : password.value || undefined,
  )
}
</script>
<template>
  <div class="editor-layout">
    <section class="room-panel">
      <p class="eyebrow">01 / DRIVER POOL</p>
      <div class="bar">
        <h2>选择答案车手</h2>
        <strong class="total" role="status">已选 {{ selected.size }} 人</strong>
      </div>
      <p>全库共 {{ entries.length }} 位车手，可全部选入。至少选 5 人，猜测时可用名单外的车手。</p>
      <div class="pool-group">
        <h3>官方预设</h3>
        <div class="trio">
          <button @click="preset('beginner', '新手')">新手</button>
          <button @click="preset('normal', '普通')">普通</button>
          <button @click="preset('all', '历史困难')">历史困难</button>
        </div>
      </div>
      <details>
        <summary>我的题库模板 · {{ catalog.templates.length }}</summary>
        <div class="template-row">
          <RaceSelect
            label="我的模板"
            v-model="templateId"
            :options="[
              { value: '', label: '选择模板' },
              ...catalog.templates.map((t) => ({ value: t.id, label: t.name })),
            ]"
            @change="loadTemplate"
          />
          <input
            v-model="templateName"
            maxlength="40"
            placeholder="模板名称"
            aria-label="模板名称"
          />
        </div>
        <div class="template-actions">
          <button
            :disabled="saving || !templateName.trim() || selected.size < 5"
            @click="save('save')"
          >
            {{ templateId ? '更新模板' : '保存模板' }}
          </button>
          <button
            v-if="templateId"
            :disabled="saving || !templateName.trim() || selected.size < 5"
            @click="save('copy')"
          >
            另存为</button
          ><button v-if="templateId" :disabled="saving" @click="save('delete')">删除模板</button>
        </div>
        <p role="status">{{ notice }}</p>
        <p role="alert" v-if="error">{{ error }}</p>
      </details>
      <div class="pool-group">
        <div class="bar">
          <h3>筛选车手</h3>
          <button @click="clearFilters">重置筛选</button>
        </div>
        <input
          v-model="query"
          type="search"
          aria-label="筛选车手"
          placeholder="搜索中英文姓名或别名"
        />
        <div class="theme-grid">
          <RaceSelect
            v-for="f in filters"
            :key="f.key"
            v-model:selections="criteria[f.key]"
            :label="f.label"
            :search="'搜索' + f.label"
            :options="f.options"
          />
        </div>
        <div class="chips" v-if="types.some((k) => criteria[k].length)">
          <template v-for="f in filters" :key="f.key">
            <button
              v-for="(value, i) in criteria[f.key]"
              :key="value"
              @click="criteria[f.key].splice(i, 1)"
            >
              {{ f.options.find((o) => o.value === value)?.label }} ×
            </button>
          </template>
        </div>
        <div class="range-row">
          <b>参赛年份</b
          ><input
            type="number"
            aria-label="起始年份"
            min="1950"
            :max="lastYear"
            placeholder="1950"
            v-model="fromYear"
          />至<input
            type="number"
            aria-label="结束年份"
            min="1950"
            :max="lastYear"
            :placeholder="String(lastYear)"
            v-model="toYear"
          />
        </div>
        <small v-if="invalidYears" role="alert"
          >请填写 1950 至 {{ lastYear }} 之间的年份，起始年不能晚于结束年。</small
        >
        <details>
          <summary>按生涯成绩筛选（可选）</summary>
          <p>例如，世界冠军最少填 1，只显示曾夺冠的车手。留空表示不限。</p>
          <div v-for="r in ranges" :key="r.field" class="range-row">
            <span>{{ r.label }}</span
            ><input
              type="number"
              min="0"
              :aria-label="r.label + '最少'"
              placeholder="最少"
              v-model="r.min"
            />至<input
              type="number"
              min="0"
              :aria-label="r.label + '最多'"
              placeholder="最多"
              v-model="r.max"
            />
          </div>
        </details>
      </div>
      <div class="pool-group">
        <div class="bar">
          <h3>筛选结果 · {{ matches.length }} 人</h3>
          <label><input type="checkbox" v-model="onlySelected" /> 仅看已选</label>
        </div>
        <div class="trio">
          <button :disabled="!remaining.length" @click="change([...selected, ...remaining])">
            全部加入
          </button>
          <button
            :disabled="matches.length === remaining.length"
            @click="change([...selected].filter((id) => !matches.some((e) => e.driver.id === id)))"
          >
            全部移除
          </button>
          <button @click="theme" :disabled="!matches.length">替换名单</button>
        </div>
        <div class="random-row">
          <small>可加入 {{ remaining.length }} 人</small
          ><input
            type="number"
            aria-label="随机添加人数"
            min="1"
            :max="remaining.length"
            v-model="count"
          /><button
            :disabled="!Number.isInteger(count) || count < 1 || count > remaining.length"
            @click="randomAdd"
          >
            随机加入
          </button>
        </div>
      </div>
      <div class="drivers">
        <label v-for="e in matches" :key="e.driver.id">
          <span class="country" :title="nationalityDisplay(e.country).label">
            <img
              v-if="nationalityDisplay(e.country).flagSrc"
              :src="nationalityDisplay(e.country).flagSrc ?? undefined"
              :alt="nationalityDisplay(e.country).label"
              loading="lazy"
            />
            <small>{{ e.country }}</small>
          </span>
          <span
            ><strong>{{ englishName(e.driver) }}</strong
            ><small v-if="driverName(e.driver) !== englishName(e.driver)">{{
              driverName(e.driver)
            }}</small
            ><small v-else>{{ nationalityDisplay(e.country).label.split('（')[0] }}</small></span
          >
          <input
            type="checkbox"
            :checked="selected.has(e.driver.id)"
            @change="toggle(e.driver.id)"
          />
        </label>
        <p v-if="!matches.length">没有匹配的车手。</p>
      </div>
      <div class="bar selection">
        <b>已选 {{ selected.size }} 人</b>
        <div class="tools">
          <button :disabled="!undo" @click="undo && change(undo.ids, undo.name)">撤销</button
          ><button :disabled="!selected.size" @click="change([])">清空名单</button>
        </div>
      </div>
    </section>
    <section class="room-panel settings">
      <p class="eyebrow">02 / RACE SETUP</p>
      <h2>比赛设置</h2>
      <div v-for="(c, i) in controls" :key="c.name" class="setting">
        <b>{{ c.name }}</b>
        <div class="tools" :class="{ series: !i }">
          <button
            v-for="n in c.values"
            :key="n"
            :aria-pressed="choices[i] === n"
            :disabled="n > c.max"
            @click="choices[i] = n"
          >
            {{ i === 0 ? 'BO' + n : n + c.unit }}</button
          ><button v-if="!i" :aria-pressed="choices[i] === 0" @click="choices[i] = 0">无限</button
          ><button :aria-pressed="choices[i] === -1" @click="choices[i] = -1">自定义</button>
        </div>
        <label v-if="choices[i] === -1"
          >自定义{{ c.name }}（{{ c.min }}–{{ c.max }}{{ i === 0 ? '，奇数' : '' }}）<input
            type="number"
            v-model="custom[i]"
            :min="c.min"
            :max="c.max"
            :step="i === 0 ? 2 : 1"
        /></label>
      </div>
      <p class="eyebrow">03 / ROOM</p>
      <label>房间名<input v-model="title" maxlength="64" placeholder="默认使用你的用户名" /></label>
      <label
        >房间密码<input
          type="password"
          autocomplete="new-password"
          v-model="password"
          maxlength="64"
          :disabled="removePassword"
          :placeholder="room?.locked ? '留空保留原密码' : '留空免密'"
      /></label>
      <label v-if="room?.locked"><input type="checkbox" v-model="removePassword" />移除密码</label>
      <label><input type="checkbox" v-model="watch" /> 允许观战</label>
      <p>{{ label }} · {{ selected.size }} 人 · 不计积分和成就，仅可收藏</p>
      <p v-if="invalid || selected.size < 5" role="alert">
        {{ invalid ? '请检查自定义数值和范围。' : '请至少选择 5 名车手。' }}
      </p>
      <button
        class="button primary"
        :disabled="invalid || busy || selected.size < 5"
        @click="submit"
      >
        {{ room ? '保存设置' : '创建房间' }}
      </button>
      <button class="button secondary" @click="emit('cancel')">取消</button>
    </section>
  </div>
</template>
<style scoped>
.editor-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(310px, 1fr);
  gap: 20px;
  align-items: start;
}
.total {
  font-size: 18px;
  color: var(--red-ink);
  background: var(--surface-red);
  padding: 6px 12px;
  border-radius: 10px;
}
.pool-group,
.template-row,
.template-actions,
.range-row,
.random-row,
.trio {
  display: grid;
  gap: 9px;
  align-items: center;
  grid-template-columns: minmax(0, 1fr);
}
.template-row,
.template-actions {
  grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
  margin-top: 8px;
}
.trio {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.range-row {
  grid-template-columns: 5em minmax(0, 1fr) auto minmax(0, 1fr);
  margin-top: 6px;
}
.random-row {
  grid-template-columns: 1fr minmax(60px, 0.65fr) 1fr;
}
.pool-group h3 {
  font-size: 17px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.selection {
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.country {
  display: grid;
  justify-items: center;
  gap: 4px;
}
.country img {
  width: 30px;
  height: 20px;
  object-fit: contain;
}
.country small {
  font-size: 11px;
  font-weight: 800;
}
.drivers strong {
  font-size: 15px;
  line-height: 1.3;
}
.drivers label:hover {
  box-shadow: inset 0 0 0 1px var(--red-ink);
}
.theme-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.drivers {
  max-height: 380px;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 235px), 1fr));
  gap: 6px;
}
.drivers label {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) 20px;
  cursor: pointer;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: 12px;
  background: var(--surface-muted);
  overflow-wrap: anywhere;
}
.drivers label:has(:checked) {
  background: var(--surface-red);
  color: var(--red-ink);
}
.drivers small {
  display: block;
  color: var(--muted-ink);
}
.setting {
  display: grid;
  gap: 8px;
}
.template-actions {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.template-actions button:only-child,
.setting .tools button:last-child {
  grid-column: 1/-1;
}
.settings .setting .tools {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
}
.settings .setting .tools.series {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.editor-layout .settings .setting .tools button,
.editor-layout .template-actions button {
  padding-inline: 2px;
  font-size: 14px;
}
.settings label {
  display: block;
}
@media (max-width: 550px) {
  .editor-layout .pool-group .trio button,
  .editor-layout .pool-group .random-row button {
    padding-inline: 2px;
    font-size: 13px;
  }
  .range-row {
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  }
  .range-row > :first-child {
    grid-column: 1/-1;
  }
  .random-row {
    grid-template-columns: 1fr 65px 1fr;
  }
  .random-row small {
    font-size: 12px;
  }
}
@media (max-width: 860px) {
  .editor-layout,
  .theme-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
