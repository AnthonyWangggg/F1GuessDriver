import { describe, it, expect } from 'vitest'
import { replay, type Event } from './engine.js'
import { catalog } from './catalog.js'
const base: Event = {
  at: '2026-01-01',
  source: 'quick',
  difficulty: 'historical',
  version: 'test',
  day: null,
  deadline: null,
  hit: 'jolpica:driver:alonso',
  attempt: 1,
  button: null,
  limitn: 8,
  status: 'won',
  championships: 1,
  wins: 1,
  race_starts: 1,
  debut_year: 1950,
  indy: true,
  balance: 0,
  result: null,
}
const series: Event = {
  ...base,
  source: 'series',
  hit: null,
  result: { won: true, natural: true, mine: 2, other: 0, behind: false, round: 2 },
}
describe('career replay', () => {
  it('keeps the fixed launch set and requires all 70 for the final trophy', () => {
    expect(catalog.reduce((n, a) => n + a.ap, 0)).toBe(4330)
    expect(catalog.filter((a) => a.title)).toHaveLength(25)
    expect(catalog.find((a) => a.id === 'C01')?.title).toBe('新秀')
    expect(replay([]).earned.size).toBe(0)
    const events: Event[] = Array.from({ length: 1000 }, (_, i) => ({
      ...base,
      source: 'daily',
      day: i,
      difficulty: i % 2 ? 'normal' : 'historical',
      balance: i,
      hit: 'test' + i,
      debut_year: 1950 + (i % 8) * 10,
    }))
    events.push(
      { ...base, day: 0, source: 'daily', difficulty: 'beginner' },
      { ...base, day: 0, source: 'daily', difficulty: 'normal' },
      { ...base, attempt: 8, button: 1, championships: 0 },
    )
    for (const hit of catalog.flatMap((a) => a.driverIds)) events.push({ ...base, hit })
    events.push(...Array<Event>(500).fill(series), {
      ...series,
      result: { ...series.result!, other: 1, behind: true, round: 7 },
    })
    expect([...replay(events).earned.keys()].sort()).toEqual(
      [...catalog.map((a) => a.id), 'GOAT'].sort(),
    )
    expect(replay(events.slice(0, -1)).earned.has('GOAT')).toBe(false)
  })
  it('bridges late days without counting duplicates or revealing a daily title', () => {
    const day = (n: number) => ({ ...base, source: 'daily', day: n, deadline: '2026-01-03' })
    expect(replay([day(2), day(2), day(4)]).earned.has('D02')).toBe(false)
    expect(replay([day(2), day(4), day(3)]).earned.get('D02')?.visible).toBe('2026-01-03')
  })
  it('ignores beginners for advanced streaks, breaks on reveal and requires same-round order', () => {
    const ten = Array<Event>(10).fill(base),
      stop = { ...base, hit: null, status: 'revealed' }
    expect(replay([...ten, stop, ...ten]).earned.has('P09')).toBe(false)
    expect(replay([...ten, { ...stop, difficulty: 'beginner' }, ...ten]).earned.has('P09')).toBe(
      true,
    )
    expect(
      replay([
        { ...base, button: 2 },
        { ...base, attempt: 3 },
      ]).earned.has('S19'),
    ).toBe(false)
    expect(replay([{ ...base, hit: null, button: 1 }]).drivers.size).toBe(0)
  })
  it('distinguishes scored rounds, forfeits, and natural deciders', () => {
    const six = { ...series, result: { ...series.result!, mine: 1, round: 6 } }
    const state = replay([six, { ...series, result: { ...series.result!, natural: false } }])
    expect([...state.earned.keys()].sort()).toEqual(['B01', 'B02', 'C01'])
    expect(state.drivers.size).toBe(0)
    expect(replay([{ ...base, source: 'round' }]).earned.has('P04')).toBe(false)
  })
  it('deduplicates collections and never infers a zero title count', () => {
    const state = replay(Array<Event>(20).fill({ ...base, championships: null }))
    expect(state.drivers.size).toBe(1)
    expect(state.earned.has('H04')).toBe(false)
    expect(state.earned.has('H06')).toBe(false)
  })
})
