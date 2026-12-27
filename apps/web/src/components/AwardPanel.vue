<script setup lang="ts">
import { nationalityDisplay } from '../config/nationalities'
import RaceIcon from './common/RaceIcon.vue'
import { ref, computed, watch, inject } from 'vue'
import { awardBook, garage, saved } from '@f1/shared'
import { request } from '../services/api'
import { identitySession } from '../services/identity'
import AwardToast from './AwardToast.vue'
const noticeOpen = inject('releaseNoticeOpen', ref(false))
const props = defineProps<{
  mode: 'notice' | 'summary' | 'full'
  balance?: number
  person?: string | undefined
}>()
const book = ref<ReturnType<typeof awardBook.parse>>(),
  collection = ref<ReturnType<typeof garage.parse>>()
const tab = ref('全部'),
  page = ref(1),
  message = ref(''),
  busy = ref(false)
const groups = ['全部', '生涯', '精准', '每日', '竞技', '历史', '隐藏', '图鉴']
const drivers = computed(
  () =>
    collection.value?.rows.map((d) => ({ ...d, nation: nationalityDisplay(d.nationalityCode) })) ??
    [],
)
const unlocked = computed(() => book.value?.items.filter((a) => a.earned) ?? [])
const fresh = computed(() => unlocked.value.filter((a) => a.fresh))
const shown = computed(
  () =>
    book.value?.items.filter(
      (a) => tab.value === '全部' || a.id.startsWith(' CPDBHS'[groups.indexOf(tab.value)] ?? '-'),
    ) ?? [],
)
const ap = computed(() => unlocked.value.reduce((n, a) => n + a.ap, 0))
const count = computed(() => unlocked.value.filter((a) => a.id !== 'GOAT').length)
const display = computed(() =>
  book.value?.pins.map((id) => unlocked.value.find((a) => a.id === id)!).filter(Boolean),
)
const wearing = computed(() => unlocked.value.find((a) => a.id === book.value?.title)?.title)
let generation = 0
async function load() {
  const token = ++generation
  book.value = undefined
  collection.value = undefined
  message.value = ''
  try {
    const result = props.person
      ? await request('/v3/profiles/' + encodeURIComponent(props.person) + '/showcase', awardBook)
      : await request('/v3/me/achievements/sync', awardBook, { method: 'POST', body: '{}' })
    if (token !== generation) return
    book.value = result
    if (tab.value === '图鉴') await browse(1)
  } catch {
    if (token === generation) message.value = '生涯成就暂时不可用'
  }
}
watch([() => props.person, () => identitySession.value?.account?.id], load, { immediate: true })
function chooseTab(group: string) {
  tab.value = group
  if (group === '图鉴') void browse(1)
}
async function browse(n: number) {
  const token = generation
  try {
    const result = await request('/v3/me/collection?page=' + n, garage)
    if (token === generation) {
      collection.value = result
      page.value = n
      message.value = ''
    }
  } catch {
    message.value = '图鉴加载失败，请重试'
  }
}
function togglePin(id: string) {
  if (!book.value || busy.value) return
  const current = book.value.pins
  const next = current.includes(id) ? current.filter((pin) => pin !== id) : [...current, id]
  if (next.length > 3) return
  return save(next, book.value.title)
}
async function save(next: string[], title: string | null) {
  if (!book.value || busy.value) return
  const token = generation
  busy.value = true
  message.value = ''
  try {
    await request('/v3/me/showcase', saved, {
      method: 'PUT',
      body: JSON.stringify({ pins: next, title }),
    })
    if (token === generation && book.value) {
      book.value.pins = next
      book.value.title = title
    }
  } catch {
    if (token === generation) message.value = '展示保存失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <AwardToast
    v-if="!noticeOpen && book && !person && (fresh.length || book.newDrivers.length)"
    :awards="fresh"
    :drivers="book.newDrivers"
  />
  <template v-if="mode === 'summary'">
    <slot name="identity" :wearing="wearing" />
    <div class="profile-points career-row">
      <div class="totals race-totals">
        <p>
          当前总积分<strong class="points-score">{{ balance }}</strong>
        </p>
        <p>
          成就点数 AP<strong class="points-score">{{ book ? ap : '—' }}</strong>
        </p>
      </div>
      <section class="showcase" aria-label="生涯成就">
        <div class="summary-line">
          <h3>生涯成就　{{ book ? count : '—' }} / 70</h3>
          <RouterLink
            v-if="!person"
            class="button secondary"
            to="/achievements"
            aria-label="查看全部成就与车手图鉴"
            >查看全部</RouterLink
          >
        </div>
        <div v-if="display?.length" class="medals">
          <figure v-for="a in display" :key="a.id">
            <img :src="'/badges/' + a.id + '.png'" alt="" />
            <figcaption>{{ a.name }}</figcaption>
          </figure>
        </div>
        <p v-else class="empty">
          {{
            message ||
            (!book ? '加载中…' : person ? '暂未展示徽章' : '可在奖杯室选择最多 3 枚徽章展示')
          }}
        </p>
      </section>
    </div>
  </template>
  <section v-else-if="mode === 'full' && book" class="awards" aria-label="生涯成就">
    <div class="race-card trophy-stats">
      <div class="summary-line">
        <h2>生涯成就　{{ count }} / 70</h2>
        <strong>{{ ap }} AP</strong>
      </div>
      <progress :value="count" max="70" aria-label="成就完成度" />
      <small
        >主页展示 {{ book.pins.length }} / 3 ·
        {{
          book.pins.length === 3 ? '已达上限，关闭一枚后可更换' : '点击已解锁徽章下方的开关即可展示'
        }}</small
      >
      <p>
        <strong>当前称号 · {{ wearing ?? '未佩戴' }}</strong
        ><small>在已解锁的成就卡片上佩戴或卸下称号，不占展示名额。</small>
      </p>
    </div>
    <nav class="race-switch" aria-label="成就分类">
      <button v-for="g in groups" :key="g" :aria-pressed="tab === g" @click="chooseTab(g)">
        {{ g }}
      </button>
    </nav>
    <template v-if="tab === '图鉴'">
      <template v-if="collection"
        ><h2>车手图鉴 · {{ collection.collected }} / {{ collection.total }}</h2>
        <div class="grid collection-grid">
          <article v-for="(d, i) in drivers" :key="i" :class="{ locked: !d.collected }">
            <div class="collection-meta">
              <span class="collection-nation" :title="d.nation.label" :aria-label="d.nation.label"
                ><img v-if="d.nation.flagSrc" :src="d.nation.flagSrc" alt="" />{{
                  d.nation.code
                }}</span
              >
              <small>首秀 {{ d.year ?? '?' }}</small>
            </div>
            <h3 lang="en">{{ d.name }}</h3>
            <p lang="zh-CN">
              {{ d.nameZh ?? '暂无中文名' }}
            </p>
            <small class="collection-state"
              ><RaceIcon v-if="d.collected" name="check" />{{
                d.collected ? '已收录' : '尚未收录'
              }}</small
            >
          </article>
        </div>
        <nav>
          <button :disabled="page === 1" @click="browse(page - 1)">上一页</button>{{ page }} /
          {{ Math.ceil(collection.total / 24)
          }}<button :disabled="page * 24 >= collection.total" @click="browse(page + 1)">
            下一页
          </button>
        </nav></template
      >
    </template>
    <div v-else class="grid" :key="tab">
      <article v-for="a in shown" :key="a.id" :class="{ locked: !a.earned }">
        <small>{{ a.tier }} · {{ a.ap }} AP</small>
        <img
          :src="'/badges/' + (!a.earned && a.id.startsWith('S') ? 'lock' : a.id) + '.png'"
          alt=""
        />
        <h3>{{ a.name }}</h3>
        <p>{{ a.condition }}</p>
        <button
          v-if="a.title && a.earned"
          class="wear"
          :aria-pressed="book.title === a.id"
          :disabled="busy"
          @click="save(book.pins, book.title === a.id ? null : a.id)"
        >
          {{ book.title === a.id ? '卸下称号' : '佩戴称号' }} · {{ a.title }}
        </button>
        <small v-else-if="a.title">称号 · {{ a.title }}</small>
        <button
          v-if="a.earned"
          class="toggle"
          role="switch"
          :aria-label="a.name + ' 主页展示'"
          :aria-checked="book.pins.includes(a.id)"
          :disabled="busy || (book.pins.length >= 3 && !book.pins.includes(a.id))"
          @click="togglePin(a.id)"
        >
          <span aria-hidden="true" />已解锁 · 主页展示</button
        ><template v-else-if="!a.id.startsWith('S')"
          ><progress :value="a.value" :max="a.target" :aria-label="a.name" />{{ a.value }} /
          {{ a.target }}</template
        >
      </article>
    </div>
    <p v-if="message" class="save-error" role="alert" @click="message = ''">{{ message }}</p>
  </section>
  <p v-else-if="mode === 'full'" role="status">
    {{ message || '正在读取生涯…' }} <button v-if="message" @click="load">重试</button>
  </p>
</template>
<style scoped>
.awards,
.career-row {
  color: var(--ink);
  overflow-wrap: anywhere;
  min-width: 0;
}
.career-row,
.totals,
.summary-line,
.awards nav {
  display: flex;
  align-items: center;
  gap: clamp(16px, 3vw, 40px);
}
.career-row .totals p,
.summary-line h2,
.summary-line h3,
.awards article h3,
.awards article p,
.medals figure {
  margin: 0;
}
.career-row,
.totals {
  align-items: stretch;
  gap: 14px;
}
.career-row .totals p,
.career-row .showcase {
  display: flex;
  flex-direction: column;
  justify-content: center;
  border: var(--stroke-control);
  border-radius: 16px;
}
.totals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.totals strong {
  display: block;
  margin-top: 8px;
}
.showcase {
  flex: 1;
  min-width: 0;
  border-left: var(--stroke-data);
  padding: 16px 20px;
}
.summary-line {
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-weight: 800;
}
.awards .wear {
  font-size: 13px;
  padding: 6px 10px;
}
.awards .wear[aria-pressed='true'] {
  background: var(--surface-blue);
  color: var(--blue-ink);
}
.medals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  text-align: center;
  margin-top: 12px;
  font-size: 14px;
  font-weight: 800;
}
.medals img {
  width: clamp(54px, 7vw, 92px);
  margin: 0 auto 6px;
}
.empty,
.awards small {
  color: var(--muted-ink);
}
.trophy-stats {
  background: var(--profile-surface);
  display: grid;
  gap: 12px;
}
.trophy-stats strong {
  font-size: clamp(18px, 3vw, 30px);
  font-weight: 900;
}
.awards nav {
  flex-wrap: wrap;
  gap: 10px;
  margin: 22px 0;
}
.awards nav button[aria-pressed='true'] {
  background: var(--surface-blue);
  color: var(--blue-ink);
  box-shadow: 2px 2px var(--shadow-color);
  border-color: var(--blue-ink);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 216px), 1fr));
  gap: 18px;
}
.awards article {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  padding: 18px 14px;
  background: var(--surface-gold);
  border: var(--stroke-control);
  border-radius: var(--radius-card);
  box-shadow: 3px 4px var(--shadow-color);
}
.awards {
  container-type: inline-size;
}
.collection-grid {
  grid-template-columns: repeat(var(--columns, 1), minmax(0, 1fr));
  gap: 14px;
}
.awards .collection-grid article {
  container-type: inline-size;
  align-items: stretch;
  text-align: left;
  gap: 4px;
  padding: 14px;
  overflow-wrap: anywhere;
}
.collection-meta,
.collection-nation,
.collection-state {
  display: flex;
  align-items: center;
  gap: 6px;
}
.collection-meta {
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 800;
  flex-wrap: wrap;
}
.collection-meta small,
.collection-state {
  font-size: 11px;
}
.collection-nation {
  letter-spacing: 0.04em;
}
.awards .collection-grid .collection-nation img {
  width: 24px;
  height: 17px;
  aspect-ratio: auto;
  object-fit: contain;
  filter: none;
  opacity: 1;
}
.collection-grid h3 {
  font-size: clamp(14px, 10cqi, 17px);
  font-family: Arial, sans-serif;
  font-weight: 700;
  line-height: 1.25;
}
.collection-grid p {
  color: var(--muted-ink);
  font-size: 13px;
  line-height: 1.45;
  font-weight: 600;
}
.collection-state {
  margin-top: auto;
  padding-top: 8px;
}
.awards .collection-grid article:not(.locked) .collection-state {
  color: var(--green-ink);
}
@container (min-width: 380px) {
  .collection-grid {
    --columns: 2;
  }
}
@container (min-width: 590px) {
  .collection-grid {
    --columns: 3;
  }
}
@container (min-width: 780px) {
  .collection-grid {
    --columns: 4;
  }
}
@container (min-width: 1160px) {
  .collection-grid {
    --columns: 6;
  }
}
.awards article.locked {
  background: var(--surface-muted);
}
.awards article img {
  width: 80px;
  aspect-ratio: 1;
}
.locked img {
  filter: grayscale(1);
  opacity: 0.68;
}
.awards article small {
  font-weight: 700;
}
.awards progress {
  appearance: none;
  width: 100%;
  height: 9px;
  overflow: hidden;
  border: none;
  border-radius: 8px;
  background: var(--line);
  margin-top: auto;
}
progress::-webkit-progress-bar {
  background: var(--line);
}
progress::-webkit-progress-value {
  background: var(--green-ink);
}
progress::-moz-progress-bar {
  background: var(--green-ink);
}
.awards .toggle {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  padding: 8px;
}
.toggle span {
  display: flex;
  align-items: center;
  background: var(--muted-ink);
  width: 36px;
  height: 21px;
  padding: 3px;
  border-radius: 18px;
}
.toggle span:before {
  content: '';
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--surface);
}
.awards .toggle[aria-checked='true'] {
  background: var(--surface-success);
  color: var(--green-ink);
}
.toggle[aria-checked='true'] span {
  background: var(--green-ink);
  justify-content: flex-end;
}
.awards .save-error {
  position: fixed;
  bottom: 24px;
  right: 16px;
  background: var(--surface-red);
  color: var(--red-ink);
  border: var(--stroke-control);
  padding: 12px;
  z-index: 100;
}
@media (max-width: 760px) {
  .career-row {
    flex-direction: column;
    align-items: stretch;
  }
  .totals {
    justify-content: space-around;
    gap: 8px;
  }
  .showcase {
    border-left: none;
    border-top: var(--stroke-data);
    padding: 14px;
  }
  .medals {
    font-size: 12px;
    gap: 6px;
  }
  .awards nav button {
    flex: auto;
    padding: 8px 12px;
  }
}
</style>
