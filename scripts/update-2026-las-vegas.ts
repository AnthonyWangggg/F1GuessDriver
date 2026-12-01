import { and, asc, eq, sql } from 'drizzle-orm'
import {
  constructors,
  datasetVersions,
  driverCareerTimelines,
  driverConstructorStints,
  drivers,
  driverSeasons,
  driverStats,
  importPages,
  importRuns,
  poleAudits,
  racePoles,
  raceResults,
  races,
  seasons,
} from '@f1/database'
import { snapshotAttributesSchema } from '@f1/shared'
import { z } from 'zod'
import { answerPool, beginnerGroups } from '../apps/server/src/game/difficulty.js'
import { V3_NUMERIC_THRESHOLDS } from '../apps/server/src/game/v3-config.js'
import { saveDriver } from './lib/importer.js'
import {
  cleanResults,
  cleanDriver,
  digest,
  nullableInteger,
  raceId,
  reviewSchema,
  stableId,
} from './lib/model.js'
import { officialResults } from './lib/official-results.js'
import { frozenCatalogInputs, loadCertifiedInputs } from './lib/pole-snapshot.js'
import { databaseUrl, jsonFile, main, option, withDatabase } from './lib/runtime.js'
import { calculateAll, loadInputs, statResults } from './lib/snapshot.js'
import { buildStints } from './lib/stats.js'
import { buildTimeline } from './lib/timeline.js'
import { validateInputs, type ReferenceCheck } from './lib/validation.js'
import { verifyV3Snapshot } from './lib/v3-snapshot.js'

const cutoff = '2026-11-25'
const baseVersion = 'f1-2026-10-08-994df511b40814a5'
const originalInputsVersion = 'f1-2026-10-08-f46cf6e4723d322d'
const algorithm = '2026-r21-verified-race-extension-v1'
const certifiedContentHash = '922324e8777f3e34259031da3107e14fb6f8d00825b9c652ec5e73d72ceed58f'
const official = 'https://www.formula1.com/en/results/2026/'
const standingsSource = 'https://api.jolpi.ca/ergast/f1/2026/driverStandings.json'
const dryRun = new Error('dry-run rollback')

main(async () => {
  const directory = option('source-dir')
  if (!directory) throw new Error('--source-dir requires the audited source directory')
  const applyDigest = option('apply')
  const environment = option('environment') ?? 'dev'
  const targetNames = new Map([
    ['dev', '/f1_driver_guess'],
    ['stg', '/f1dg3_stg'],
    ['prod', '/f1dg3_prod'],
  ])
  const target = new URL(databaseUrl())
  if (
    !['localhost', '127.0.0.1', '::1', '[::1]'].includes(target.hostname) ||
    target.pathname !== targetNames.get(environment)
  )
    throw new Error('Database must be a loopback connection matching --environment')
  const [batch, reviews, references] = await Promise.all([
    officialResults(directory),
    jsonFile('data/reviews/race-results.json', z.array(reviewSchema)),
    jsonFile(
      'data/reference-checks.json',
      z.array(
        z.object({
          externalId: z.string(),
          asOf: z.iso.date(),
          expected: z.object({
            wins: z.number().optional(),
            podiums: z.number().optional(),
            raceStarts: z.number().optional(),
            championships: z.number().optional(),
          }),
          sourceUrl: z.url(),
          note: z.string(),
        }),
      ),
    ) satisfies Promise<ReferenceCheck[]>,
  ])
  await withDatabase(async (db) => {
    try {
      await db.transaction(
        async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(19501960)`)
          const [base] = await tx
            .select()
            .from(datasetVersions)
            .where(eq(datasetVersions.version, baseVersion))
          if (base?.validationStatus !== 'valid' || base.rulesVersion !== 'v3' || !base.poleAuditId)
            throw new Error('Certified October v3 snapshot unavailable')
          const { stats: baseRows } = await verifyV3Snapshot(tx, baseVersion)
          const oldPoles = await tx
            .select({
              raceId: racePoles.raceId,
              driverId: racePoles.driverId,
              sourceDriverId: racePoles.sourceDriverId,
              sourceRaceId: racePoles.sourceRaceId,
              evidence: racePoles.evidence,
            })
            .from(racePoles)
            .where(eq(racePoles.auditId, base.poleAuditId))
            .orderBy(asc(racePoles.raceId))
          if (baseRows.filter((row) => row.eligible).length !== 784 || oldPoles.length !== 1165)
            throw new Error('October snapshot coverage differs from certified baseline')
          const { rows: coverage } = await tx.execute(sql`
          select round, results_complete from races where season=2026 order by round
        `)
          if (
            coverage.length !== 23 ||
            coverage.some(
              (row, i) =>
                row.round !== i + 1 ||
                (i < 16 && row.results_complete !== true) ||
                (i >= 21 && row.results_complete !== false),
            )
          )
            throw new Error(`Unexpected 2026 race calendar or coverage in ${environment}`)
          const sourceDigest = digest({
            hashes: batch.hashes,
            base: base.contentHash,
            reviews,
            references,
            algorithm,
          })
          if (applyDigest && applyDigest !== sourceDigest)
            throw new Error('Candidate digest changed')
          const runId = `update-${cutoff}-${sourceDigest.slice(0, 16)}`
          await tx
            .insert(importRuns)
            .values({ id: runId, statsAsOf: cutoff, source: official })
            .onConflictDoNothing()
          const archive = async (endpoint: string, payload: Record<string, unknown>) => {
            const [saved] = await tx
              .insert(importPages)
              .values({
                runId,
                endpoint,
                offset: 0,
                nextOffset: 1,
                total: 1,
                payload,
              })
              .onConflictDoNothing()
              .returning()
            if (!saved) {
              const [prior] = await tx
                .select()
                .from(importPages)
                .where(
                  and(
                    eq(importPages.runId, runId),
                    eq(importPages.endpoint, endpoint),
                    eq(importPages.offset, 0),
                  ),
                )
              if (!prior || digest(prior.payload) !== digest(payload))
                throw new Error(`Stored import evidence differs: ${endpoint}`)
            }
          }
          const [original] = await tx
            .select()
            .from(datasetVersions)
            .where(eq(datasetVersions.version, originalInputsVersion))
          if (original?.validationStatus !== 'valid' || original.rulesVersion !== 'v1')
            throw new Error('Original certified historical input version unavailable')
          const certified = await loadCertifiedInputs(tx, original)
          await archive(`certified-inputs/${original.version}`, frozenCatalogInputs(certified))
          await archive('r21/standings', {
            drivers: batch.drivers,
            constructors: batch.constructors,
            source: standingsSource,
            hashes: batch.hashes,
          })
          const knownDrivers = new Map(
            (await tx.select().from(drivers)).map((row) => [row.id, row]),
          )
          const knownTeams = new Set(
            (await tx.select({ id: constructors.id }).from(constructors)).map(({ id }) => id),
          )
          const [previous] = await tx.select().from(seasons).where(eq(seasons.year, 2026))
          if (!previous || !previous.standingsRound || ![16, 21].includes(previous.standingsRound))
            throw new Error('Unexpected previous standings round')
          const existingStandings = await tx
            .select()
            .from(driverSeasons)
            .where(eq(driverSeasons.season, 2026))
          const standings = new Map(existingStandings.map((row) => [row.driverId, row]))
          const points = new Map<string, number>()
          const additionalPoles = []
          const raceChanges = []
          for (const weekend of batch.weekends) {
            const { race, sourceUrl, pole, eventId, sessions } = weekend
            const id = raceId(race.season, race.round)
            const [existing] = await tx.select().from(races).where(eq(races.id, id))
            if (
              !existing ||
              existing.raceDate !== race.date ||
              existing.circuitExternalId !== race.Circuit.circuitId
            )
              throw new Error(`Calendar identity differs: ${id}`)
            const entries = cleanResults(race, reviews)
            if (entries.length !== 22 || entries.some((entry) => entry.issues.length))
              throw new Error(`Unresolved result reviews: ${id}`)
            const actual = await tx.select().from(raceResults).where(eq(raceResults.raceId, id))
            if (
              actual.length &&
              digest(actual.map((row) => row.id).sort()) !==
                digest(entries.map((row) => row.id).sort())
            )
              throw new Error(`Existing result rows differ: ${id}`)
            for (const { Driver, Constructor } of race.Results) {
              const driverId = stableId('driver', Driver.driverId)
              if (!knownTeams.has(stableId('constructor', Constructor.constructorId)))
                throw new Error(`Unknown constructor identity: ${Constructor.constructorId}`)
              const known = knownDrivers.get(driverId)
              const officialDriver = cleanDriver(Driver)
              if (!known) {
                await saveDriver(tx, Driver)
                knownDrivers.set(driverId, { ...officialDriver, displayNameZh: null })
              } else if (!known.nationalityCode && officialDriver.nationalityCode) {
                if (
                  known.givenName !== officialDriver.givenName ||
                  known.familyName !== officialDriver.familyName ||
                  (known.birthDate !== null && known.birthDate !== officialDriver.birthDate)
                )
                  throw new Error(`Unresolved driver identity: ${driverId}`)
                await tx
                  .update(drivers)
                  .set({
                    nationalityCode: officialDriver.nationalityCode,
                    nationality: officialDriver.nationality,
                    birthDate: known.birthDate ?? officialDriver.birthDate,
                    sourceUrl: known.sourceUrl ?? officialDriver.sourceUrl,
                  })
                  .where(eq(drivers.id, driverId))
                knownDrivers.set(driverId, {
                  ...known,
                  nationalityCode: officialDriver.nationalityCode,
                })
              }
            }
            if (actual.length === 0) {
              await tx.insert(raceResults).values(entries)
              await tx
                .update(races)
                .set({ resultsComplete: true, sourceResultCount: entries.length, sourceUrl })
                .where(eq(races.id, id))
            }
            for (const entry of entries)
              points.set(entry.driverId, (points.get(entry.driverId) ?? 0) + Number(entry.points))
            for (const row of sessions.sprint) {
              const driver = race.Results.find((result) => result.Driver.code === row[2]?.slice(-3))
              if (!driver || !/^\d+(\.\d+)?$/.test(row[6] ?? ''))
                throw new Error(`Unmapped sprint entry: ${id}`)
              const driverId = stableId('driver', driver.Driver.driverId)
              points.set(driverId, (points.get(driverId) ?? 0) + Number(row[6]))
            }
            const awardsUrl = `${official}awards/pole-positions`
            additionalPoles.push({
              raceId: id,
              driverId: stableId('driver', pole.driverId),
              sourceDriverId: pole.driverId,
              sourceRaceId: eventId,
              evidence: { sourceUrl: awardsUrl, time: pole.time, raceDate: race.date },
            })
            await archive(`${race.season}/${race.round}/official`, {
              sourceUrl,
              sessions,
              pole,
              raceDate: race.date,
            })
            raceChanges.push({ round: race.round, rows: entries.length, reused: actual.length > 0 })
          }
          const standingsIssues = []
          for (const standing of batch.drivers) {
            const driverId = stableId('driver', standing.Driver.driverId)
            const old = standings.get(driverId)
            const expected =
              Number(old?.points ?? 0) +
              (previous.standingsRound === 16 ? (points.get(driverId) ?? 0) : 0)
            if (expected !== Number(standing.points))
              standingsIssues.push({ driverId, expected, actual: standing.points })
            const row = {
              driverId,
              season: 2026,
              isChampion: null,
              position: nullableInteger(standing.position),
              positionText: standing.positionText ?? null,
              points: standing.points ?? null,
              sourceUrl: standingsSource,
            }
            await tx
              .insert(driverSeasons)
              .values(row)
              .onConflictDoUpdate({
                target: [driverSeasons.driverId, driverSeasons.season],
                set: row,
              })
          }
          if (standingsIssues.length)
            throw new Error(`Standings reconciliation failed: ${JSON.stringify(standingsIssues)}`)
          await tx
            .update(seasons)
            .set({ standingsRound: 21, standingsComplete: true })
            .where(eq(seasons.year, 2026))
          const inputs = await loadInputs(tx, cutoff)
          await loadCertifiedInputs(tx, original)
          const calculated = calculateAll(inputs)
          const report = validateInputs(inputs, calculated, references, reviews)
          if (report.issues.some((entry) => entry.severity === 'error'))
            throw new Error(
              `Candidate historical validation failed: ${JSON.stringify(report.issues.slice(0, 12))}`,
            )
          const facts = [...oldPoles, ...additionalPoles]
          const totals = new Map<string, number>()
          for (const fact of facts) totals.set(fact.driverId, (totals.get(fact.driverId) ?? 0) + 1)
          if (
            facts.length !== inputs.races.length ||
            new Set(facts.map((fact) => fact.raceId)).size !== facts.length
          )
            throw new Error('Official pole coverage differs from completed calendar')
          const stats = calculated.map((row) => ({
            ...row,
            polePositions: row.eligible ? (totals.get(row.driverId) ?? 0) : null,
          }))
          const eligible = stats.filter((row) => row.eligible)
          const eligibleIds = new Set(eligible.map((row) => row.driverId))
          if (
            baseRows.some((row) => row.eligible && !eligibleIds.has(row.driverId)) ||
            [...totals.keys()].some((id) => !eligibleIds.has(id))
          )
            throw new Error('Certified driver unexpectedly absent from the refreshed answer pool')
          const timelines = eligible.map((stat) => {
            const derived = buildTimeline(
              inputs.results
                .filter((r) => r.result.driverId === stat.driverId)
                .map(({ result, season, round, raceDate }) => ({
                  ...result,
                  resultId: result.id,
                  season,
                  round,
                  raceDate,
                })),
            )
            const ids = [...new Set(derived.stages.map((stage) => stage.constructorId))].sort()
            if (digest(ids) !== digest(stat.constructorIds))
              throw new Error('Timeline coverage mismatch')
            return { driverId: stat.driverId, ...derived, evidenceHash: digest(derived) }
          })
          const pool = eligible.map((row) => snapshotAttributesSchema.parse(row))
          const groups = beginnerGroups(pool, 2026)
          const auditId = digest({ base: base.poleAuditId, facts, sourceDigest })
          const contentHash = digest({
            algorithm,
            sourceDigest,
            auditId,
            stats,
            timelines,
            thresholds: V3_NUMERIC_THRESHOLDS,
            groups,
          })
          if (contentHash !== certifiedContentHash)
            throw new Error(`Snapshot digest differs from the certified candidate: ${contentHash}`)
          const version = `f1-${cutoff}-${contentHash.slice(0, 16)}`
          const [saved] = await tx
            .select()
            .from(datasetVersions)
            .where(eq(datasetVersions.version, version))
          if (!saved) {
            await tx.insert(poleAudits).values({
              id: auditId,
              sourceRelease: 'Formula 1 official results through 2026 R21',
              cutoff,
              report: { base: base.poleAuditId, races: facts.length, sourceDigest },
            })
            await tx.insert(racePoles).values(facts.map((fact) => ({ ...fact, auditId })))
            await tx.insert(datasetVersions).values({
              version,
              contentHash,
              statsAsOf: cutoff,
              algorithmVersion: algorithm,
              source: JSON.stringify({ baseVersion, sourceDigest, runId }),
              rulesVersion: 'v3',
              poleAuditId: auditId,
              validationStatus: 'valid',
              report,
            })
            await tx
              .insert(driverStats)
              .values(stats.map((row) => ({ ...row, datasetVersion: version })))
            await tx
              .insert(driverCareerTimelines)
              .values(timelines.map((row) => ({ ...row, datasetVersion: version })))
          } else if (
            saved.contentHash !== contentHash ||
            saved.validationStatus !== 'valid' ||
            saved.poleAuditId !== auditId ||
            saved.rulesVersion !== 'v3'
          ) {
            throw new Error('Existing candidate version metadata differs')
          }
          for (const stint of buildStints(statResults(inputs)).filter((row) => row.season === 2026))
            await tx
              .insert(driverConstructorStints)
              .values(stint)
              .onConflictDoUpdate({
                target: [
                  driverConstructorStints.driverId,
                  driverConstructorStints.constructorId,
                  driverConstructorStints.season,
                ],
                set: { firstRound: stint.firstRound, lastRound: stint.lastRound },
              })
          await tx
            .update(importRuns)
            .set({ completedAt: new Date() })
            .where(and(eq(importRuns.id, runId), sql`${importRuns.completedAt} is null`))
          console.info(
            JSON.stringify({
              mode: applyDigest ? 'apply' : 'dry-run',
              sourceDigest,
              contentHash,
              version,
              raceChanges,
              counts: report.counts,
              issues: report.issues,
              poles: facts.length,
              newEligible: eligible
                .filter(
                  (row) => !baseRows.some((old) => old.eligible && old.driverId === row.driverId),
                )
                .map((row) => row.driverId),
              pool: {
                historical: eligible.length,
                normal: answerPool(pool, 'normal').length,
                modern: groups.modern.length,
                legends: groups.legend.length,
              },
              reused: Boolean(saved),
            }),
          )
          if (!applyDigest) throw dryRun
        },
        { isolationLevel: 'serializable' },
      )
    } catch (error) {
      if (error !== dryRun) throw error
    }
  })
})
