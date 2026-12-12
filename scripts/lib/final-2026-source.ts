import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'

export const CUTOFF = '2026-12-06'
export const BASE = 'f1-2026-11-25-c0137d534efe1534'
export const BASE_HASH = 'c0137d534efe15342c8dfb0c806a199521d9e1f419cca2cf64e03e7f7ddcbd31'
export const SOURCE = {
  version: 'v2026.23.0',
  commit: 'a30abd8c89387ed544dcb7cd708b0ff3bd5c3005',
  sha256: '05ed5fda08177dfd69eae523955acbf46c032f5cdf01315388463bcc7f9c681e',
  attribution: 'F1DB contributors, CC BY 4.0',
}
export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export const hashSchema = z.string().regex(/^[0-9a-f]{64}$/)
const raceSchema = z.object({
  id: z.number().int(),
  year: z.number().int(),
  round: z.number().int(),
  date: z.iso.date(),
  grandPrixId: z.string(),
})
const resultSchema = z
  .object({
    raceId: z.number().int(),
    year: z.number().int(),
    round: z.number().int(),
    driverId: z.string(),
    constructorId: z.string(),
    driverNumber: z.string(),
    positionDisplayOrder: z.number().int().positive(),
    positionNumber: z.number().int().positive().nullable(),
    positionText: z.string(),
    gridPositionNumber: z.number().int().positive().nullable(),
    gridPositionText: z.string().nullable(),
    laps: z.number().int().nonnegative().nullable(),
    points: z.number().nonnegative().nullable(),
    polePosition: z.boolean(),
    reasonRetired: z.string().nullable(),
  })
  .passthrough()
const standingSchema = z.object({
  year: z.number().int(),
  positionNumber: z.number().int().positive(),
  positionText: z.string(),
  driverId: z.string(),
  points: z.number().nonnegative(),
  championshipWon: z.boolean(),
})
const scoreSchema = resultSchema.pick({
  raceId: true,
  year: true,
  round: true,
  driverId: true,
  constructorId: true,
  points: true,
})
const teamStandingSchema = standingSchema
  .omit({ driverId: true })
  .extend({ constructorId: z.string() })
export const reviewSchema = z
  .object({
    drivers: z.record(z.string(), z.string().startsWith('jolpica:driver:')),
    constructors: z.record(z.string(), z.string().startsWith('jolpica:constructor:')),
    adjudicationSha256: hashSchema,
    official: z.tuple([hashSchema, hashSchema, hashSchema, hashSchema]),
    firstLapRetirement: z
      .object({
        url: z.url(),
        driver: z.literal('arvid-lindblad'),
        round: z.literal(23),
      })
      .strict(),
  })
  .strict()

export function loadFinalSource(path: string) {
  const zip = readFileSync(path)
  assert.equal(sha256(zip), SOURCE.sha256, 'Fixed source archive SHA-256 mismatch')
  const read = <T>(name: string, row: z.ZodType<T>) =>
    z.array(row).parse(
      (
        JSON.parse(
          execFileSync('tar', ['-xOf', '-', `f1db-${name}.json`], {
            input: zip,
            maxBuffer: 64 * 1024 * 1024,
            windowsHide: true,
          }).toString('utf8'),
        ) as { year?: unknown }[]
      ).filter((r) => r.year === 2026),
    )
  const calendar = read('races', raceSchema)
  const all = read('races-race-results', resultSchema)
  const standings = read('seasons-driver-standings', standingSchema)
  const teams = read('seasons-constructor-standings', teamStandingSchema)
  const sprint = read('races-sprint-race-results', scoreSchema)
  const scores = [...all, ...sprint]
  const delta = all.filter((r) => r.round === 22 || r.round === 23)
  assert.deepEqual(
    calendar.map((r) => r.round),
    Array.from({ length: 23 }, (_, i) => i + 1),
  )
  assert.deepEqual(
    calendar.slice(-2).map((r) => [r.grandPrixId, r.date]),
    [
      ['qatar', '2026-11-29'],
      ['abu-dhabi', CUTOFF],
    ],
  )
  assert.equal(all.length, 506)
  assert.equal(standings.length, 25)
  assert.equal(new Set(standings.map((r) => r.driverId)).size, 25)
  assert.equal(standings.filter((r) => r.championshipWon && r.positionNumber === 1).length, 1)
  assert.equal(standings.filter((r) => r.championshipWon).length, 1)
  assert.equal(teams.length, 11)
  assert.equal(new Set(teams.map((r) => r.constructorId)).size, 11)
  assert.equal(teams.filter((r) => r.championshipWon).length, 1)
  assert.equal(teams.find((r) => r.championshipWon)?.positionNumber, 1)
  assert.equal(sprint.length, 132)
  assert.equal(new Set(sprint.map((r) => r.raceId)).size, 6)
  assert.equal(new Set(sprint.map((r) => `${r.raceId}:${r.driverId}`)).size, sprint.length)
  assert.ok(
    scores.every((row) => calendar.some((r) => r.id === row.raceId && r.round === row.round)),
  )
  for (const row of standings)
    assert.equal(
      row.points,
      scores.reduce((sum, r) => sum + (r.driverId === row.driverId ? (r.points ?? 0) : 0), 0),
    )
  for (const row of teams)
    assert.equal(
      row.points,
      scores.reduce(
        (sum, r) => sum + (r.constructorId === row.constructorId ? (r.points ?? 0) : 0),
        0,
      ),
    )
  for (const race of calendar) {
    const group = all.filter((r) => r.raceId === race.id)
    assert.ok(group.every((r) => r.round === race.round))
    assert.equal(group.length, 22)
    assert.equal(new Set(group.map((r) => r.driverId)).size, 22)
    assert.equal(group.filter((r) => r.positionNumber === 1).length, 1)
    assert.equal(group.filter((r) => r.polePosition).length, 1)
  }
  return { calendar, all, delta, standings }
}
