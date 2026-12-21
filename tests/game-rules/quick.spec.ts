import { it, expect } from 'vitest'
import type { DriverSnapshot } from '@f1/shared'
import { selectQuick, finalIds } from '../../apps/server/src/game/quick.js'
import { LEGENDS } from '../../apps/server/src/game/v3-config.js'
function row(starts: number, year = 2026, wins = 0, id = String(starts)): DriverSnapshot {
  return {
    driverId: id,
    eligible: true,
    raceStarts: starts,
    nationalityCode: 'GBR',
    debutYear: year,
    lastStartYear: year,
    constructorIds: ['team'],
    activeDecades: [Math.floor(year / 10) * 10],
    championships: 0,
    podiums: wins,
    wins,
    polePositions: 0,
  }
}
it('covers all 100 tickets in each quick draw, keeping one-start drivers and audited legends', () => {
  const historical = [1, 5, 20, 50, 100].map((n) => row(n))
  const normal = [row(20), row(21, 1995, 1), row(22, 1970), row(19)]
  const beginner = [row(30), row(40, 2010), ...LEGENDS.map((l) => row(50, 1980, 1, l.driverId))]
  for (const [level, rows, expected] of [
    ['historical', historical, [10, 20, 20, 25, 25]],
    ['normal', normal, [50, 25, 25, 0]],
    ['beginner', beginner, [55, 30, 15]],
  ] as const) {
    const draws = Array.from({ length: 100 }, (_, i) =>
      selectQuick(rows, level, 2026, (n) => (n === 100 ? i : 0)),
    )
    expect(expected.map((_, i) => draws.filter((d) => d === rows[i]).length)).toEqual(expected)
  }
})
it('never marks a fixed position for the final answer or repeats guessed drivers', () => {
  const rows = [1, 2, 3, 4, 5, 6].map((n) => row(n))
  for (const index of [0, 1, 2, 3, 4]) {
    const ids = finalIds(rows, rows[0]!, new Set(['2']), (n) => (n <= index + 1 ? 0 : n - 1))!
    expect(ids.indexOf('1')).toBe(index)
    expect(ids).not.toContain('2')
    expect(new Set(ids).size).toBe(5)
  }
})
