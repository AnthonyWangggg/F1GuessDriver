import { randomInt } from 'node:crypto'
import type { Difficulty, DriverSnapshot, Assist, GameResponse } from '@f1/shared'
import { answerPool, beginnerGroups } from './difficulty.js'

export function selectQuick(
  rows: DriverSnapshot[],
  level: Difficulty,
  year: number,
  random: (n: number) => number = randomInt,
) {
  const pool = answerPool(rows, level === 'beginner' ? 'historical' : level)
  let groups: DriverSnapshot[][], weights: number[]
  if (level === 'beginner') {
    const { modern, legend } = beginnerGroups(rows, year)
    const recent = (r: DriverSnapshot) => r.lastStartYear! >= year - 3
    groups = [modern.filter(recent), modern.filter((r) => !recent(r)), legend]
    weights = [55, 30, 15]
  } else {
    const bucket =
      level === 'normal'
        ? (r: DriverSnapshot) =>
            r.lastStartYear != null && r.lastStartYear >= year - 20 ? 0 : r.wins! > 0 ? 1 : 2
        : (r: DriverSnapshot) => [100, 50, 20, 5, 1].findIndex((min) => r.raceStarts! >= min)
    weights = level === 'normal' ? [50, 25, 25] : [25, 25, 20, 20, 10]
    groups = weights.map((_, i) => pool.filter((r) => bucket(r) === i))
  }
  const total = groups.reduce((sum, g, i) => sum + (g.length ? weights[i]! : 0), 0)
  if (!total) throw Error('Empty quick pool')
  let roll = random(total)
  for (const [i, g] of groups.entries()) {
    if (!g.length) continue
    roll -= weights[i]!
    if (roll < 0) return g[random(g.length)]!
  }
  throw Error('Invalid quick draw')
}

export function nextHint(
  game: GameResponse,
  target: DriverSnapshot,
  surname: string,
  assist: Assist,
) {
  const known = (key: 'debutYear' | 'nationalityCode' | 'constructorIds' | 'raceStarts') =>
    game.guesses.some((g) => g.attributes[key].feedback === 'correct')
  const hints: Assist['hints'] = []
  if (!known('debutYear'))
    hints.push({ kind: 'decade', value: String(Math.floor(target.debutYear! / 10) * 10) })
  if (!known('nationalityCode')) hints.push({ kind: 'country', value: target.nationalityCode! })
  if (!known('constructorIds')) hints.push({ kind: 'team', value: target.constructorIds![0]! })
  hints.push({ kind: 'initial', value: Array.from(surname.trim())[0]!.toUpperCase() })
  if (!known('raceStarts')) hints.push({ kind: 'starts', value: String(target.raceStarts) })
  if (!known('debutYear')) hints.push({ kind: 'year', value: String(target.debutYear) })
  return hints.find((h) => !assist.hints.some((old) => old.kind === h.kind))
}

export function finalIds(
  rows: DriverSnapshot[],
  target: DriverSnapshot,
  guessed: Set<string>,
  random: (n: number) => number = randomInt,
) {
  const candidates = rows.filter((r) => r.driverId !== target.driverId && !guessed.has(r.driverId))
  const distance = (r: DriverSnapshot) =>
    Math.abs(r.debutYear! - target.debutYear!) +
    Math.abs(r.raceStarts! - target.raceStarts!) / 10 +
    (r.nationalityCode === target.nationalityCode ? 0 : 8) +
    (r.constructorIds!.some((id) => target.constructorIds!.includes(id)) ? 0 : 5)
  const near = candidates
    .map((r) => ({ id: r.driverId, score: distance(r) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 12)
  if (near.length < 4) return
  const ids = [target.driverId]
  while (ids.length < 5)
    ids.splice(random(ids.length + 1), 0, near.splice(random(near.length), 1)[0]!.id)
  return ids
}
