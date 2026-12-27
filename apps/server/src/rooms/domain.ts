import { randomInt, randomUUID } from 'node:crypto'
import {
  publicRoomRules,
  attributeKeys,
  type RoomRules,
  type RoomView,
  type PublicDriver,
} from '@f1/shared'
import { feedbackScore, tieBreak, type Slot } from '../bo3/domain.js'
import { ApiError } from '../services/errors.js'

export const lease = 60000
export const idle = 1800000
export function member(principal: string, name: string, now: number) {
  return { id: randomUUID(), principal, name, seen: now }
}
type Member = ReturnType<typeof member>
type Guesses = RoomView['guesses']
export type Room = {
  rules: RoomRules
  host: Member
  guest: Member | null
  watchers: Member[]
  revision: number
  ready: boolean
  idleUntil: number
  phase: RoomView['phase']
  wins: [number, number]
  round: string
  number: number
  deadline: number
  message: string
  picks: string[]
  answer: PublicDriver | null
  guesses: [Guesses, Guesses]
  draws: number
  seed: Slot
}
export function createRoom(rules: RoomRules, host: Member, now: number): Room {
  return {
    rules,
    host,
    guest: null,
    watchers: [],
    revision: 0,
    ready: false,
    idleUntil: now + idle,
    phase: 'waiting',
    wins: [0, 0],
    round: randomUUID(),
    number: 0,
    deadline: 0,
    message: '',
    picks: [],
    answer: null,
    guesses: [[], []],
    draws: 0,
    seed: 0,
  }
}
export function reset(r: Room, now: number, message = '') {
  const { guest, watchers, revision } = r
  Object.assign(r, createRoom(r.rules, r.host, now), {
    guest,
    watchers,
    revision: revision + 1,
    message,
  })
}
export function requireRoom(ok: unknown, code = 'ROOM_CHANGED'): asserts ok {
  if (!ok) throw new ApiError(409, code, 'Room action unavailable')
}
export function slot(r: Room, id: string): Slot | null {
  return r.host.principal === id ? 0 : r.guest?.principal === id ? 1 : null
}
export function findMember(r: Room, id: string) {
  return [r.host, r.guest, ...r.watchers].find((m) => m?.principal === id)
}
export function startRound(r: Room, now: number, person: (id: string) => Promise<PublicDriver>) {
  const last = r.answer?.id
  if (!r.picks.length) r.picks = [...r.rules.pool]
  let index = randomInt(r.picks.length)
  if (r.picks[index] === last && r.picks.length > 1)
    index = (index + 1 + randomInt(r.picks.length - 1)) % r.picks.length
  const [id] = r.picks.splice(index, 1)
  r.phase = 'racing'
  r.number++
  r.revision++
  r.round = randomUUID()
  r.deadline = now + r.rules.seconds * 1000
  r.guesses = [[], []]
  r.message = ''
  r.seed = randomInt(2) as Slot
  return person(id!).then((answer) => {
    r.answer = answer
  })
}
function score(guesses: Guesses) {
  const scores = guesses.map((g) => feedbackScore(g.attributes))
  const best = Math.max(0, ...scores)
  return {
    best,
    first: guesses.length ? scores.indexOf(best) + 1 : Number.MAX_SAFE_INTEGER,
    total: scores.reduce((a, b) => a + b, 0),
  }
}
export function settle(r: Room, winner: Slot | null, now: number, reason: string) {
  if (winner === null && r.draws >= 3) {
    const decision = tieBreak([score(r.guesses[0]), score(r.guesses[1])], r.seed)
    winner = decision.winner
    reason = decision.reason === 'score' ? '决胜局匹配度胜出' : '决胜局同分，按赛前随机顺位胜出'
  }
  if (winner === null) {
    r.draws++
    r.message = reason + ' · 平局，不计分'
  } else {
    r.draws = 0
    r.wins[winner]++
    r.message = (winner === 0 ? r.host.name : r.guest!.name) + ' · ' + reason
  }
  r.revision++
  r.phase =
    r.rules.bestOf !== null && Math.max(...r.wins) > r.rules.bestOf / 2 ? 'finished' : 'interval'
  r.deadline = now + 7000
  r.idleUntil = now + idle
}
export function expired(r: Room, now: number) {
  return (
    now - r.host.seen >= lease || (['waiting', 'finished'].includes(r.phase) && now >= r.idleUntil)
  )
}
export async function tick(r: Room, now: number, person: (id: string) => Promise<PublicDriver>) {
  r.watchers = r.watchers.filter((m) => now - m.seen < lease)
  const guestTimeout = r.guest ? r.guest.seen + lease : Infinity
  if (r.phase === 'racing' && now >= r.deadline && r.deadline <= guestTimeout)
    settle(r, null, r.deadline, '时间到')
  if (guestTimeout <= now) {
    const forfeit = r.phase === 'racing' || r.phase === 'interval'
    r.guest = null
    if (r.phase === 'finished') {
      r.ready = false
      r.revision++
    } else reset(r, now, forfeit ? '对手重连超时，房主赢得本场' : '对手已离开')
  }
  if (
    r.phase === 'interval' &&
    now >= r.deadline &&
    now - r.host.seen < 10000 &&
    r.guest &&
    now - r.guest.seen < 10000
  )
    await startRound(r, now, person)
}
export function present(
  r: Room,
  code: string,
  version: string,
  locked: boolean,
  id: string,
  now: number,
): RoomView {
  const self = slot(r, id)
  requireRoom(findMember(r, id), 'ROOM_LEFT')
  const show = (m: Member) => ({
    id: m.id,
    name: m.name,
    remaining: Math.max(0, m.seen + lease - now),
  })
  return {
    code,
    version,
    locked,
    rules:
      self === 0 && r.phase === 'waiting' && !r.rules.fair ? r.rules : publicRoomRules(r.rules),
    revision: r.revision,
    now,
    idleUntil: r.idleUntil,
    role: self === null ? 'watch' : self === 0 ? 'host' : 'guest',
    host: show(r.host),
    guest: r.guest ? show(r.guest) : null,
    watchers: r.watchers.map(show),
    ready: r.ready,
    phase: r.phase,
    wins: r.wins,
    round: r.round,
    number: r.number,
    deadline: r.deadline,
    message: r.message,
    decider: r.draws >= 3,
    guesses: self === null ? [] : r.guesses[self],
    colors: r.guesses.map((list) =>
      list.map((g) => attributeKeys('v3').map((k) => g.attributes[k]!.feedback)),
    ),
    answer: r.phase === 'interval' || r.phase === 'finished' ? r.answer : null,
  }
}
