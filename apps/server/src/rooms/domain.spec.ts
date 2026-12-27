import { describe, expect, it } from 'vitest'
import { representedYears } from './service.js'
import { fairFilters, minimumFairPool, roomCommand, roomRules } from '@f1/shared'
import { createRoom, member, startRound, settle, present, tick, expired } from './domain.js'

const rules = {
  pool: ['a', 'b', 'c', 'd', 'e'].map((id) => 'jolpica:driver:' + id),
  name: 'Test',
  poolName: 'Team',
  seconds: 210,
  attempts: 6,
  bestOf: 3,
  spectators: true,
}
async function person(id: string) {
  return { id, givenName: id, familyName: id, externalId: id, displayNameZh: null }
}
function setup() {
  const r = createRoom({ ...rules }, member('a', 'Host', 0), 0)
  r.guest = member('b', 'Guest', 0)
  r.watchers.push(member('c', 'Watcher', 0))
  return r
}

describe('custom room', () => {
  it('never accepts handpicked overrides or discloses the resolved roster in fair rooms', () => {
    const fair = fairFilters.parse({
      preset: 'all',
      country: [],
      team: [],
      years: [1999, 2001],
      starts: [null, null],
      wins: [1, null],
      titles: [null, null],
    })
    const room = setup()
    room.rules.fair = fair
    const { name, seconds, attempts, bestOf, spectators } = room.rules
    const input = { name, seconds, attempts, bestOf, spectators, fair }
    const valid = (rules: unknown) =>
      roomCommand.safeParse({ action: 'create', password: '', version: 'v3', rules }).success
    expect(valid(input)).toBe(true)
    expect(valid({ ...input, pool: rules.pool, poolName: 'override' })).toBe(false)
    expect(valid({ ...input, fair: { ...fair, years: [2001, 1999] } })).toBe(false)
    expect(minimumFairPool(8)).toBe(40)
    for (const id of ['a', 'b', 'c'])
      expect(present(room, 'A0000000', 'test', false, id, 0).rules).toEqual(input)
  })
  it('filters seasons using evidence even across a break at the same team', () => {
    expect(
      representedYears([
        {
          startYear: 2002,
          endYear: 2006,
          resultIds: ['jolpica:result:2003:2:fixture', 'jolpica:result:2003:3:fixture'],
        },
      ]),
    ).toEqual([2002, 2003, 2006])
    expect(
      roomRules.safeParse({
        ...rules,
        pool: Array.from({ length: 10001 }, (_, i) => 'jolpica:driver:d' + i),
      }).success,
    ).toBe(true)
  })
  it('validates selectable settings', () => {
    expect(roomRules.safeParse(rules).success).toBe(true)
    for (const change of [
      { attempts: 0 },
      { bestOf: 2 },
      { seconds: 29 },
      { seconds: 1801 },
      { pool: [...rules.pool, rules.pool[0]] },
    ])
      expect(roomRules.safeParse({ ...rules, ...change }).success).toBe(false)
  })
  it('only exposes the editable roster to the waiting host', async () => {
    const room = setup()
    const getRules = (id: string) => present(room, 'A0000000', 'test', true, id, 0).rules
    expect(getRules('a').pool).toEqual(rules.pool)
    for (const id of ['b', 'c']) expect(getRules(id)).not.toHaveProperty('pool')
    await startRound(room, 0, person)
    for (const id of ['a', 'b', 'c']) {
      expect(getRules(id)).not.toHaveProperty('pool')
      expect(getRules(id)).not.toHaveProperty('poolName')
    }
    settle(room, 0, 100, 'win')
    expect(getRules('a')).not.toHaveProperty('pool')
  })
  it('retains the deadline through reconnect and expires exactly at 60s', async () => {
    const r = setup()
    await startRound(r, 0, person)
    await tick(r, 59999, person)
    expect(expired(r, 59999)).toBe(false)
    expect(expired(r, 60000)).toBe(true)
    expect(r.deadline).toBe(210000)
    r.host.seen = 59999
    await tick(r, 60000, person)
    expect(r.phase).toBe('waiting')
    expect(r.guest).toBeNull()
    expect(r.watchers).toHaveLength(0)
  })
  it('shows only the result after the round and ends BO3 at two wins', async () => {
    const r = setup()
    await startRound(r, 0, person)
    const view = () => present(r, 'A0000000', 'test', true, 'c', 0)
    expect(view().answer).toBeNull()
    expect(view()).not.toHaveProperty('picks')
    expect(view().host).not.toHaveProperty('principal')
    expect(() => present(r, 'A0000000', 'test', true, 'outsider', 0)).toThrow()
    settle(r, 1, 100, 'win')
    expect(view().answer).toEqual(r.answer)
    await tick(r, 7100, person)
    expect(view().answer).toBeNull()
    settle(r, 1, 7200, 'win')
    expect(r.phase).toBe('finished')
    expect(r.wins).toEqual([0, 2])
  })
  it('uses the preselected order on an exact tie after three draws', async () => {
    const r = setup()
    r.rules.bestOf = 1
    r.rules.seconds = 30
    for (let i = 0; i < 4; i++) {
      const now = i * 37000
      await startRound(r, now, person)
      r.host.seen = r.guest!.seen = now
      await tick(r, now + 30000, person)
      if (i < 3) expect(r.wins).toEqual([0, 0])
    }
    expect(r.phase).toBe('finished')
    expect(r.wins[r.seed]).toBe(1)
  })
  it('cycles the pool without consecutive repeats in unlimited play', async () => {
    const r = setup()
    r.rules.bestOf = null
    const answers: string[] = []
    for (let i = 0; i < 20; i++) {
      await startRound(r, i * 8000, person)
      expect(r.answer!.id).not.toBe(answers.at(-1))
      answers.push(r.answer!.id)
      settle(r, 0, i * 8000 + 1, 'win')
      expect(r.phase).toBe('interval')
      if (answers.length % 5 === 0) expect(new Set(answers.slice(-5)).size).toBe(5)
    }
  })
})
