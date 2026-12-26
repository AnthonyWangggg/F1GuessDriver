<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import {
  encodeRoomPool,
  type RoomCatalog,
  type RoomCommand,
  type RoomRules,
  type RoomView,
  type PublicDriver,
} from '@f1/shared'
import AppHeader from '../components/layout/AppHeader.vue'
import AppFooter from '../components/layout/AppFooter.vue'
import RoomEditor from '../components/game/RoomEditor.vue'
import DriverSearch from '../components/game/DriverSearch.vue'
import GuessTable from '../components/game/GuessTable.vue'
import { command, getCatalog, initRooms, listRooms } from '../services/rooms'
import { ApiError } from '../services/api'
import { driverName, englishName } from '../services/display'
const route = useRoute(),
  router = useRouter()
const code = computed(() => String(route.params.code ?? '').toUpperCase())
const room = ref<RoomView>(),
  catalog = ref<RoomCatalog>(),
  rooms = ref<Awaited<ReturnType<typeof listRooms>>>([])
const search = ref(''),
  joinCode = ref(''),
  password = ref(''),
  available = ref(false),
  editing = ref(false),
  busy = ref(false),
  loading = ref(true),
  error = ref(''),
  connection = ref(''),
  copied = ref(false),
  selected = ref<PublicDriver | null>(null)
const host = computed(() => room.value?.role === 'host'),
  watcher = computed(() => room.value?.role === 'watch')
const filtered = computed(() =>
  rooms.value.filter(
    (r) =>
      (!available.value || (!r.occupied && !r.playing)) &&
      (r.name.toLowerCase().includes(search.value.trim().toLowerCase()) ||
        r.code.includes(search.value.trim().toUpperCase())),
  ),
)
const roster = computed(() => {
  const ids = new Set(room.value?.rules.pool)
  return catalog.value?.entries.filter((e) => ids.has(e.driver.id)) ?? []
})
const countdown = ref(0),
  idleTime = ref(0)
const canGuess = computed(
  () =>
    room.value?.phase === 'racing' &&
    !watcher.value &&
    countdown.value > 0 &&
    room.value.guesses.length < room.value.rules.attempts,
)
let received = 0,
  serial = 0,
  running = false
let timer: ReturnType<typeof setInterval>, clock: ReturnType<typeof setInterval>
function updateTime() {
  const r = room.value
  if (!r) return
  const now = r.now + Date.now() - received
  countdown.value = Math.max(0, Math.ceil((r.deadline - now) / 1000))
  idleTime.value = Math.max(0, Math.ceil((r.idleUntil - now) / 1000))
}
function install(r: RoomView) {
  if (r.round !== room.value?.round) selected.value = null
  room.value = r
  received = Date.now()
  updateTime()
  connection.value = ''
}
function clear() {
  room.value = undefined
  editing.value = false
  password.value = ''
  selected.value = null
  copied.value = false
  serial++
}
function report(e: unknown) {
  error.value = (e as Error).message
  if (e instanceof ApiError && ['ROOM_LEFT', 'ROOM_GONE'].includes(e.code)) clear()
}
async function refresh() {
  if (busy.value || running || (!room.value && editing.value)) return
  running = true
  const token = serial
  try {
    if (!code.value) {
      const data = await listRooms('')
      if (token === serial) rooms.value = data
    } else if (room.value) {
      const data = await command({ action: 'sync', code: code.value })
      if (token === serial && 'role' in data) install(data)
    }
    if (token === serial) connection.value = ''
  } catch (e) {
    if (token === serial) {
      if (e instanceof ApiError && ['ROOM_GONE', 'ROOM_LEFT'].includes(e.code)) report(e)
      else connection.value = '暂时无法同步，正在重连…'
    }
  } finally {
    running = false
  }
}
async function load() {
  const token = ++serial
  loading.value = true
  error.value = ''
  connection.value = ''
  try {
    await initRooms()
    if (token !== serial) return
    if (code.value) {
      if (!/^[A-F0-9]{8}$/.test(code.value)) throw new Error('房间码格式不正确。')
      if (!room.value) {
        try {
          const data = await command({ action: 'sync', code: code.value })
          if (token === serial && 'role' in data) install(data)
        } catch (e) {
          if (!(e instanceof ApiError && e.code === 'ROOM_LEFT')) throw e
        }
      }
      if (room.value && catalog.value?.version !== room.value.version) {
        const data = await getCatalog(room.value.version)
        if (token === serial) catalog.value = data
      }
    } else await refresh()
  } catch (e) {
    if (token === serial) report(e)
  } finally {
    loading.value = false
  }
}
async function send(body: RoomCommand) {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  serial++
  try {
    const data = await command(body)
    if ('role' in data) {
      install(data)
      if (body.action === 'create' || body.action === 'join' || body.action === 'edit') {
        password.value = ''
        editing.value = false
        if (code.value !== data.code) await router.push('/rooms/' + data.code)
        else if (catalog.value?.version !== data.version)
          catalog.value = await getCatalog(data.version)
      }
    }
    if (body.action === 'guess') selected.value = null
    return true
  } catch (e) {
    report(e)
    return false
  } finally {
    busy.value = false
  }
}
function action(name: 'ready' | 'unready' | 'reset' | 'finish' | 'start') {
  const r = room.value
  if (!r || (name === 'finish' && !window.confirm('确认结束无限赛制并结算当前比分？'))) return
  void send({ action: name, code: r.code, revision: r.revision })
}
function join(watch: boolean) {
  void send({ action: 'join', code: code.value, watch, password: password.value })
}
function submit() {
  if (selected.value && canGuess.value && room.value)
    void send({
      action: 'guess',
      code: code.value,
      driver: selected.value.id,
      round: room.value.round,
    })
}
function surrender() {
  const r = room.value
  if (r && window.confirm('确认投降本局？对手将赢得这一局。'))
    void send({ action: 'surrender', code: r.code, round: r.round })
}
async function editor() {
  busy.value = true
  error.value = ''
  try {
    catalog.value = await getCatalog(room.value?.version)
    editing.value = true
  } catch (e) {
    report(e)
  } finally {
    busy.value = false
  }
}
function save(selection: RoomRules, password?: string) {
  if (!catalog.value) return
  const rules = { ...selection, pool: encodeRoomPool(selection.pool, catalog.value) }
  const r = room.value
  if (r) void send({ action: 'edit', rules, code: r.code, password, revision: r.revision })
  else if (catalog.value)
    void send({ action: 'create', rules, password: password ?? '', version: catalog.value.version })
}
async function share(link: boolean) {
  try {
    await navigator.clipboard.writeText(
      link ? new URL('/rooms/' + code.value, location.origin).href : code.value,
    )
    copied.value = true
    setTimeout(() => (copied.value = false), 2200)
  } catch {
    error.value = '无法访问剪贴板，请手动复制房间码。'
  }
}
async function leave() {
  if (busy.value) return false
  if (!room.value) return true
  if (host.value && !window.confirm('离开将解散房间，所有玩家和观众都会退出。确认解散吗？'))
    return false
  if (
    !host.value &&
    !watcher.value &&
    ['racing', 'interval'].includes(room.value.phase) &&
    !window.confirm('离开会放弃本场比赛。确认退出吗？')
  )
    return false
  if (!(await send({ action: 'leave', code: room.value.code }))) return false
  clear()
  return true
}
function closing(e: BeforeUnloadEvent) {
  if (host.value) {
    e.preventDefault()
    e.returnValue = true
  }
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate((to) =>
  String(to.params.code ?? '').toUpperCase() === room.value?.code ||
  to.params.code === route.params.code
    ? true
    : leave(),
)
watch(code, load)
onMounted(() => {
  window.addEventListener('beforeunload', closing)
  void load()
  timer = setInterval(() => {
    if (!loading.value) void refresh()
  }, 2000)
  clock = setInterval(updateTime, 250)
})
onBeforeUnmount(() => {
  serial++
  clearInterval(timer)
  clearInterval(clock)
  window.removeEventListener('beforeunload', closing)
})
</script>
<template>
  <AppHeader />
  <main id="main-content" class="shell rooms">
    <div class="bar">
      <div>
        <p class="eyebrow">CUSTOM RACE / 1 VS 1</p>
        <h1>
          {{
            editing
              ? room
                ? '修改房间'
                : '创建房间'
              : (room?.rules.name ?? (code ? '加入房间' : '自定义房间'))
          }}
        </h1>
      </div>
      <button
        v-if="!code && !editing"
        class="button primary"
        :disabled="busy || loading"
        @click="editor"
      >
        创建房间
      </button>
      <RouterLink v-if="code" class="button secondary" to="/rooms">{{
        host ? '解散房间' : room ? '退出房间' : '返回大厅'
      }}</RouterLink>
    </div>
    <p>双人同题 · 先猜中者获胜 · 只计车手收藏，不计积分与成就</p>
    <p v-if="error || connection" role="alert" class="warning">
      {{ error || connection }} <button v-if="!editing" @click="load">刷新</button>
    </p>
    <p v-if="loading" role="status">正在连接围场…</p>
    <RoomEditor
      v-else-if="editing && catalog"
      :catalog="catalog"
      :room="room"
      :busy="busy"
      @refresh="catalog = $event"
      @submit="save"
      @cancel="editing = false"
    />
    <template v-else-if="!code">
      <section class="room-panel">
        <div class="bar">
          <h2>游戏大厅 · {{ filtered.length }}</h2>
          <form
            class="tools"
            @submit.prevent="router.push('/rooms/' + joinCode.trim().toUpperCase())"
          >
            <input
              required
              v-model="joinCode"
              aria-label="房间码"
              maxlength="8"
              pattern="[a-fA-F0-9]{8}"
              placeholder="输入 8 位房间码"
            /><button class="button primary">前往房间</button>
          </form>
        </div>
        <div class="tools">
          <input
            type="search"
            maxlength="64"
            v-model="search"
            placeholder="搜索房间名或房间号"
            aria-label="搜索房间"
          /><label><input v-model="available" type="checkbox" /> 仅看可加入</label>
        </div>
        <article v-for="card in filtered" :key="card.code" class="item">
          <div>
            <small
              >{{ card.code }} · {{ card.locked ? '需要密码' : '免密' }} ·
              {{ card.playing ? '比赛中或已结算' : card.occupied ? '已满' : '等待加入' }}</small
            >
            <h3>{{ card.name }}</h3>
            <p>
              {{ card.host }} · {{ card.poolName }} {{ card.size }} 人 ·
              {{ card.bestOf ? 'BO' + card.bestOf : '无限' }} · {{ card.attempts }} 次 /
              {{ card.seconds }} 秒
            </p>
            <small
              >席位 {{ card.occupied ? 2 : 1 }} / 2 ·
              {{ card.spectators ? card.watching + ' 人观战' : '不开放观战' }}</small
            >
          </div>
          <RouterLink
            v-if="card.mine || (!card.occupied && !card.playing) || card.spectators"
            class="button secondary"
            :to="'/rooms/' + card.code"
            >{{
              card.mine ? '返回房间' : card.occupied || card.playing ? '前往观战' : '加入房间'
            }}</RouterLink
          >
        </article>
        <p v-if="!filtered.length && !connection" class="empty">当前没有符合条件的房间</p>
      </section>
    </template>
    <section v-else-if="!room" class="room-panel access">
      <p class="eyebrow">ROOM / {{ code }}</p>
      <h2>选择入场方式</h2>
      <form @submit.prevent="join(false)">
        <input
          v-model="password"
          type="password"
          maxlength="64"
          autocomplete="off"
          aria-label="房间密码"
          placeholder="房间密码（免密请留空）"
        />
        <div class="tools">
          <button class="button primary" :disabled="busy">加入比赛</button
          ><button type="button" class="button secondary" :disabled="busy" @click="join(true)">
            进入观战
          </button>
        </div>
      </form>
    </section>
    <template v-else>
      <section class="room-panel">
        <div class="bar">
          <h2>房间码 {{ room.code }}</h2>
          <div class="tools">
            <button @click="share(false)">复制房间码</button
            ><button @click="share(true)">复制邀请链接</button
            ><span v-if="copied" role="status">已复制</span>
          </div>
        </div>
        <div class="tools">
          <b>{{ host ? '房主' : watcher ? '观众' : '挑战者' }}</b
          ><span
            >{{ room.rules.bestOf ? 'BO' + room.rules.bestOf : '无限' }} · 每局
            {{ room.rules.attempts }} 次 / {{ room.rules.seconds }} 秒 ·
            {{ room.locked ? '有密码' : '免密' }} ·
            {{ room.rules.spectators ? '允许观战' : '禁止观战' }}</span
          >
        </div>
        <details>
          <summary>{{ room.rules.poolName }} · {{ room.rules.pool.length }} 位候选车手</summary>
          <div class="roster">
            <span v-for="e in roster" :key="e.driver.id"
              >{{ englishName(e.driver) }} · {{ driverName(e.driver) }}</span
            >
          </div>
        </details>
        <div class="scoreboard">
          <div v-for="(p, i) in [room.host, room.guest]" :key="i">
            <small>{{ i ? '挑战者' : '房主' }} · {{ room.colors[i]?.length }} 次猜测</small>
            <h3>{{ p?.name ?? '等待加入' }}</h3>
            <strong>{{ room.wins[i] }}</strong>
            <span v-if="p && p.remaining < 50000"
              >重连中 · {{ Math.ceil(p.remaining / 1000) }} 秒</span
            >
            <button
              v-if="host && i && p && room.phase === 'waiting'"
              @click="send({ action: 'kick', code, member: p.id })"
            >
              移出选手
            </button>
          </div>
        </div>
        <div v-if="room.message" role="status">
          <strong>{{ room.message }}</strong>
        </div>
        <div v-if="room.answer" class="result">
          第 {{ room.number }} 局答案 · {{ englishName(room.answer) }} {{ driverName(room.answer) }}
        </div>
        <div class="bar" v-if="room.phase === 'waiting'">
          <p>
            {{
              !room.guest
                ? '分享房间码，邀请另一位玩家。'
                : room.ready
                  ? '挑战者已准备'
                  : '等待挑战者准备'
            }}
          </p>
          <div v-if="host" class="tools">
            <button @click="editor" :disabled="busy">修改设置</button
            ><button
              class="button primary"
              @click="action('start')"
              :disabled="busy || !room.ready"
            >
              开始比赛
            </button>
          </div>
          <button
            v-else-if="!watcher"
            class="button primary"
            :disabled="busy"
            @click="action(room.ready ? 'unready' : 'ready')"
          >
            {{ room.ready ? '取消准备' : '准备' }}
          </button>
        </div>
        <div class="bar" v-if="room.phase === 'interval'">
          <p>{{ countdown ? '下一局 · ' + countdown + ' 秒' : '等待双方恢复连接' }}</p>
          <button
            v-if="host && !room.rules.bestOf"
            class="button primary"
            @click="action('finish')"
          >
            结束整场
          </button>
        </div>
        <div v-if="room.phase === 'finished'" class="bar">
          <h2>
            本场结束 ·
            {{
              room.wins[0] === room.wins[1]
                ? '平局'
                : (room.wins[0] > room.wins[1] ? room.host.name : (room.guest?.name ?? '挑战者')) +
                  ' 获胜'
            }}
          </h2>
          <button v-if="host" class="button primary" @click="action('reset')">再来一场</button>
        </div>
        <div
          v-if="host && ['waiting', 'finished'].includes(room.phase) && idleTime < 120"
          class="tools"
        >
          房间将在 {{ idleTime }} 秒后到期<button @click="send({ action: 'extend', code })">
            续期 30 分钟
          </button>
        </div>
        <details v-if="room.rules.spectators">
          <summary>观众 · {{ room.watchers.length }}</summary>
          <div v-for="m in room.watchers" :key="m.id" class="tools">
            {{ m.name
            }}<button v-if="host" @click="send({ action: 'kick', code, member: m.id })">
              移出观众
            </button>
          </div>
        </details>
      </section>
      <div v-if="room.phase !== 'waiting'" class="duel-grid">
        <section v-if="room.phase === 'racing'" class="room-panel">
          <div class="bar">
            <h2>第 {{ room.number }} 局 {{ room.decider ? '· 决胜局' : '' }}</h2>
            <strong class="timer">{{ countdown }} 秒</strong>
          </div>
          <form v-if="!watcher" @submit.prevent="submit">
            <DriverSearch
              :key="room.round"
              v-model="selected"
              :version="room.version"
              :guessed-ids="room.guesses.map((g) => g.driver.id)"
              :disabled="!canGuess"
              @confirm="submit"
            />
            <div class="tools">
              <button class="button primary" :disabled="busy || !canGuess || !selected">
                提交猜测</button
              ><button type="button" class="button secondary" @click="surrender" :disabled="busy">
                投降本局</button
              ><span>剩余 {{ room.rules.attempts - room.guesses.length }} 次</span>
            </div>
          </form>
        </section>
        <template v-for="(list, i) in room.colors" :key="i"
          ><section v-if="watcher || i === (host ? 1 : 0)" class="room-panel opponent-progress">
            <div class="bar">
              <h3>{{ watcher ? (i ? '挑战者' : '房主') + '的猜测进度' : '对手猜测进度' }}</h3>
              <b role="status">{{ list.length }} / {{ room.rules.attempts }} 次</b>
            </div>
            <progress
              :value="list.length"
              :max="room.rules.attempts"
              aria-label="已猜次数"
            ></progress>
            <div class="feedback keys">
              <b
                v-for="key in ['国籍', '首秀', '车队', '世冠', '胜场', '领奖台', '起步', '杆位']"
                :key="key"
                >{{ key }}</b
              >
            </div>
            <small v-if="!list.length">等待首次猜测</small>
            <div class="color-list">
              <div
                class="feedback"
                v-for="(row, n) in [...list].reverse()"
                :key="list.length - n"
                :aria-label="'第' + (list.length - n) + '次猜测'"
              >
                <span v-for="(color, j) in row" :key="j" :class="color">{{
                  color === 'correct'
                    ? '✓'
                    : color === 'partial'
                      ? '≈'
                      : color === 'wrong'
                        ? '×'
                        : '?'
                }}</span>
              </div>
            </div>
          </section></template
        >
      </div>
      <GuessTable
        v-if="!watcher && room.phase !== 'waiting' && catalog"
        :key="room.round"
        :game-id="room.round"
        :timeline-source="{ roomCode: code }"
        :guesses="room.guesses"
        :constructors="catalog.teams"
        rules-version="v3"
        :reveal-attempt="room.guesses.length"
        :ended="room.phase !== 'racing'"
      />
    </template>
    <details class="room-panel">
      <summary>自定义房间规则</summary>
      <p>
        双方猜同一位车手，可用全部合资格车手试探。先猜中得一分，投降判负。时间到或双方次数耗尽为平局，不计分。连续三次平局后进入决胜局，仍无人猜中则依次比较最佳匹配度、达到该匹配度所需次数、总匹配度和赛前随机顺位。
      </p>
      <p>
        有限赛制先赢过半者获胜。无限赛制由房主在局间结束。房主主动离开会解散房间，断线后有 60
        秒重连，计时继续。挑战者主动离开或重连超时视为弃权。仅猜中者可获得收藏。
      </p>
    </details>
  </main>
  <AppFooter />
</template>
<style>
.rooms {
  padding-block: 32px 64px;
  display: grid;
  gap: 18px;
  grid-template-columns: minmax(0, 1fr);
}
.rooms .bar,
.rooms .item,
.rooms .tools {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.rooms .bar,
.rooms .item {
  justify-content: space-between;
}
.rooms h1 {
  font-size: clamp(30px, 4vw, 54px);
  overflow-wrap: anywhere;
}
.rooms h2 {
  font-size: 22px;
}
.rooms p,
.rooms h2,
.rooms h3 {
  margin: 0;
  overflow-wrap: anywhere;
}
.rooms p:not(.eyebrow),
.rooms small {
  color: var(--muted-ink);
  line-height: 1.7;
}
.rooms .room-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  padding: clamp(16px, 2.5vw, 30px);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 20px;
}
.rooms .room-panel details {
  border-block: 1px solid var(--line);
  padding-block: 12px;
}
.rooms summary {
  cursor: pointer;
  font-weight: 800;
}
.rooms .room-panel details[open] > summary {
  margin-bottom: 12px;
}
.rooms .item {
  background: var(--surface-muted);
  padding: 16px;
  border-radius: 15px;
  overflow-wrap: anywhere;
}
.rooms .item h3 {
  margin-block: 6px;
}
.rooms
  .room-panel
  :is(button:not(.button, .search-clear, [aria-haspopup]), .tools input:not([type='checkbox'])) {
  background: var(--surface-muted);
  border-radius: 12px;
  color: var(--ink);
  border: 1px solid transparent;
  font-weight: 700;
  padding: 9px 13px;
  min-height: 40px;
}
.rooms .room-panel .setting .tools button[aria-pressed='true'],
.rooms .room-panel button:not(.button):hover {
  background: var(--surface-red);
  border-color: var(--red-ink);
  color: var(--red-ink);
}
.rooms .room-panel input:not([type='checkbox']) {
  max-width: 100%;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-muted);
  color: var(--ink);
}
.rooms .settings input:not([type='checkbox']) {
  width: 100%;
  margin-top: 6px;
}
.rooms .tools input[type='number'] {
  width: 96px;
}
.rooms input[type='checkbox'] {
  accent-color: var(--racing-red);
  width: 18px;
  height: 18px;
  vertical-align: middle;
}
.rooms .room-panel form {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
}
.rooms .warning,
.rooms [role='alert'] {
  color: var(--red-ink);
  font-weight: bold;
}
.rooms .scoreboard {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.rooms .scoreboard > div {
  display: grid;
  gap: 6px;
  background: var(--surface-blue);
  border-radius: 14px;
  padding: 14px;
}
.rooms .scoreboard > div:first-child {
  background: var(--surface-red);
}
.rooms .scoreboard h3 {
  font-size: clamp(13px, 2vw, 20px);
  word-break: break-all;
}
.rooms .scoreboard strong,
.rooms .timer {
  font-weight: 900;
  font-size: 32px;
  font-variant-numeric: tabular-nums;
}
.rooms .timer {
  color: var(--red-ink);
}
.rooms .result {
  padding: 16px;
  border-left: 4px solid var(--red-ink);
  background: var(--surface-muted);
}
.rooms .roster {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
  max-height: 240px;
  overflow: auto;
}
.rooms .duel-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}
.rooms .duel-grid > :only-child {
  grid-column: 1/-1;
}
.rooms .room-panel.opponent-progress {
  gap: 10px;
}
.rooms .opponent-progress progress {
  width: 100%;
  height: 8px;
  accent-color: var(--red-ink);
}
.rooms .feedback.keys {
  font-size: clamp(10px, 1.2vw, 13px);
  text-align: center;
  white-space: nowrap;
  color: var(--muted-ink);
}
@media (max-width: 900px) {
  .rooms .duel-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .rooms .feedback {
    gap: 2px;
  }
  .rooms .opponent-progress {
    padding: 14px;
  }
}
.rooms .color-list {
  max-height: 165px;
  overflow: auto;
}
.rooms .feedback {
  display: grid;

  gap: 5px;
  margin-bottom: 4px;
  grid-template-columns: repeat(8, minmax(0, 1fr));
}
.rooms .feedback span {
  padding: 6px;
  text-align: center;
  border-radius: 8px;
  background: var(--guess-wrong);
  color: white;
}
.rooms .feedback .correct {
  background: var(--guess-correct);
}
.rooms .feedback .partial {
  background: var(--guess-partial);
  color: #121829;
}
.rooms .empty {
  text-align: center;
  padding: 36px;
}
.rooms .access {
  max-width: 540px;
}
</style>
