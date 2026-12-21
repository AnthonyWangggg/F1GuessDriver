import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createDatabase } from '@f1/database'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { project } from '../apps/server/src/achievements/projection.js'
import { awards } from '../apps/server/src/achievements/catalog.js'

// Only use an explicitly selected maintenance target. No fallback to the application URL.
const url = process.env.ACHIEVEMENT_DATABASE_URL
if (!url) throw new Error('Explicit ACHIEVEMENT_DATABASE_URL required')
const args = process.argv.slice(2)
if (args.length !== 1 || !['--preview', '--apply'].includes(args[0]!))
  throw new Error('Specify --preview or --apply')
const preview = args[0] === '--preview'
const db = createDatabase(url, { max: 1 })
try {
  const path = process.env.ACHIEVEMENT_INDY_FILE
  if (path) {
    const bytes = await readFile(path)
    const digest = createHash('sha256').update(bytes).digest('hex')
    if (digest !== process.env.ACHIEVEMENT_INDY_SHA256)
      throw new Error('Reviewed evidence digest required')
    const evidence = z
      .strictObject({
        version: z.string(),
        contentHash: z.string(),
        races: z
          .array(
            z.strictObject({
              year: z.number().int().min(1950).max(1960),
              raceId: z.string().min(1),
              starters: z.array(z.string().startsWith('jolpica:driver:')).min(1),
            }),
          )
          .length(11),
      })
      .parse(JSON.parse(bytes.toString()))
    if (
      new Set(evidence.races.map((r) => r.year)).size !== 11 ||
      new Set(evidence.races.map((r) => r.raceId)).size !== 11
    )
      throw new Error('Incomplete Indy coverage')
    const ids = [...new Set(evidence.races.flatMap((r) => r.starters))]
    await db.db.transaction(
      async (tx) => {
        const matches = (
          await tx.execute(
            sql`select s.driver_id from driver_stats s join dataset_versions v on s.dataset_version=v.version where v.version=${evidence.version} and v.validation_status='valid' and v.content_hash=${evidence.contentHash} and s.eligible and s.driver_id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`,
          )
        ).rows
        if (matches.length !== ids.length) throw new Error('Snapshot or starter mismatch')
        if (
          (
            await tx.execute(
              sql`select from achievement_indy where dataset_version=${evidence.version} and evidence_sha256<>${digest}`,
            )
          ).rowCount
        )
          throw new Error('Existing evidence differs')
        if (!preview)
          await tx.execute(
            sql`insert into achievement_indy(dataset_version,driver_id,evidence_sha256) select ${evidence.version},jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb),${digest} on conflict do nothing`,
          )
      },
      { accessMode: preview ? 'read only' : 'read write', isolationLevel: 'serializable' },
    )
    console.info({ preview, verifiedStarters: ids.length, digest })
  }
  const stats = { preview, players: 0, newAwards: 0, newDrivers: 0, existingAwards: 0, ap: 0 }
  let last: string | null = null
  for (;;) {
    const batch: { id: string }[] = (
      await db.db.execute<{ id: string }>(
        sql`select id from identity_principals where (${last}::uuid is null or id>${last}::uuid) order by id limit 100`,
      )
    ).rows
    if (!batch.length) break
    for (const { id } of batch) {
      await db.db.transaction(
        async (tx) => {
          const before = (
            await tx.execute<{ badge: string }>(
              sql`select badge from achievement_unlocks where principal_id=${id}`,
            )
          ).rows
          const drivers = (
            await tx.execute<{ driver_id: string }>(
              sql`select driver_id from driver_collection where principal_id=${id}`,
            )
          ).rows
          const state = await project(tx, id, preview)
          stats.players++
          stats.existingAwards += before.length
          stats.newDrivers += [...state.drivers.keys()].filter(
            (d) => !drivers.some((r) => r.driver_id === d),
          ).length
          for (const a of awards)
            if (state.earned.has(a.id) && !before.some((b) => b.badge === a.id)) {
              stats.ap += a.ap
              stats.newAwards++
            }
        },
        { accessMode: preview ? 'read only' : 'read write', isolationLevel: 'repeatable read' },
      )
      last = id
    }
  }
  console.info(stats)
} finally {
  await db.close()
}
