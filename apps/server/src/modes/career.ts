import { randomInt } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { drivers, type Database } from '@f1/database'
import type { Difficulty } from '@f1/shared'
import type { IdentityTx } from '../identity/access.js'
import { GameService, publicDriver } from '../services/games.js'
import { ApiError } from '../services/errors.js'
import { advance, newRound, present, stagesFor, type Round, type Start } from '../game/career.js'

// Only inspect result IDs certified for this snapshot. Relief drives are not starts.
async function starts(tx: IdentityTx, version: string, driverId?: string) {
  const { rows } = await tx.execute<Start>(sql`
 SELECT t.driver_id AS "driverId", r.race_id AS "raceId",r.constructor_id AS "constructorId",c.name,a.season,a.round
 FROM driver_career_timelines t
 CROSS JOIN LATERAL jsonb_array_elements(t.stages) AS stage(value)
 CROSS JOIN LATERAL jsonb_array_elements_text(stage.value->'resultIds') AS evidence(id)
 JOIN race_results r ON r.id=evidence.id AND r.driver_id=t.driver_id
 AND r.constructor_id=stage.value->>'constructorId' AND r.started IS TRUE
 JOIN races a ON a.id=r.race_id JOIN constructors c ON c.id=r.constructor_id
 WHERE t.dataset_version=${version} ${driverId ? sql`AND t.driver_id=${driverId}` : sql``}`)
  const grouped = new Map<string, Start[]>()
  for (const row of rows) {
    let group = grouped.get(row.driverId)
    if (!group) {
      group = []
      grouped.set(row.driverId, group)
    }
    group.push(row)
  }
  return grouped
}
export class CareerGames {
  private data: GameService
  constructor(
    db: Database,
    private version?: string,
    private pick: (n: number) => number = randomInt,
  ) {
    this.data = new GameService(db)
  }
  async create(tx: IdentityTx, owner: string, difficulty: Difficulty) {
    const metadata = await this.data.version(tx, this.version)
    if (metadata.rulesVersion !== 'v3')
      throw new ApiError(503, 'DATASET_UNAVAILABLE', 'Requires certified timelines')
    const stats = await this.data.eligibleSnapshots(tx, metadata)
    const people = new Map((await tx.select().from(drivers)).map((d) => [d.id, publicDriver(d)]))
    const byDriver = await starts(tx, metadata.version)
    const entries = stats.map((s) => ({
      driver: people.get(s.driverId)!,
      stats: s,
      stages: stagesFor(byDriver.get(s.driverId) ?? [], s),
    }))
    const round = newRound(entries, difficulty, Number(metadata.statsAsOf.slice(0, 4)), this.pick)
    const result = await tx.execute<{ id: string }>(
      sql`INSERT INTO career_games(principal_id,dataset_version,state) VALUES(${owner},${metadata.version},${JSON.stringify(round)}::jsonb) RETURNING id`,
    )
    return present(result.rows[0]!.id, metadata.version, round)
  }
  async game(
    tx: IdentityTx,
    owner: string,
    id: string,
    action?: { driverId: string } | { reveal: true },
  ) {
    const { rows } = await tx.execute<{ state: Round; dataset_version: string }>(
      sql`SELECT state,dataset_version FROM career_games WHERE id=${id} AND principal_id=${owner} ${action ? sql`FOR UPDATE` : sql``}`,
    )
    const row = rows[0]
    if (!row) throw new ApiError(404, 'GAME_NOT_FOUND', 'Career game not found')
    const { state, dataset_version: version } = row
    await this.data.version(tx, version)
    if (action) {
      if ('driverId' in action) {
        const stats = await this.data.snapshot(tx, action.driverId, version)
        const driver = await this.data.person(tx, action.driverId)
        const stages = stagesFor(
          (await starts(tx, version, action.driverId)).get(action.driverId) ?? [],
          stats,
        )
        advance(state, { driver, stages })
      } else advance(state, null)
      await tx.execute(
        sql`UPDATE career_games SET state=${JSON.stringify(state)}::jsonb WHERE id=${id} AND principal_id=${owner}`,
      )
    }
    return present(id, version, state)
  }
}
