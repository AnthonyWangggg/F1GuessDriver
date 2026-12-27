<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import {
  encodeRoomPool,
  type RoomCatalog,
  type RoomCommand,
  type SubmittedRules,
  type FairFilters,
  type RoomView,
  type PublicDriver,
} from '@f1/shared'
import AppHeader from '../components/layout/AppHeader.vue'
import AppFooter from '../components/layout/AppFooter.vue'
import RaceDialog from '../components/common/RaceDialog.vue'
import RoomConfirm from '../components/common/RoomConfirm.vue'
import RoomResult from '../components/game/RoomResult.vue'
import RoomEditor from '../components/game/RoomEditor.vue'
import DriverSearch from '../components/game/DriverSearch.vue'
import GuessTable from '../components/game/GuessTable.vue'
import { command, getCatalog, initRooms, listRooms } from '../services/rooms'
import { ApiError } from '../services/api'
import { nationalityDisplay } from '../config/nationalities'
import { constructorName } from '../services/display'
const route = useRoute(),
  router = useRouter()
const code = computed(() => String(route.params.code ?? '').toUpperCase())
const room = ref<RoomView>(),
  catalog = ref<RoomCatalog>(),
  rooms = ref<Awaited<ReturnType<typeof listRooms>>>([])
const modes = ['全部', '公平对战', '自选题库'] as const
const mode = ref<(typeof modes)[number]>('全部')
function scope(f: FairFilters) {
  const parts = [{ all: '历史困难', normal: '普通', beginner: '新手' }[f.preset]]
  if (f.country.length) parts.push(f.country.map((c) => nationalityDisplay(c).label).join('、'))
  if (f.team.length)
    parts.push(f.team.map((t) => constructorName(t, catalog.value?.teams[t] ?? t)).join('、'))
  for (const [key, label] of [
    ['years', '参赛年份'],
    ['starts', '起步'],
    ['wins', '分站冠军'],
    ['titles', '世界冠军'],
  ] as const) {
    const [min, max] = f[key]
    if (min !== null || max !== null)
      parts.push(
        label +
          ' ' +
          (max === null
            ? '≥ ' + min
            : min === null
              ? '≤ ' + max
              : min === max
                ? min
                : min + '–' + max),
      )
  }
  return parts.join(' · ')
}
const search = ref(''),
  joinCode = ref(''),
  password = ref(''),
  available = ref(false),
  editing = ref(false),
  busy = ref(false),
  loading = ref(true),
  error = ref(''),
  connection = ref(''),
  copied = ref(''),
  selected = ref<PublicDriver | null>(null)
const host = computed(() => room.value?.role === 'host'),
  watcher = computed(() => room.value?.role === 'watch')
const filtered = computed(() =>
  rooms.value.filter(
    (r) =>
      (mode.value === '全部' || !!r.fair === (mode.value === '公平对战')) &&
      (!available.value || (!r.occupied && !r.playing)) &&
      (r.name.toLowerCase().includes(search.value.trim().toLowerCase()) ||
        r.code.includes(search.value.trim().toUpperCase())),
  ),
)
const countdown = ref(0),
  idleTime = ref(0)
const remaining = computed(() =>
  room.value ? room.value.rules.attempts - room.value.guesses.length : 0,
)
const padded = (n: number) => String(n).padStart(2, '0')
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
const confirmBox = ref<InstanceType<typeof RoomConfirm>>()
const resultOpen = ref(false)
const admission = ref<{ code: string; watch: boolean }>()
let copyTimer: ReturnType<typeof setTimeout>
function install(r: RoomView) {
  if (r.phase !== room.value?.phase || r.round !== room.value?.round) {
    resultOpen.value = ['interval', 'finished'].includes(r.phase)
    if (room.value?.phase === 'racing' && r.phase !== 'racing') confirmBox.value?.answer()
  }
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
  copied.value = ''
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
          const card = (await listRooms(code.value)).find((c) => c.code === code.value)
          if (token !== serial) return
          if (!card) throw Error('房间不存在或已解散。')
          await enter(card, !!(card.playing || card.occupied) && card.spectators)
          return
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
        admission.value = undefined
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
    if (body.action === 'join' && e instanceof ApiError && e.code === 'ROOM_PASSWORD')
      admission.value = { code: body.code, watch: body.watch }
    report(e)
    return false
  } finally {
    busy.value = false
  }
}
async function action(name: 'ready' | 'unready' | 'reset' | 'finish' | 'start') {
  const r = room.value
  if (
    !r ||
    (name === 'finish' &&
      !(await confirmBox.value?.ask('结束整场比赛？', '按当前比分结算无限赛制。', '确认结束')))
  )
    return
  void send({ action: name, code: r.code, revision: r.revision })
}
function enter(card: (typeof rooms.value)[number], spectate: boolean) {
  error.value = ''
  password.value = ''
  if (card.locked && !card.mine) {
    admission.value = { code: card.code, watch: spectate }
    return
  }
  return send({ action: 'join', code: card.code, watch: spectate, password: '' })
}
function cancelJoin() {
  if (busy.value) return
  admission.value = undefined
  password.value = ''
  error.value = ''
  if (code.value) void router.replace('/rooms')
}
function join() {
  if (admission.value) void send({ action: 'join', ...admission.value, password: password.value })
}
async function kick(member: string) {
  const r = room.value
  if (r && (await confirmBox.value?.ask('移出房间？', '该成员将离开当前房间。', '确认移出')))
    void send({ action: 'kick', code: r.code, member })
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
async function surrender() {
  const r = room.value
  if (
    r &&
    (await confirmBox.value?.ask(
      '确认投降本局？',
      '确认投降当前小局？仅本局判负，整场赛事会按赛程继续。',
      '确认投降本局',
      '取消，继续本局',
    ))
  )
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
function save(selection: SubmittedRules, password?: string) {
  if (!catalog.value) return
  const rules =
    'fair' in selection
      ? selection
      : {
          ...selection,
          pool:
            typeof selection.pool === 'string'
              ? selection.pool
              : encodeRoomPool(selection.pool, catalog.value),
        }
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
    clearTimeout(copyTimer)
    copied.value = link ? '邀请链接已复制' : '房间码已复制'
    copyTimer = setTimeout(() => (copied.value = ''), 3000)
  } catch {
    error.value = '无法访问剪贴板，请手动复制房间码。'
  }
}
async function leave() {
  if (busy.value) return false
  if (!room.value) return true
  const r = room.value
  const approved = host.value
    ? await confirmBox.value?.ask(
        '解散房间？',
        '所有玩家和观众都会退出，房间码将失效。',
        '确认解散',
      )
    : await confirmBox.value?.ask(
        '退出房间？',
        !watcher.value && ['racing', 'interval'].includes(r.phase)
          ? '退出将放弃本场比赛。'
          : '你将返回游戏大厅。',
        '确认退出',
      )
  if (!approved) return false
  if (!room.value) return true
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
  clearTimeout(copyTimer)
  window.removeEventListener('beforeunload', closing)
})
</script>
<template>
  <AppHeader />
  <RoomConfirm ref="confirmBox" />
  <RaceDialog
    v-if="admission"
    open
    :title="admission.watch ? '加入观战' : '加入房间'"
    close-label="关闭密码弹窗"
    @dismiss="cancelJoin"
  >
    <form class="join-password" @submit.prevent="join">
      <label
        >房间 {{ admission.code
        }}<input
          v-model="password"
          required
          maxlength="64"
          type="password"
          autocomplete="off"
          aria-label="房间密码"
          placeholder="输入房间密码"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="points-controls">
        <button type="button" class="button secondary" :disabled="busy" @click="cancelJoin">
          取消</button
        ><button class="button primary" :disabled="busy || !password">
          {{ admission.watch ? '进入观战' : '加入比赛' }}
        </button>
      </div>
    </form></RaceDialog
  >
  <RoomResult
    v-if="room && resultOpen"
    :key="room.round + room.phase"
    :room="room"
    :busy="busy"
    :countdown="countdown"
    @dismiss="resultOpen = false"
    @finish="action('finish')"
    @reset="action('reset')"
    @leave="router.push('/rooms')"
  />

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
              : (room?.rules.name ?? (code ? '加入房间' : '自定义游戏'))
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
    <p v-if="!admission && (error || connection)" role="alert" class="warning">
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
            class="tools join-room"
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
        <div class="tools lobby-filters">
          <div class="mode-filters" role="group" aria-label="筛选题库模式">
            <button v-for="m in modes" :key="m" :aria-pressed="mode === m" @click="mode = m">
              {{ m }}
            </button>
          </div>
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
            <h3 class="tools">
              <span class="mode-tag" :class="{ fair: card.fair }">{{
                card.fair ? '公平对战' : '自选题库'
              }}</span
              >{{ card.name }}
            </h3>
            <p>
              {{ card.host }} · {{ card.bestOf ? 'BO' + card.bestOf : '无限' }} ·
              <span class="limits">{{ card.attempts }} 次 / {{ card.seconds }} 秒</span>
            </p>
            <small
              >席位 {{ card.occupied ? 2 : 1 }} / 2 ·
              {{ card.spectators ? card.watching + ' 人观战' : '不开放观战' }}</small
            >
          </div>
          <div class="tools">
            <RouterLink v-if="card.mine" class="button secondary" :to="'/rooms/' + card.code"
              >返回房间</RouterLink
            >
            <template v-else>
              <button
                v-if="card.spectators"
                class="button secondary"
                :disabled="busy"
                @click="enter(card, true)"
              >
                观战
              </button>
              <button
                v-if="!card.occupied && !card.playing"
                class="button primary"
                :disabled="busy"
                @click="enter(card, false)"
              >
                加入房间
              </button>
            </template>
          </div>
        </article>
        <p v-if="!filtered.length && !connection" class="empty">当前没有符合条件的房间</p>
      </section>
    </template>
    <p v-else-if="!room">
      {{ admission ? '请输入房间密码' : error ? '无法进入房间' : '正在进入房间…' }}
    </p>
    <template v-else>
      <section class="room-panel">
        <div class="bar">
          <h2>房间码 {{ room.code }}</h2>
          <div class="tools copy-actions">
            <button @click="share(false)">复制房间码</button
            ><button @click="share(true)">复制邀请链接</button
            ><span v-if="copied" class="copy-toast" role="status">{{ copied }}</span>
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
        <div class="tools room-scope">
          <span class="mode-tag" :class="{ fair: room.rules.fair }">{{
            room.rules.fair ? '公平对战' : '自选题库'
          }}</span>
          <p v-if="room.phase === 'waiting'">
            {{ room.rules.fair ? scope(room.rules.fair) : '房主已指定候选车手，名单不公开。' }}
          </p>
        </div>
        <div class="scoreboard">
          <div v-for="(p, i) in [room.host, room.guest]" :key="i">
            <small>{{ i ? '挑战者' : '房主' }} · {{ room.colors[i]?.length }} 次猜测</small>
            <h3>{{ p?.name ?? '等待加入' }}</h3>
            <strong>{{ room.wins[i] }}</strong>
            <span v-if="p && p.remaining < 50000"
              >重连中 · {{ Math.ceil(p.remaining / 1000) }} 秒</span
            >
            <button v-if="host && i && p && room.phase === 'waiting'" @click="kick(p.id)">
              移出选手
            </button>
          </div>
        </div>
        <div v-if="room.message && !room.answer" role="status">
          <strong>{{ room.message }}</strong>
        </div>
        <button class="button secondary" v-if="room.answer" @click="resultOpen = true">
          查看{{ room.phase === 'finished' ? '本场' : '本局' }}结果
        </button>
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
          <ul v-if="room.watchers.length" class="spectators">
            <li v-for="m in room.watchers" :key="m.id">
              <img src="/spectator.png" alt="" width="22" height="22" />
              <span>{{ m.name }}</span>
            </li>
          </ul>
          <small v-else>暂无观众</small>
          <details v-if="host && room.watchers.length" class="watch-admin">
            <summary>管理观众</summary>
            <div class="bar" v-for="m in room.watchers" :key="m.id">
              <span>{{ m.name }}</span
              ><button :disabled="busy" :aria-label="'移出观众 ' + m.name" @click="kick(m.id)">
                移出
              </button>
            </div>
          </details>
        </details>
      </section>
      <section v-if="room.phase === 'racing'" class="room-panel round-clock">
        <div class="bar">
          <h2>第 {{ room.number }} 局 {{ room.decider ? '· 决胜局' : '' }}</h2>
          <strong class="timer">{{ countdown }} 秒</strong>
        </div>
      </section>
      <div v-if="room.phase !== 'waiting'" class="duel-grid" :class="{ 'player-grid': !watcher }">
        <section v-if="!watcher" class="room-panel cockpit">
          <div v-if="room.phase === 'racing'" class="attempt-meter">
            <b>剩余猜测</b
            ><progress
              :max="room.rules.attempts"
              :value="remaining"
              aria-label="剩余猜测次数"
            ></progress>
            <strong role="status">{{ padded(remaining) }}/{{ padded(room.rules.attempts) }}</strong>
          </div>
          <form v-if="room.phase === 'racing'" class="guess-controls" @submit.prevent="submit">
            <DriverSearch
              :key="room.round"
              v-model="selected"
              :version="room.version"
              :guessed-ids="room.guesses.map((g) => g.driver.id)"
              :disabled="!canGuess"
              @confirm="submit"
            />
            <button
              class="button primary"
              aria-label="提交猜测"
              :disabled="busy || !canGuess || !selected"
            >
              提交<span>猜测</span>
            </button>
            <button
              type="button"
              class="button secondary"
              aria-label="投降本局"
              @click="surrender"
              :disabled="busy"
            >
              投降<span>本局</span>
            </button>
          </form>
          <GuessTable
            v-if="catalog"
            :key="room.round"
            :game-id="room.round"
            :timeline-source="{ roomCode: code }"
            :guesses="room.guesses"
            :constructors="catalog.teams"
            rules-version="v3"
            :reveal-attempt="room.guesses.length"
            :ended="room.phase !== 'racing'"
          />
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
    </template>
    <details class="room-panel">
      <summary>自定义游戏规则</summary>
      <p>
        公平对战向双方展示相同的抽题条件，候选人数至少为每局猜测次数的 5 倍。自选题库由房主指定至少
        5 名车手，房主可能知道具体名单。
      </p>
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
  .room-panel:where(:not(.cockpit))
  :is(button:not(.button, .clear-search, [aria-haspopup]), .tools input:not([type='checkbox'])) {
  background: var(--surface-muted);
  border-radius: 12px;
  color: var(--ink);
  border: 1px solid transparent;
  font-weight: 700;
  padding: 9px 13px;
  min-height: 40px;
}
.rooms .limits {
  white-space: nowrap;
}
.rooms .mode-filters {
  display: grid;
  grid-template-columns: auto 1fr 1fr;
  gap: 6px;
}
.rooms .lobby-filters input[type='search'] {
  flex: 1 1 190px;
  min-width: 0;
}
.rooms .mode-tag {
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted-ink);
  padding: 5px 9px;
  font-size: 13px;
  font-weight: 800;
  border: 1px solid var(--line);
}
.rooms .mode-tag.fair {
  background: var(--surface-red);
  color: var(--red-ink);
  border-color: transparent;
}
.rooms .room-scope p {
  flex: 1 1 220px;
  font-size: 14px;
}
@media (max-width: 550px) {
  .rooms .mode-filters {
    width: 100%;
  }
  .rooms .room-panel .mode-filters button {
    padding-inline: 2px;
    font-size: 13px;
  }
}
.rooms .room-panel :is(.modes, .trio, .tools, .mode-filters) button[aria-pressed='true'],
.rooms .room-panel:where(:not(.cockpit)) button:not(.button):hover {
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
.rooms .room-panel form.join-room {
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: stretch;
  width: min(100%, 345px);
  gap: 8px;
}
.rooms .join-room input {
  min-width: 0;
}
.rooms .join-room .button {
  white-space: nowrap;
}
@media (max-width: 550px) {
  .rooms .room-panel form.join-room {
    width: 100%;
  }
  .rooms .room-panel .join-room :is(input, .button) {
    font-size: 14px;
    padding-inline: 10px;
  }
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

.rooms .duel-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}
.rooms .spectators {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 0;
  margin: 0;
  list-style: none;
}
.rooms .spectators li {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  gap: 6px;
  padding: 3px 10px 3px 4px;
  background: var(--surface-muted);
  border-radius: 16px;
  font-size: 12px;
  font-weight: 700;
}
.rooms .spectators span {
  overflow-wrap: anywhere;
}
.rooms .spectators img {
  border-radius: 50%;
  flex: none;
}
.rooms .room-panel .watch-admin {
  margin-top: 10px;
  border: 0;
  padding: 0;
  font-size: 13px;
  color: var(--muted-ink);
}
.rooms .watch-admin .bar {
  margin-top: 6px;
  overflow-wrap: anywhere;
}
.rooms .round-clock {
  padding-block: 14px;
}
.rooms .round-clock h2 {
  font-weight: 900;
}
.rooms .player-grid {
  grid-template-columns: minmax(0, 1fr) minmax(350px, 33%);
}
.rooms .attempt-meter {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 14px;
}
.rooms .attempt-meter strong {
  font-size: 19px;
  font-variant-numeric: tabular-nums;
}
.rooms .attempt-meter progress {
  min-width: 0;
  flex: 1;
  height: 10px;
  border-radius: 8px;
  overflow: hidden;
  border: none;
  appearance: none;
  background: var(--surface-muted);
}
.rooms .attempt-meter progress::-webkit-progress-bar {
  background: var(--surface-muted);
}
.rooms .attempt-meter progress::-webkit-progress-value {
  background: var(--red-ink);
  border-radius: 8px;
}
.rooms .attempt-meter progress::-moz-progress-bar {
  background: var(--red-ink);
}
.rooms .guess-controls .clear-search {
  min-height: 0;
  min-width: 0;
  width: 32px;
  height: 32px;
  padding: 6px;
  display: grid;
  place-items: center;
}
.rooms .guess-controls .clear-search svg {
  width: 17px;
  height: 17px;
}
.rooms .cockpit .guess-controls {
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: start;
  gap: 9px;
}
.rooms .guess-controls .button {
  height: 46px;
  min-height: 46px;
  padding: 0 14px;
  white-space: nowrap;
  gap: 0;
}
.rooms .guess-controls .field-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.rooms .guess-controls .search-input-wrap {
  height: 46px;
}
.rooms .guess-controls .search-input-wrap input {
  background: transparent;
  border: 0;
  padding: 0 6px;
}
.rooms .guess-controls .search-icon {
  padding-left: 9px;
}
.rooms .guess-controls .suggestions {
  top: 50px;
  width: max(100%, min(330px, 75vw));
}
.rooms .cockpit .table-panel {
  min-width: 0;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  padding: 0;
  margin: 0;
  box-shadow: none;
}
.rooms .cockpit .table-heading {
  padding-inline: 0;
}
.rooms .cockpit .table-heading h2 {
  font-size: 18px;
}
.rooms .opponent-progress .feedback.keys {
  font-size: 12px;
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
  .rooms .player-grid .opponent-progress {
    order: -1;
  }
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
@media (max-width: 580px) {
  .rooms .cockpit {
    padding: 12px;
  }
  .rooms .cockpit .guess-controls {
    gap: 5px;
  }
  .rooms .guess-controls .button {
    padding-inline: 9px;
    font-size: 14px;
    min-width: 46px;
  }
  .rooms .guess-controls .button span {
    display: none;
  }
  .rooms .opponent-progress .feedback.keys {
    font-size: 10px;
  }
  .rooms .cockpit .table-heading {
    flex-wrap: wrap;
  }
  .rooms .attempt-meter {
    gap: 8px;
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
.copy-actions {
  position: relative;
}
.copy-toast {
  position: absolute;
  bottom: calc(100% + 6px);
  right: 0;
  background: var(--ink);
  color: var(--surface);
  padding: 8px 12px;
  border-radius: 10px;
  z-index: 3;
  pointer-events: none;
  font-size: 14px;
}
.join-password input {
  display: block;
  width: 100%;
  padding: 12px;
  margin-block: 10px 18px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-muted);
  color: var(--ink);
}
.join-password [role='alert'] {
  color: var(--red-ink);
}
</style>
