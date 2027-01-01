import { expect, it } from 'vitest'
import { LEGENDS } from './v3-config.js'
import { advance, newRound, present, stagesFor, uniqueEntries, type Entry } from './career.js'
const entry = (key: string): Entry => ({
  driver: {
    id: 'jolpica:driver:' + key,
    externalId: key,
    givenName: 'Test',
    familyName: key,
    displayNameZh: null,
  },
  stats: {
    driverId: 'jolpica:driver:' + key,
    eligible: true,
    nationalityCode: 'GBR',
    debutYear: 2000,
    lastStartYear: 2004,
    raceStarts: 3,
    constructorIds: ['a', 'b'],
    activeDecades: [2000],
    championships: 0,
    podiums: 0,
    wins: 0,
  },
  stages: ['a', 'b', 'a'].map((name, i) => ({
    name,
    constructorId: name,
    years: [2000 + i * 2],
    starts: 1,
  })),
})
const target = entry('target')
const id = '00000000-0000-4000-8000-000000000001'
const create = () => newRound([target], 'historical', 2026, () => 0)
it('keeps the 60:40 beginner split and exposes only years and starts before the first miss', () => {
  const modern = entry('modern')
  modern.stats.lastStartYear = 2025
  modern.stats.podiums = 1
  modern.stages = [{ constructorId: 'modern', name: 'Modern', years: [2000, 2025], starts: 3 }]
  const legends = LEGENDS.map(({ driverId }, i) => {
    const e = entry(driverId.split(':').pop()!)
    e.stages = [{ constructorId: 'team' + i, name: 'Team ' + i, years: [2000, 2004], starts: 3 }]
    return e
  })
  const choose = (roll: number) =>
    newRound([...legends, modern], 'beginner', 2026, (n) => (n === 100 ? roll : 0))
  const r = choose(59)
  expect(r.target.id).toBe(modern.driver.id)
  expect(choose(60).target.id).toBe(legends[0]!.driver.id)
  expect(present(id, 'v', r)).toMatchObject({ stages: modern.stages, hints: [] })
  for (let i = 0; i < 5; i++) advance(r, entry('wrong' + i))
  expect(r.status).toBe('playing')
  expect(present(id, 'v', r).hints).toHaveLength(5)
  advance(r, modern)
  expect(r.status).toBe('won')
})
it('orders starts, counts a shared race once, preserves a return and rejects uncertain order', () => {
  const rows = target.stages.map((s, i) => ({
    driverId: target.driver.id,
    season: s.years[0]!,
    raceId: String(i),
    round: 1,
    constructorId: s.constructorId,
    name: s.name,
  }))
  expect(stagesFor([...rows.reverse(), rows[0]!], target.stats)).toEqual(target.stages)
  expect(stagesFor([...rows, { ...rows[0]!, constructorId: 'b' }], target.stats)).toEqual([])
  expect(stagesFor(rows.slice(1), target.stats)).toEqual([])
})
it('excludes unresolved pairs and distinguishes the last start year', () => {
  const other = entry('other')
  expect(uniqueEntries([target, other], 'historical')).toEqual([])
  other.stats.lastStartYear = 2003
  expect(uniqueEntries([target, other], 'historical')).toHaveLength(2)
  expect(uniqueEntries([target], 'normal')).toHaveLength(0)
})
it('does not expose the ID, stage dates or future hints until unlocked', () => {
  const r = create()
  const state = present(id, 'version', r)
  expect(JSON.stringify(state)).not.toContain(target.driver.id)
  expect(state.stages[0]).toEqual({ constructorId: 'a', name: 'a' })
  expect(state.hints).toEqual([])
  advance(r, entry('wrong'))
  expect(present(id, 'version', r).hints).toEqual([{ key: 'starts', value: '3' }])
  expect(() => advance(r, entry('wrong'))).toThrow()
  expect(r.guesses).toHaveLength(1)
  advance(r, target)
  expect(present(id, 'version', r)).toMatchObject({
    status: 'won',
    answer: target.driver,
    stages: target.stages,
  })
  expect(() => advance(r, null)).toThrow()
})
it('ends on exhaustion or reveal and rejects subsequent guesses', () => {
  const r = create()
  for (let i = 0; i < 5; i++) advance(r, entry('other' + i))
  expect(present(id, 'v', r)).toMatchObject({ status: 'lost', answer: target.driver })
  expect(() => advance(r, target)).toThrow()
  const reveal = create()
  advance(reveal, null)
  expect(present(id, 'v', reveal)).toMatchObject({ status: 'revealed', answer: target.driver })
})
