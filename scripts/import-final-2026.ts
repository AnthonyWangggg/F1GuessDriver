import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import {
  createDatabase,
  datasetVersions,
  driverCareerTimelines,
  driverConstructorStints,
  driverSeasons,
  driverStats,
  poleAudits,
  racePoles,
  raceResults,
  races,
  seasons,
} from '@f1/database'
import { snapshotAttributesSchema } from '@f1/shared'
import { answerPool, beginnerGroups } from '../apps/server/src/game/difficulty.js'
import { digest } from './lib/model.js'
import { main, option, type Tx } from './lib/runtime.js'
import { calculateAll, loadInputs, statResults } from './lib/snapshot.js'
import { buildStints } from './lib/stats.js'
import { buildTimeline } from './lib/timeline.js'
import { confirmIsolatedTestDatabase } from './lib/test-database-target.js'
import {
  BASE,
  BASE_HASH,
  CUTOFF,
  SOURCE,
  hashSchema,
  loadFinalSource,
  reviewSchema,
  sha256,
} from './lib/final-2026-source.js'

const ALGORITHM = 'final-2026-r21-increment-v1'
const SEASON = 2026
const sourceUrl = `https://github.com/f1db/f1db/releases/tag/${SOURCE.version}`
const byDriver = <T extends { driverId: string }>(a: T, b: T) =>
  a.driverId.localeCompare(b.driverId, 'en')
const sorted = <T>(items: T[]) => items.map(digest).sort()
const withoutCreated = <T extends { createdAt: Date }>(row: T) => {
  const { createdAt, ...data } = row
  assert.ok(createdAt instanceof Date)
  return data
}

async function inventory(tx: Tx, exclusions: Record<string, SQL> = {}) {
  const { rows: tables } = await tx.execute<{ schema: string; name: string }>(sql`
    select schemaname as schema, tablename as name from pg_tables
    where schemaname in ('public','drizzle') order by schemaname, tablename`)
  const rows = []
  for (const { schema, name } of tables) {
    const excluded = schema === 'public' ? exclusions[name] : undefined
    const { rows: values } = await tx.execute<{ count: number; hash: string }>(sql`
      select count(*)::int as count, md5(coalesce(string_agg(h, '' order by h),'')) as hash
      from (select md5(to_jsonb(t)::text) as h from ${sql.identifier(schema)}.${sql.identifier(name)} t
        where ${excluded ? sql`not (${excluded})` : sql`true`}) hashes`)
    rows.push({ schema, name, ...values[0]! })
  }
  return rows
}

export async function importFinal(
  tx: Tx,
  source: ReturnType<typeof loadFinalSource>,
  review: ReturnType<typeof reviewSchema.parse>,
  manifestHash: string,
  expectedPlan: string | undefined,
  expectedBaseline: string | undefined,
  simulateFailure: boolean,
) {
  await tx.execute(sql`select pg_advisory_xact_lock(19501960)`)
  const [base] = await tx.select().from(datasetVersions).where(eq(datasetVersions.version, BASE))
  assert.equal(base?.contentHash, BASE_HASH)
  assert.ok(base?.validationStatus === 'valid' && base.rulesVersion === 'v3' && base.poleAuditId)
  const [prior] = await tx
    .select()
    .from(datasetVersions)
    .where(eq(datasetVersions.statsAsOf, CUTOFF))
  const initial = await loadInputs(tx, CUTOFF)
  const [season] = initial.seasons.filter((r) => r.year === SEASON)
  assert.ok(season?.calendarComplete && season.resultsComplete && season.standingsComplete)
  assert.equal(season.isFinal, Boolean(prior))
  assert.equal(season.standingsRound, prior ? 23 : 21)
  const byRound = new Map(initial.races.filter((r) => r.season === SEASON).map((r) => [r.round, r]))
  assert.equal(byRound.size, 23)
  for (const r of source.calendar) assert.equal(byRound.get(r.round)?.raceDate, r.date)
  const targetRaces = [byRound.get(22)!, byRound.get(23)!]
  const raceKeys = targetRaces.map((r) => r.id)
  const driverKeys = new Set(initial.drivers.map((r) => r.id))
  const teamKeys = new Set(initial.constructors.map((r) => r.id))
  const sourceDrivers = new Set(source.all.map((r) => r.driverId))
  const sourceTeams = new Set(source.all.map((r) => r.constructorId))
  assert.equal(sourceDrivers.size, 25)
  assert.equal(sourceTeams.size, 11)
  for (const [map, ids, keys] of [
    [review.drivers, sourceDrivers, driverKeys],
    [review.constructors, sourceTeams, teamKeys],
  ] as const) {
    assert.equal(Object.keys(map).length, ids.size)
    assert.equal(new Set(Object.values(map)).size, ids.size)
    for (const id of ids) assert.ok(keys.has(map[id]!))
  }
  const lockedResults = new Map(
    initial.results
      .filter((r) => r.season === SEASON && r.round <= 21)
      .map(({ result, round }) => [`${round}:${result.driverId}`, result]),
  )
  assert.equal(lockedResults.size, 462)
  for (const r of source.all.filter((r) => r.round <= 21)) {
    const existing = lockedResults.get(`${r.round}:${review.drivers[r.driverId]}`)
    assert.ok(existing)
    assert.equal(existing.constructorId, review.constructors[r.constructorId])
    assert.equal(existing.carNumber, r.driverNumber)
    assert.equal(Number(existing.points), r.points ?? 0)
    assert.equal(existing.started, r.positionText !== 'DNS')
    assert.equal(existing.creditedWin, r.positionNumber === 1)
    assert.equal(existing.creditedPodium, r.positionNumber !== null && r.positionNumber <= 3)
  }
  const newResults = source.delta.map((r) => {
    const race = byRound.get(r.round)!
    assert.ok(
      r.laps !== null &&
        (r.laps > 0 ||
          (r.round === review.firstLapRetirement.round &&
            r.driverId === review.firstLapRetirement.driver &&
            r.positionText === 'DNF')),
    )
    const raw = { source: SOURCE.version, ...r }
    return {
      id: `f1db:result:${SEASON}:${r.round}:${digest(raw)}`,
      raceId: race.id,
      driverId: review.drivers[r.driverId]!,
      constructorId: review.constructors[r.constructorId]!,
      carNumber: r.driverNumber,
      grid: r.gridPositionNumber ?? (r.gridPositionText === 'PL' ? 0 : null),
      position: r.positionNumber ?? r.positionDisplayOrder,
      positionText: r.positionText,
      laps: r.laps,
      points: String(r.points ?? 0),
      status: r.reasonRetired ?? 'Finished',
      started: true,
      representedConstructor: true,
      creditedWin: r.positionNumber === 1,
      creditedPodium: r.positionNumber !== null && r.positionNumber <= 3,
      issues: [],
      reviewSource: r.laps === 0 ? review.firstLapRetirement.url : sourceUrl,
      raw,
    } satisfies typeof raceResults.$inferInsert
  })
  const newStandings = source.standings
    .map((r) => ({
      driverId: review.drivers[r.driverId]!,
      season: SEASON,
      position: r.positionNumber,
      positionText: r.positionText,
      points: String(r.points),
      isChampion: r.championshipWon,
      sourceUrl,
    }))
    .sort(byDriver)
  assert.deepEqual(
    initial.standings
      .filter((r) => r.season === SEASON)
      .map((r) => r.driverId)
      .sort(),
    newStandings.map((r) => r.driverId).sort(),
  )
  const finalSeason = { ...season, standingsRound: 23, isFinal: true }
  const finalRaces = targetRaces.map((r) => ({
    ...r,
    resultsComplete: true,
    sourceResultCount: 22,
  }))
  const finalFacts = newResults.map((result) => {
    const race = targetRaces.find((r) => r.id === result.raceId)!
    return { result, season: SEASON, round: race.round, raceDate: race.raceDate }
  })
  const projected = {
    ...initial,
    seasons: initial.seasons.map((r) => (r.year === SEASON ? finalSeason : r)),
    races: initial.races.map((r) => finalRaces.find((next) => next.id === r.id) ?? r),
    results: [
      ...initial.results.filter((r) => !raceKeys.includes(r.result.raceId)),
      ...finalFacts,
    ].sort((a, b) => a.result.id.localeCompare(b.result.id, 'en')),
    standings: [...initial.standings.filter((r) => r.season !== SEASON), ...newStandings],
  }
  const oldStats = (
    await tx.select().from(driverStats).where(eq(driverStats.datasetVersion, BASE))
  ).sort(byDriver)
  assert.equal(oldStats.length, 882)
  const basePoleRows = await tx
    .select()
    .from(racePoles)
    .where(eq(racePoles.auditId, base.poleAuditId))
  assert.equal(basePoleRows.length, 1170)
  for (const r of source.all.filter((x) => x.polePosition && x.round <= 21)) {
    const fact = basePoleRows.find((p) => p.raceId === byRound.get(r.round)?.id)
    assert.equal(fact?.driverId, review.drivers[r.driverId])
  }
  const poles = [
    ...basePoleRows.map(({ auditId, ...row }) => {
      assert.equal(auditId, base.poleAuditId)
      return row
    }),
    ...source.delta
      .filter((r) => r.polePosition)
      .map((r) => ({
        raceId: byRound.get(r.round)!.id,
        driverId: review.drivers[r.driverId]!,
        sourceDriverId: r.driverId,
        sourceRaceId: r.raceId,
        evidence: { source: SOURCE, officialPoleList: review.official[3] },
      })),
  ].sort((a, b) => a.raceId.localeCompare(b.raceId, 'en'))
  assert.equal(new Set(poles.map((r) => r.raceId)).size, 1172)
  const totals = new Map<string, number>()
  for (const r of poles) totals.set(r.driverId, (totals.get(r.driverId) ?? 0) + 1)
  const auditReport = {
    source: SOURCE,
    base: base.poleAuditId,
    review: manifestHash,
    polesHash: digest(poles),
  }
  const auditId = digest(auditReport)
  const affected = new Set(newResults.map((r) => r.driverId))
  const career = new Map(
    calculateAll(projected, { year: SEASON, round: 23 }).map((r) => [r.driverId, r]),
  )
  const champion = newStandings.find((r) => r.isChampion)!
  assert.ok(affected.has(champion.driverId))
  const stats = oldStats.map(({ datasetVersion, ...old }) => {
    assert.equal(datasetVersion, BASE)
    if (!affected.has(old.driverId)) return old
    const added = newResults.filter((r) => r.driverId === old.driverId)
    const calculated = career.get(old.driverId)!
    assert.ok(
      old.raceStarts !== null &&
        old.wins !== null &&
        old.podiums !== null &&
        old.championships !== null,
    )
    assert.equal(calculated.raceStarts, old.raceStarts + added.length)
    assert.equal(calculated.wins, old.wins + added.filter((r) => r.creditedWin).length)
    assert.equal(calculated.podiums, old.podiums + added.filter((r) => r.creditedPodium).length)
    assert.equal(
      calculated.championships,
      old.championships + Number(old.driverId === champion.driverId),
    )
    assert.ok(old.polePositions !== null)
    assert.equal(
      totals.get(old.driverId) ?? 0,
      old.polePositions +
        Number(poles.some((r) => r.driverId === old.driverId && raceKeys.includes(r.raceId))),
    )
    return { ...calculated, polePositions: totals.get(old.driverId) ?? 0 }
  })
  const validated = stats.map((r) => snapshotAttributesSchema.parse(r))
  const groups = beginnerGroups(validated, SEASON)
  const pool = {
    beginner: groups.modern.length + groups.legend.length,
    normal: answerPool(validated, 'normal').length,
    historical: answerPool(validated, 'historical').length,
  }
  assert.deepEqual(pool, { beginner: 100, normal: 255, historical: 786 })
  const oldTimelines = (
    await tx
      .select()
      .from(driverCareerTimelines)
      .where(eq(driverCareerTimelines.datasetVersion, BASE))
  ).sort(byDriver)
  assert.equal(oldTimelines.length, pool.historical)
  const events = projected.results.map((r) => ({
    ...r.result,
    season: r.season,
    round: r.round,
    raceDate: r.raceDate,
    resultId: r.result.id,
  }))
  const timelines = oldTimelines.map(({ datasetVersion, ...row }) => {
    assert.equal(datasetVersion, BASE)
    if (!affected.has(row.driverId)) return row
    const timeline = buildTimeline(events.filter((e) => e.driverId === row.driverId))
    assert.deepEqual(
      [...new Set(timeline.stages.map((s) => s.constructorId))].sort(),
      stats.find((s) => s.driverId === row.driverId)!.constructorIds,
    )
    return { driverId: row.driverId, ...timeline, evidenceHash: digest(timeline) }
  })
  const stints = buildStints(statResults(projected)).filter(
    (r) =>
      r.season === SEASON &&
      newResults.some(
        (res) => res.driverId === r.driverId && res.constructorId === r.constructorId,
      ),
  )
  assert.equal(stints.length, 22)

  const contentHash = digest({
    algorithm: ALGORITHM,
    cutoff: CUTOFF,
    base: BASE_HASH,
    manifestHash,
    auditId,
    season: finalSeason,
    races: finalRaces,
    results: newResults,
    standings: newStandings,
    stints,
    stats,
    timelines,
  })
  const version = `f1-${CUTOFF}-${contentHash.slice(0, 16)}`
  const provenance = JSON.stringify({ base: BASE, source: SOURCE, manifestHash })
  if (expectedPlan)
    assert.equal(contentHash, expectedPlan, 'Approved candidate differs from the plan')
  const exclusions = {
    races: sql`id in ${raceKeys}`,
    race_results: sql`race_id in ${raceKeys}`,
    seasons: sql`year=2026`,
    driver_seasons: sql`season=2026`,
    driver_constructor_stints: sql`season=2026 and (driver_id,constructor_id) in (
      select p.driver,p.team from jsonb_to_recordset(${JSON.stringify(stints.map((s) => ({ driver: s.driverId, team: s.constructorId })))}::jsonb) p(driver text,team text))`,
    pole_audits: sql`id=${auditId}`,
    race_poles: sql`audit_id=${auditId}`,
    dataset_versions: sql`version=${version}`,
    driver_stats: sql`dataset_version=${version}`,
    driver_career_timelines: sql`dataset_version=${version}`,
  }
  const before = await inventory(tx)
  const baselineHash = digest(before)
  if (!prior && expectedBaseline)
    assert.equal(
      baselineHash,
      expectedBaseline,
      'Target baseline differs from the reviewed dry run',
    )
  const protectedBefore = await inventory(tx, exclusions)
  if (!prior) {
    assert.equal(initial.results.filter((r) => raceKeys.includes(r.result.raceId)).length, 0)
    assert.ok(targetRaces.every((r) => !r.resultsComplete && r.sourceResultCount === null))
    assert.equal(
      (await tx.insert(raceResults).values(newResults).returning({ id: raceResults.id })).length,
      44,
    )
    if (simulateFailure) throw new Error('Intentional rollback after inserting race results')
    for (const r of finalRaces)
      assert.equal(
        (
          await tx
            .update(races)
            .set({ resultsComplete: true, sourceResultCount: 22 })
            .where(eq(races.id, r.id))
            .returning({ id: races.id })
        ).length,
        1,
      )
    for (const row of newStandings)
      assert.equal(
        (
          await tx
            .update(driverSeasons)
            .set(row)
            .where(and(eq(driverSeasons.driverId, row.driverId), eq(driverSeasons.season, SEASON)))
            .returning({ id: driverSeasons.driverId })
        ).length,
        1,
      )
    for (const row of stints)
      assert.equal(
        (
          await tx
            .update(driverConstructorStints)
            .set({ lastRound: row.lastRound })
            .where(
              and(
                eq(driverConstructorStints.driverId, row.driverId),
                eq(driverConstructorStints.constructorId, row.constructorId),
                eq(driverConstructorStints.season, SEASON),
              ),
            )
            .returning({ id: driverConstructorStints.driverId })
        ).length,
        1,
      )
    await tx.update(seasons).set(finalSeason).where(eq(seasons.year, SEASON))
    await tx
      .insert(poleAudits)
      .values({ id: auditId, sourceRelease: SOURCE.version, cutoff: CUTOFF, report: auditReport })
    await tx.insert(racePoles).values(poles.map((p) => ({ ...p, auditId })))
    await tx.insert(datasetVersions).values({
      version,
      statsAsOf: CUTOFF,
      source: provenance,
      algorithmVersion: ALGORITHM,
      rulesVersion: 'v3',
      poleAuditId: auditId,
      contentHash,
      validationStatus: 'pending',
    })
    await tx.insert(driverStats).values(stats.map((s) => ({ ...s, datasetVersion: version })))
    await tx
      .insert(driverCareerTimelines)
      .values(timelines.map((s) => ({ ...s, datasetVersion: version })))
  } else {
    assert.ok(!simulateFailure, 'Fault injection requires the pre-import baseline')
    assert.equal(prior.version, version)
    assert.equal(prior.contentHash, contentHash)
    assert.equal(prior.validationStatus, 'valid')
    assert.equal(prior.source, provenance)
    assert.equal(prior.rulesVersion, 'v3')
    assert.equal(prior.algorithmVersion, ALGORITHM)
    assert.equal(prior.poleAuditId, auditId)
  }
  const persisted = await loadInputs(tx, CUTOFF)
  assert.equal(
    digest(persisted),
    digest(projected),
    'Stored event/standing inputs diverged from the plan',
  )
  assert.deepEqual(
    sorted(await tx.select().from(driverStats).where(eq(driverStats.datasetVersion, version))),
    sorted(stats.map((s) => ({ ...s, datasetVersion: version }))),
  )
  assert.deepEqual(
    sorted(
      await tx
        .select()
        .from(driverCareerTimelines)
        .where(eq(driverCareerTimelines.datasetVersion, version)),
    ),
    sorted(timelines.map((s) => ({ ...s, datasetVersion: version }))),
  )
  assert.deepEqual(
    sorted(await tx.select().from(racePoles).where(eq(racePoles.auditId, auditId))),
    sorted(poles.map((s) => ({ ...s, auditId }))),
  )
  const [audit] = await tx.select().from(poleAudits).where(eq(poleAudits.id, auditId))
  assert.ok(audit)
  assert.equal(
    digest(withoutCreated(audit)),
    digest({ id: auditId, sourceRelease: SOURCE.version, cutoff: CUTOFF, report: auditReport }),
  )
  const actualStints = (
    await tx
      .select()
      .from(driverConstructorStints)
      .where(eq(driverConstructorStints.season, SEASON))
  ).filter((r) =>
    stints.some((s) => s.driverId === r.driverId && s.constructorId === r.constructorId),
  )
  assert.deepEqual(sorted(actualStints), sorted(stints))
  const foreignKeys = await tx.execute(sql`select 1 from pg_constraint where contype='f'
    and connamespace='public'::regnamespace and not convalidated`)
  assert.equal(foreignKeys.rows.length, 0)
  await tx.execute(sql`set constraints all immediate`)
  if (!prior)
    await tx
      .update(datasetVersions)
      .set({
        validationStatus: 'valid',
        report: {
          issues: [],
          counts: { ...pool, drivers: stats.length, poles: poles.length },
          checkedAt: new Date().toISOString(),
        },
      })
      .where(
        and(eq(datasetVersions.version, version), eq(datasetVersions.validationStatus, 'pending')),
      )
  const after = await inventory(tx)
  assert.deepEqual(await inventory(tx, exclusions), protectedBefore, 'A protected row changed')
  const tables = after.flatMap((r, i) =>
    digest(r) !== digest(before[i]) ? [{ before: before[i], after: r }] : [],
  )
  if (prior) assert.equal(tables.length, 0, 'Repeated import changed persistent tables')
  return {
    version,
    contentHash,
    baselineHash,
    auditId,
    base: BASE,
    source: SOURCE,
    review: manifestHash,
    protectedHash: digest(protectedBefore),
    champion: champion.driverId,
    championships: stats.find((s) => s.driverId === champion.driverId)!.championships,
    pool,
    tables,
    includedTables: after.length,
    scope: {
      races: raceKeys,
      results: newResults.map((r) => r.id),
      standings: newStandings.map((r) => r.driverId),
      stints: stints.map((r) => [r.driverId, r.constructorId]),
      historyCorrections: 0,
    },
    reused: Boolean(prior),
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  main(async () => {
    const archive = option('archive')
    const reviewFile = option('review')
    const reviewHash = hashSchema.parse(option('review-sha256'))
    const approvedPlan = option('apply-plan')
    const approvedBaseline = option('baseline-sha256')
    const inject = process.argv.includes('--inject-failure')
    assert.ok(archive && reviewFile, 'Supply the fixed archive and the reviewed private input')
    if (approvedPlan) {
      hashSchema.parse(approvedPlan)
      hashSchema.parse(approvedBaseline)
    }
    assert.ok(!inject || !approvedPlan, 'Fault injection is available only in rollback mode')
    const bytes = readFileSync(reviewFile)
    assert.equal(sha256(bytes), reviewHash, 'Review manifest SHA-256 mismatch')
    const review = reviewSchema.parse(JSON.parse(bytes.toString('utf8')))
    const source = loadFinalSource(archive)
    const connection = await confirmIsolatedTestDatabase(
      process.env.FINAL_2026_DATABASE_URL,
      process.env.DATABASE_URL ? [process.env.DATABASE_URL] : [],
    )
    const url = new URL(connection)
    assert.equal(url.pathname, '/f1_restore_test_2026_final_a2')
    assert.notEqual(url.port, '')
    assert.notEqual(url.port, '5432', 'Require independently provisioned PostgreSQL instance')
    const db = createDatabase(connection)
    try {
      const dryRun = new Error('Rollback verified dry run')
      const outcome: { receipt?: Awaited<ReturnType<typeof importFinal>> } = {}
      try {
        await db.db.transaction(
          async (tx) => {
            outcome.receipt = await importFinal(
              tx,
              source,
              review,
              reviewHash,
              approvedPlan,
              approvedBaseline,
              inject,
            )
            if (!approvedPlan) throw dryRun
          },
          { isolationLevel: 'serializable' },
        )
      } catch (error) {
        if (error !== dryRun) throw error
      }
      assert.ok(outcome.receipt)
      console.log(
        JSON.stringify(
          { mode: approvedPlan ? 'apply' : 'dry-run (rolled back)', ...outcome.receipt },
          null,
          2,
        ),
      )
    } finally {
      await db.close()
    }
  })
