import {
  careerLimits,
  careerStateSchema,
  type CareerHint,
  type CareerStage,
  type CareerState,
  type Difficulty,
  type DriverSnapshot,
  type PublicDriver,
} from '@f1/shared'
import { ApiError } from '../services/errors.js'
import { beginnerGroups, selectBeginner, DIFFICULTIES } from './difficulty.js'

export type Start = {
  driverId: string
  raceId: string
  constructorId: string
  name: string
  season: number
  round: number
}
export type Phase = CareerStage & { years: number[]; starts: number }
export type Entry = { driver: PublicDriver; stats: DriverSnapshot; stages: Phase[] }
export type Round = {
  target: PublicDriver
  stages: Phase[]
  hints: CareerHint[]
  difficulty: Difficulty
  guesses: CareerState['guesses']
  status: CareerState['status']
}

export function stagesFor(rows: Start[], stats: DriverSnapshot): Phase[] {
  const races = new Map<string, Start>()
  for (const row of rows) {
    const other = races.get(row.raceId)
    if (other && other.constructorId !== row.constructorId) return []
    races.set(row.raceId, row)
  }
  const sorted = [...races.values()].sort((a, b) => a.season - b.season || a.round - b.round)
  if (
    !sorted.length ||
    sorted.length !== stats.raceStarts ||
    sorted[0]?.season !== stats.debutYear ||
    sorted.at(-1)?.season !== stats.lastStartYear
  )
    return []
  const stages: Phase[] = []
  for (const { constructorId, name, season } of sorted) {
    const last = stages.at(-1)
    if (last?.constructorId === constructorId) {
      last.starts++
      if (last.years.at(-1) !== season) last.years.push(season)
    } else stages.push({ constructorId, name, years: [season], starts: 1 })
  }
  return stages
}

function hintsFor({ stats: s, driver: d }: Entry, difficulty: Difficulty): CareerHint[] {
  const hint = (key: CareerHint['key'], value: string | number | null): CareerHint => ({
    key,
    value: String(value),
  })
  const country = hint('nationality', s.nationalityCode)
  const first = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? '?'
  if (difficulty === 'beginner')
    return [
      country,
      hint('titles', s.championships),
      hint('wins', s.wins),
      hint('initials', first(d.givenName) + '. ' + first(d.familyName) + '.'),
      hint(
        'surname',
        Array.from(d.familyName)
          .map((c, i) => (i % 2 ? '＿' : c))
          .join(' '),
      ),
    ]
  if (difficulty === 'normal')
    return [
      hint('decades', s.activeDecades!.map((y) => y + 's').join(' · ')),
      hint('titlesWins', s.championships + ' / ' + s.wins),
      country,
      hint('letter', first(d.familyName)),
    ]
  return [
    hint('starts', s.raceStarts),
    hint('podiumsWins', s.podiums + ' / ' + s.wins),
    hint('years', s.debutYear + ' / ' + s.lastStartYear),
    country,
  ]
}

// Test uniqueness against all reconstructable guesses, including drivers outside the difficulty pool.
export function uniqueEntries(entries: Entry[], difficulty: Difficulty) {
  const groups = new Map<string, Entry | null>()
  for (const entry of entries) {
    const { stats: s, stages } = entry
    if (
      !stages.length ||
      !s.eligible ||
      !s.nationalityCode ||
      !s.activeDecades?.length ||
      s.championships === null ||
      s.wins === null ||
      s.podiums === null
    )
      continue
    const key = JSON.stringify([
      stages.map((t) => (difficulty === 'beginner' ? [t.name, t.years, t.starts] : t.name)),
      hintsFor(entry, difficulty).map((h) => h.value),
    ])
    groups.set(key, groups.has(key) ? null : entry)
  }
  return [...groups.values()].filter(
    (e): e is Entry =>
      !!e &&
      (difficulty === 'beginner' || e.stages.length >= 2) &&
      (e.stats.raceStarts ?? 0) >= DIFFICULTIES[difficulty].minStarts,
  )
}
export function newRound(
  entries: Entry[],
  difficulty: Difficulty,
  year: number,
  pick: (n: number) => number,
): Round {
  const pool = uniqueEntries(entries, difficulty)
  let selected: Entry | undefined
  if (difficulty === 'beginner') {
    const groups = beginnerGroups(
      pool.map((e) => e.stats),
      year,
    )
    const answer = selectBeginner(groups, pick)
    selected = pool.find((e) => e.driver.id === answer.driverId)
  } else if (pool.length) selected = pool[pick(pool.length)]
  if (!selected) throw new ApiError(503, 'ANSWER_POOL_INVALID', 'No certified career question')
  return {
    difficulty,
    target: selected.driver,
    stages: selected.stages,
    hints: hintsFor(selected, difficulty),
    guesses: [],
    status: 'playing',
  }
}
export function advance(round: Round, guess: CareerState['guesses'][number] | null) {
  if (round.status !== 'playing') throw new ApiError(409, 'GAME_FINISHED', 'Career finished')
  if (!guess) {
    round.status = 'revealed'
    return
  }
  if (round.guesses.some((g) => g.driver.id === guess.driver.id))
    throw new ApiError(409, 'DUPLICATE_GUESS', 'Already guessed')
  round.guesses.push(guess)
  if (guess.driver.id === round.target.id) round.status = 'won'
  else if (round.guesses.length >= careerLimits[round.difficulty]) round.status = 'lost'
}
export function present(id: string, datasetVersion: string, r: Round): CareerState {
  const finished = r.status !== 'playing'
  return careerStateSchema.parse({
    id,
    datasetVersion,
    difficulty: r.difficulty,
    status: r.status,
    stages:
      finished || r.difficulty === 'beginner'
        ? r.stages
        : r.stages.map(({ constructorId, name }) => ({ constructorId, name })),
    hints: r.hints.slice(0, r.guesses.length - (r.status === 'won' ? 1 : 0)),
    guesses: r.guesses,
    ...(finished ? { answer: r.target } : {}),
  })
}
