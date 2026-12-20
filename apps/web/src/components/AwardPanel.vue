<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { awardBook, garage, saved } from '@f1/shared'
import { request } from '../services/api'
import { identitySession } from '../services/identity'
const props = defineProps<{ mode: 'notice' | 'summary' | 'full'; person?: string | undefined }>()
const book = ref<ReturnType<typeof awardBook.parse>>(),
  collection = ref<ReturnType<typeof garage.parse>>()
const tab = ref('全部'),
  page = ref(1),
  pins = ref<string[]>([]),
  title = ref(''),
  message = ref(''),
  dismissed = ref(false),
  busy = ref(false)
const groups = ['全部', '生涯', '精准', '每日', '竞技', '历史', '隐藏', '图鉴']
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
  dismissed.value = false
  try {
    const result = props.person
      ? await request('/v3/profiles/' + encodeURIComponent(props.person) + '/showcase', awardBook)
      : await request('/v3/me/achievements/sync', awardBook, { method: 'POST', body: '{}' })
    if (token !== generation) return
    book.value = result
    pins.value = [...result.pins]
    title.value = result.title ?? ''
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
async function save(ack = false) {
  if (busy.value) return
  busy.value = true
  try {
    await request(ack ? '/v3/me/achievement-notices/ack' : '/v3/me/showcase', saved, {
      method: ack ? 'POST' : 'PUT',
      body: JSON.stringify(
        ack
          ? {
              badges: fresh.value.map((a) => a.id),
              drivers: book.value?.newDrivers.map((d) => d.id),
            }
          : { pins: pins.value, title: title.value || null },
      ),
    })
    if (ack) dismissed.value = true
    else {
      await load()
      message.value = '展示已更新'
    }
  } catch {
    message.value = '保存失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section v-if="book" class="awards" aria-label="生涯成就">
    <div
      v-if="!person && !dismissed && (fresh.length || book.newDrivers.length)"
      class="notice"
      role="status"
    >
      <strong v-if="fresh.length"
        >新成就 ·
        {{ fresh.length > 3 ? fresh.length + ' 枚徽章' : fresh.map((a) => a.name).join('、') }} +{{
          fresh.reduce((s, a) => s + a.ap, 0)
        }}
        AP</strong
      >
      <span v-if="book.newDrivers.length"
        >新收录 ·
        {{
          book.newDrivers.length > 2
            ? book.newDrivers.length + ' 位车手'
            : book.newDrivers.map((d) => d.name).join('、')
        }}</span
      >
      <RouterLink v-if="mode !== 'full'" to="/achievements">查看生涯</RouterLink>
      <button :disabled="busy" @click="save(true)">知道了</button>
    </div>
    <template v-if="mode !== 'notice'">
      <header>
        <div>
          <small>CAREER / {{ ap }} AP</small>
          <h2>生涯成就 · {{ count }} / 70</h2>
          <strong v-if="wearing">称号 · {{ wearing }}</strong>
        </div>
        <div v-if="mode === 'summary'" class="medals">
          <figure v-for="a in display" :key="a.id">
            <img :src="'/badges/' + a.id + '.svg'" alt="" />
            <figcaption>{{ a.name }}</figcaption>
          </figure>
        </div>
        <RouterLink v-if="mode === 'summary' && !person" to="/achievements"
          >成就与车手图鉴 →</RouterLink
        >
      </header>
      <progress :value="count" max="70" aria-label="成就完成度" />
    </template>
    <template v-if="mode === 'full'">
      <div class="controls">
        <label
          >佩戴称号
          <select v-model="title">
            <option value="">不佩戴</option>
            <option v-for="a in unlocked.filter((a) => a.title)" :key="a.id" :value="a.id">
              {{ a.title }}
            </option>
          </select></label
        >
        <button :disabled="busy" @click="save()">保存展示 · {{ pins.length }} / 3</button
        ><small>未选择时自动展示最近解锁的三枚</small>
      </div>
      <nav>
        <button v-for="g in groups" :key="g" :aria-pressed="tab === g" @click="chooseTab(g)">
          {{ g }}
        </button>
      </nav>
      <template v-if="tab === '图鉴'">
        <template v-if="collection"
          ><h2>车手图鉴 · {{ collection.collected }} / {{ collection.total }}</h2>
          <div class="grid">
            <article v-for="(d, i) in collection.rows" :key="i" :class="{ locked: !d.collected }">
              <small>{{ d.collected ? '✓ 已收录' : '尚未收录' }} · 首秀 {{ d.year ?? '?' }}</small>
              <h3>{{ d.name }}</h3>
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
      <div v-else class="grid">
        <article v-for="a in shown" :key="a.id" :class="{ locked: !a.earned }">
          <small>{{ a.tier }} · {{ a.ap }} AP</small>
          <img
            :src="'/badges/' + (!a.earned && a.id.startsWith('S') ? 'lock' : a.id) + '.svg'"
            alt=""
          />
          <h3>{{ a.name }}</h3>
          <p>{{ a.condition }}</p>
          <small v-if="a.title">称号 · {{ a.title }}</small>
          <label v-if="a.earned"
            ><input
              v-model="pins"
              type="checkbox"
              :value="a.id"
              :disabled="pins.length >= 3 && !pins.includes(a.id)"
            />
            已解锁 · 主页展示</label
          >
          <template v-else-if="!a.id.startsWith('S')"
            ><progress :value="a.value" :max="a.target" :aria-label="a.name" />{{ a.value }} /
            {{ a.target }}</template
          >
        </article>
      </div>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
  <p v-else-if="mode === 'full'" role="status">
    {{ message || '正在读取生涯…' }} <button v-if="message" @click="load">重试</button>
  </p>
</template>
<style scoped>
.awards {
  color: #161c32;
  text-align: left;
  overflow-wrap: anywhere;
}
header,
nav,
.controls,
.medals,
.notice {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin: 12px 0;
}
header,
.notice {
  padding: 18px;
  background: #151b30;
  color: white;
  border-left: 6px solid #e10600;
  justify-content: space-between;
  border-radius: 0 18px 0 0;
}
a {
  color: inherit;
  text-decoration: underline;
}
h2,
h3,
p,
figure {
  margin: 4px 0;
}
figure {
  font-size: 12px;
  text-align: center;
}
button,
select {
  color: #141b30;
  background: white;
  border: 2px solid #141b30;
  border-radius: 8px;
  padding: 9px 14px;
  font-weight: 700;
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
}
button[aria-pressed='true'],
.controls button {
  background: #ba120c;
  color: white;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  gap: 14px;
}
article {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding: 16px;
  background: #fff7df;
  border: 2px solid #141b30;
  border-radius: 18px 4px;
  box-shadow: 0 4px #141b30;
}
article label {
  margin-top: auto;
  cursor: pointer;
}
.locked {
  background: #f4f4f4;
}
.locked img {
  filter: grayscale(1);
  opacity: 0.58;
}
progress {
  width: 100%;
  accent-color: #ce170e;
  height: 10px;
}
img {
  width: 116px;
  display: block;
  margin: auto;
}
figure img {
  width: 70px;
}
small {
  font-weight: 800;
  letter-spacing: 0.05em;
}
</style>
