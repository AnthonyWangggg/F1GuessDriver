import { catalog } from './catalog.js'
export type Event = {
  at: string
  source: string
  difficulty: string
  version: string
  day: number | null
  deadline: string | null
  hit: string | null
  attempt: number
  button: number | null
  limitn: number
  status: string
  championships: number | null
  wins: number | null
  race_starts: number | null
  debut_year: number | null
  indy: boolean
  balance: number
  result: null | {
    won: boolean
    natural: boolean
    mine: number
    other: number
    behind: boolean
    round: number
  }
}
export function replay(events: Event[]) {
  const counters = new Map<string, number>(),
    progress = new Map<string, number>(),
    earned = new Map<string, { at: string; visible: string }>()
  const drivers = new Map<string, Event>(),
    champions = new Set<string>(),
    decades = new Set<number>(),
    difficulties = new Set<string>(),
    days = new Map<number, Set<string>>()
  const count = (key: string) => counters.get(key) ?? 0
  const add = (key: string) => counters.set(key, count(key) + 1)
  const best = (key: string, n: number) => counters.set(key, Math.max(n, count(key)))
  function streak(key: string, ok: boolean) {
    const n = ok ? count(key + 'Current') + 1 : 0
    counters.set(key + 'Current', n)
    best(key, n)
  }
  const runs = new Map<number, number>()
  let embargo = ''
  for (const e of events) {
    if (e.deadline && e.deadline > embargo) embargo = e.deadline
    const visible = embargo > e.at ? embargo : e.at
    const b = e.result
    if (b) {
      add('series')
      add('finish')
      const sweep = b.won && b.natural && b.mine === 2 && b.other === 0
      streak('winStreak', b.won)
      streak('sweepStreak', sweep)
      if (b.won) {
        add('win')
        if (sweep) add('sweep')
        if (b.natural && b.mine === 2 && b.other === 1 && b.behind) add('comeback')
        if (b.natural && b.round === 7) add('decider')
      }
    }
    best('balance', e.balance)
    const solo = e.source === 'quick' || e.source === 'daily'
    if (solo) {
      if (['won', 'lost'].includes(e.status)) add('finish')
      streak('streak', !!e.hit)
      if (e.difficulty !== 'beginner') streak('advancedStreak', !!e.hit)
    }
    if (e.hit) {
      add('hit')
      difficulties.add(e.difficulty)
      best('difficulty', difficulties.size)
      if (solo) {
        if (e.attempt <= 3) {
          add('fast')
          add(e.difficulty + 'Fast')
        }
        if (e.attempt === 1) add('first')
        if (e.attempt === e.limitn) add('last')
      }
      if (e.day !== null) {
        if (!days.has(e.day)) {
          const left = runs.get(e.day - 1) ?? 0,
            right = runs.get(e.day + 1) ?? 0
          const n = left + right + 1
          runs.set(e.day - left, n)
          runs.set(e.day + right, n)
          best('dayStreak', n)
          days.set(e.day, new Set())
        }
        const d = days.get(e.day)!
        d.add(e.difficulty)
        if (d.size === 3) add('dailyTriple')
        best('days', days.size)
      }
      if (!drivers.has(e.hit)) drivers.set(e.hit, e)
      best('drivers', drivers.size)
      if (e.championships && e.championships > 0) champions.add(e.hit)
      best('champions', champions.size)
      if (e.debut_year && e.debut_year >= 1950 && e.debut_year < 2030)
        decades.add(Math.floor(e.debut_year / 10))
      best('debutDecades', decades.size)
      if (e.debut_year === 1950) add('debut1950')
      if (e.indy) add('indy')
      if (e.wins && e.wins > 0 && e.championships === 0) add('winsWithoutTitle')
      if (e.race_starts === 1) add('singleStart')
      if (e.difficulty === 'historical' && e.attempt === 1) add('historicalFirst')
      if (e.hit === 'jolpica:driver:alonso' && e.button && e.button < e.attempt)
        best('orderedHit', 2)
    }
    for (const a of catalog) {
      if (earned.has(a.id)) continue
      const value =
        a.metric === 'collectSet'
          ? a.driverIds.filter((id) => drivers.has(id)).length
          : count(a.metric)
      progress.set(a.id, Math.min(value, a.target))
      if (value >= a.target) earned.set(a.id, { at: e.at, visible })
    }
    if (earned.size === 70) earned.set('GOAT', { at: e.at, visible })
  }
  return { earned, drivers, progress }
}
